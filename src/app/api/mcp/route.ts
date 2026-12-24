import { NextResponse } from 'next/server';

import { GET as agentDetail } from '@/app/api/v1/agents/[chainId]/[tokenId]/route';
import { POST as trial } from '@/app/api/trial/route';
import { POST as compileBrief } from '@/app/api/hire/compile/route';
import { POST as prepareHire } from '@/app/api/hire/prepare/route';
import { GET as jobDetail } from '@/app/api/jobs/[jobId]/route';
import { GET as jobReportCheck } from '@/app/api/jobs/[jobId]/report-check/route';
import { CHECK_DELIVERY, HIRE_TOOL_CHAIN, JOB_STATUS, PREPARE_BRIEF, PREPARE_HIRE } from '@/lib/assistant/tools';
import { GET_REQUEST, PREPARE_PROPOSAL, PROPOSAL_TOOL_CHAIN, SEARCH_REQUESTS } from '@/lib/assistant/request-tools';
import { GET as requestList } from '@/app/api/v1/requests/route';
import { GET as requestOne } from '@/app/api/v1/requests/[id]/route';
import { acceptsProposals, amountToRaw, bidMessage, parseBidContent, requestAmountLabel, requestStatus, requestTokenOf } from '@/lib/briefs/model';
import { DELIVERY_OPTIONS, filterRequests, plainNote, proposalLink, requestSummary } from '@/lib/briefs/public-view';
import { requestHired } from '@/lib/briefs/hired-status';
import { getBriefStore } from '@/lib/briefs/store';
import { classify } from '@/lib/agents/categories';
import { registryOwner } from '@/lib/registry/onchain';
import { getAgent } from '@/lib/scan/client';
import { aboveBudget, PROPOSAL_QUOTE_MAX_AGE_MS, proposalPriceFlexible, typedPriceProblem } from '@/lib/briefs/proposal-price';
import { getAddress } from 'viem';
import { jobEvidencePath } from '@/lib/jobs/evidence-view';
import { CATEGORIES } from '@/lib/agents/categories';
import { integrationKit } from '@/lib/integration/live';
import { AGENT_CARD_HTML } from '@/lib/mcp/agent-card-html';
import { AGENT_CARD_URI, buildAgentCard, MCP_APP_MIME, networkOf } from '@/lib/mcp/agent-card';
import { formatQuoted } from '@/lib/network/tokens';
import { formatQuotedRaw, tokenLabel } from '@/lib/erc8183/pricing';
import { jobAmountLabel } from '@/lib/erc8183/job-amount';
import { agentIdentityKey } from '@/lib/agents/distinct';
import { escrowChainForHire } from '@/lib/network/escrow';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { unusableQuoteReason } from '@/lib/hire/compare-quotes';
import { callsIn } from '@/lib/mcp/usage';
import { recordMcpCalls } from '@/lib/mcp/usage-store';
import { answerMcp, type McpResource, type McpTool } from '@/lib/mcp/server';
import { discover } from '@/features/discover/search';
import { parseDiscoverParams } from '@/features/discover/params';
import { apiRateLimit, originOf } from '@/lib/api/respond';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method', 'access-control-allow-methods': 'POST, OPTIONS' };

/*
 * Each tool calls the public API route that already answers the question,
 * with the caller's own headers, so an assistant gets exactly what the API
 * and the site say, under the same per-client rate limits. Nothing here
 * has a path to money: get_quote is the free trial's signed-price request,
 * and hire_link only builds a link the user opens and funds themselves.
 */
function tools(request: Request): McpTool[] {
  // The public origin for links a user opens; the socket's (0.0.0.0:8080 behind the proxy) only for in-process calls.
  const origin = originOf(request);
  const local = new URL(request.url).origin;
  // Only the headers the rate limit and logs read: the inner requests carry their own bodies.
  const passed: Record<string, string> = Object.fromEntries(['fly-client-ip', 'x-forwarded-for', 'user-agent'].flatMap((h) => (request.headers.get(h) ? [[h, request.headers.get(h) as string]] : [])));
  /*
   * And the public host: the routes build their links with originOf, which
   * reads the proxy's forwarded headers. Without them get_agent's links
   * came out as https://0.0.0.0:8080/…, the machine's own address.
   */
  const publicUrl = new URL(origin);
  passed['x-forwarded-host'] = publicUrl.host;
  passed['x-forwarded-proto'] = publicUrl.protocol.replace(':', '');
  const forward = (url: string, init: RequestInit = {}) => new Request(url, { ...init, headers: { ...passed, ...(init.headers as Record<string, string> | undefined) } });
  const chain = (value: unknown) => (value === 56 || value === 97 || value === '56' || value === '97' ? Number(value) : null);
  const token = (value: unknown) => (typeof value === 'string' || typeof value === 'number') && /^\d{1,12}$/.test(String(value)) ? String(value) : null;
  /* A job id is the escrow's own counter, which the job routes accept up to
     eighteen digits — a wider field than a registry token id. */
  const jobNumber = (value: unknown) => (typeof value === 'string' || typeof value === 'number') && /^\d{1,18}$/.test(String(value)) ? String(value) : null;
  const read = async (response: Response) => ({ data: await response.json().catch(() => ({ error: `HTTP ${response.status}` })), isError: !response.ok });
  // The agent's public record, for the card the three agent tools carry.
  const detail = async (c: number, t: string) => {
    const response = await agentDetail(forward(new URL(`/api/v1/agents/${c}/${t}`, local).href), { params: Promise.resolve({ chainId: String(c), tokenId: t }) });
    return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
  };
  const agentArgs = { chain_id: { type: 'integer', enum: [56, 97], description: 'The ERC-8004 registry chain: 56 for BNB Chain, 97 for BNB Testnet.' }, token_id: { type: 'string', pattern: '^\\d{1,12}$', description: 'The agent’s ERC-8004 token id.' } };
  /*
   * The same agent's registrations on the other network. Builders register
   * one agent on both, and the evidence differs between them: the house
   * agents passed their correctness checks on testnet, so an assistant
   * reading only the mainnet record told users no check had passed.
   */
  const twins = async (record: Record<string, unknown>) => {
    const name = typeof record.name === 'string' ? record.name : '';
    const owner = typeof record.owner === 'string' ? record.owner : '';
    if (!name || !owner) return [];
    const self = `${record.chainId}:${record.tokenId}`;
    const key = agentIdentityKey({ owner_address: owner, name, chain_id: Number(record.chainId), token_id: String(record.tokenId) });
    const other = Number(record.chainId) === 56 ? '97' : '56';
    const found = await discover(parseDiscoverParams({ q: name, chain: other })).catch(() => null);
    return (found?.rows ?? [])
      .filter((row) => `${row.chainId}:${row.tokenId}` !== self && agentIdentityKey({ owner_address: row.owner, name: row.name, chain_id: row.chainId, token_id: row.tokenId }) === key)
      .map((row) => ({ chainId: row.chainId, tokenId: row.tokenId, evidence: row.maturity.label, page: `${origin}/agents/${row.chainId}/${row.tokenId}` }));
  };
  /*
   * What the user will be asked to agree to on the hire page, said beside
   * the link so an assistant can state it before the user opens it.
   */
  const hireTerms = (record: Record<string, unknown>) => {
    const price = record.price as { priceRaw?: string; currency?: string | null; current?: boolean; expiresAt?: string } | null | undefined;
    const hire = record.hire as { escrowChainId?: number | null } | null | undefined;
    const blocker = record.hireBlocker as { reason?: string } | null | undefined;
    const network = networkOf(hire?.escrowChainId ?? null);
    /*
     * Read from the signed units and the quote's own currency. This keyed
     * on `amountU` and printed "$U" beside it, so a USDT price reached an
     * assistant as a $U one; `amountU` is null for a non-$U price now, which
     * would have made a USDT agent look unpriced instead.
     */
    const priced = typeof price?.priceRaw === 'string';
    return {
      network: network?.label ?? null,
      money: network?.money ?? null,
      price: priced ? formatQuotedRaw(price?.currency ?? null, price!.priceRaw!) : null,
      priceCurrent: priced ? Boolean(price?.current) : null,
      ...(priced && !price?.current ? { priceNote: 'The stored price has expired. The hire page asks the agent for a fresh one before anything is funded; get_quote shows it now.' } : {}),
      ...(!priced ? { priceNote: 'No signed price: the user sets the budget on the hire page, and the agent may decline.' } : {}),
      blocker: blocker?.reason ?? null,
    };
  };
  /*
   * A job's escrowed amount in words, in its own token. The job route
   * returns `budgetRaw` with no unit, and an assistant handed a bare
   * integer will supply one — $U, eighteen decimals — which is the guess
   * this avoids. With no `paymentToken` the label says the token is not
   * yet read, rather than naming one.
   */
  const amountOf = (job: Record<string, unknown>): string | null =>
    typeof job.budgetRaw === 'string' && typeof job.chainId === 'number'
      ? jobAmountLabel({ chainId: job.chainId, paymentToken: typeof job.paymentToken === 'string' ? job.paymentToken : null, budgetRaw: job.budgetRaw })
      : null;
  /** A signed price in words: amount, money, network and how long it holds. */
  const termsOf = (priceRaw: string, currency: string | undefined, expiresAt: string | undefined) => {
    /*
     * The escrow chain comes from the currency, and that inference is sound
     * because it matches on **address**, not symbol: each token has a
     * different contract on each chain, so $U on 56 and $U on 97 are already
     * distinct keys, as are USDT's two deployments. It would break only if
     * one address were a payment token on two chains, which no deployment
     * does. Symbol-based inference would break immediately, which is why the
     * registry is keyed by the pair and never by the symbol.
     */
    const escrowChain = escrowChainForHire(currency);
    const network = networkOf(escrowChain);
    const until = expiresAt ? Date.parse(expiresAt) : Number.NaN;
    return {
      /*
       * The currency this function has always been given and never used,
       * read on the chain it belongs to whether or not that escrow is
       * enabled: the label is about the money, `network` about where a hire
       * can settle. `formatQuoted` returns null when the token is not one Pokter has
       * verified, and the price then says the raw amount and names no money,
       * because naming the wrong money is the worse failure.
       */
      price: formatQuoted(currency, priceRaw)?.label ?? `${priceRaw} raw units (no verified token for ${currency ?? 'an unstated currency'})`,
      network: network?.label ?? 'No escrow Pokter enables settles this token',
      money: network?.money ?? null,
      validUntil: Number.isFinite(until) ? new Date(until).toISOString() : null,
      validForMinutes: Number.isFinite(until) ? Math.max(0, Math.round((until - Date.now()) / 60_000)) : null,
    };
  };

  return [
    {
      name: 'search_agents',
      title: 'Search agents',
      description:
        'Search the Pokter agent marketplace for AI agents to hire on BNB Chain (ERC-8004 agents paid through ERC-8183 escrow). Use this when the user wants to find, compare or hire an agent for a crypto or DeFi task: token safety and honeypot checks, lending health factor and liquidation risk, yield, grid trading, portfolio or LP rebalancing. Describe the task in plain words; it is read for intent. ' +
        'Qualifiers filter exactly (is:hireable, is:reliable, has:price). Returns each agent with its measured evidence, its signed price and whether it can be hired now.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', maxLength: 200, description: 'What the agent should do, e.g. "watch my Venus loan", or qualifiers.' },
          category: { type: 'string', enum: CATEGORIES.map((c) => c.id) },
          hireable_only: { type: 'boolean', description: 'Only agents that can be hired through Pokter right now.' },
          limit: { type: 'integer', minimum: 1, maximum: 20, default: 8 },
        },
      },
      async run(args) {
        /*
         * Discover's search, not the API's literal one: it reads a request
         * for intent, so "token safety" finds the token-safety agents even
         * where no description says "safety". An assistant phrases things
         * the way people do.
         */
        const params = parseDiscoverParams({
          q: typeof args.query === 'string' ? args.query.slice(0, 200) : '',
          category: typeof args.category === 'string' ? args.category : undefined,
          hireable: args.hireable_only ? '1' : undefined,
        });
        const found = await discover(params);
        const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);
        return {
          data: {
            total: found.total,
            reading: found.reading ? { category: found.reading.categoryLabel, terms: found.reading.terms, byName: found.reading.byName } : null,
            agents: found.rows.slice(0, limit).map((row) => ({
              chainId: row.chainId,
              tokenId: row.tokenId,
              name: row.name,
              category: row.categoryLabel,
              description: row.description,
              verdict: row.verdict,
              evidence: row.maturity.label,
              answeredToday: row.answeringToday,
              /* `priceLabel` is in the quote's own token (`toFindRow`), never "$U" by default. */
              price: row.priceU !== null ? `${row.priceLabel}, signed by the agent` : null,
              // A signed price holds for minutes; an expired one is a guide, and get_quote asks for a current one.
              priceCurrent: row.priceU !== null ? row.priceFresh : null,
              /* Additive: the payment route the price is for. Always escrow; Pokter takes no pay-per-call payments. */
              priceRoute: row.priceU !== null ? 'escrow' : null,
              ...(row.priceU === null
                ? { noPrice: row.hirable ? 'It has not signed a price: on the hire page the buyer sets the budget, and the agent may decline.' : 'It has not signed a price and cannot be hired now; get_agent says why.' }
                : {}),
              hireable: row.hirable,
              hiredOn: row.hireChainId,
              network: networkOf(row.hireChainId),
              ...(row.alsoOn.length ? { alsoRegisteredOn: row.alsoOn, alsoRegisteredNote: 'Evidence is kept per registration; get_agent lists each one and what it has earned.' } : {}),
              why: row.reason,
              page: `${origin}/agents/${row.chainId}/${row.tokenId}`,
            })),
            ...(found.total === 0 && found.suggestions ? { suggestions: found.suggestions.close.slice(0, 5).map((row) => ({ chainId: row.chainId, tokenId: row.tokenId, name: row.name })) } : {}),
          },
        };
      },
    },
    {
      name: 'get_agent',
      ui: AGENT_CARD_URI,
      title: 'Get an agent’s evidence',
      description:
        'Look up one agent on the Pokter marketplace before hiring it: whether it answered Pokter’s checks, its signed price, paid deliveries and receipts, the evidence ladder, and hireBlocker (why it cannot be priced or hired right now, with the fix). Use it to vet or compare agents, or to explain why an agent cannot be hired.',
      inputSchema: { type: 'object', required: ['chain_id', 'token_id'], properties: agentArgs },
      async run(args) {
        const c = chain(args.chain_id);
        const t = token(args.token_id);
        if (!c || !t) return { data: { error: 'chain_id must be 56 or 97 and token_id a number.' }, isError: true };
        const record = await detail(c, t);
        if (!record) return { data: { error: 'No such agent, or the registry did not answer.' }, isError: true };
        const otherRegistrations = await twins(record);
        return { data: { ...record, ...(otherRegistrations.length ? { otherRegistrations } : {}), card: buildAgentCard(record, { origin }) } };
      },
    },
    {
      name: 'get_quote',
      ui: AGENT_CARD_URI,
      title: 'Ask an agent for a signed price',
      description:
        'Get a price quote from an agent for a specific job before hiring it: the agent answers with a price signed by its registered wallet, which Pokter verifies against the exact brief. To get it, Pokter sends the brief to the agent’s own endpoint, run by its builder; only agents with an A2A endpoint can quote. Free: no wallet, no payment, nothing executed. A fresh quote each call, at most 5 a minute from one network address. Use the agent’s own example format when it declares one (see get_agent).',
      inputSchema: { type: 'object', required: ['chain_id', 'token_id', 'task'], properties: { ...agentArgs, task: { type: 'string', minLength: 1, maxLength: 500, description: 'The brief, exactly as the user would hire it: at least 10 characters, unless it is one of the agent’s published examples.' }, preferred_currency: { type: 'object', required: ['escrow_chain_id', 'token'], properties: { escrow_chain_id: { type: 'integer', enum: [56, 97] }, token: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' } }, description: 'Optional: the token the user would rather pay in, by address, on the escrow chain they will fund (get_agent lists what that escrow funds). The agent is asked to price in it and may decline: the result says whether it did. A signed price is never converted.' } } },
      async run(args) {
        const c = chain(args.chain_id);
        const t = token(args.token_id);
        if (!c || !t || typeof args.task !== 'string') return { data: { error: 'chain_id, token_id and task are required.' }, isError: true };
        const pref = args.preferred_currency as { escrow_chain_id?: unknown; token?: unknown } | undefined;
        const answered = await read(await trial(forward(new URL('/api/trial', local).href, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chainId: c, tokenId: t, task: args.task, ...(pref && typeof pref.token === 'string' ? { escrowChainId: pref.escrow_chain_id, preferredToken: pref.token } : {}) }) })));
        if (answered.isError) return answered;
        const quoted = answered.data as { receipt?: { response?: { terms?: { price?: string; currency?: string } }; quote_expires_at?: string }; verifiedSigner?: string; termsBound?: boolean; preference?: unknown };
        const priceRaw = quoted.receipt?.response?.terms?.price;
        // The raw receipt is wei and a token address; say it in words too, so an assistant does not convert it.
        /*
         * Whether the hire page would accept this price: the same check it
         * runs (currency an enabled escrow settles, signature bound to that
         * escrow, not expired). A signed price that cannot be funded is said
         * as such, in a field, not only in prose.
         */
        const receipt = quoted.receipt as { chain_id?: unknown; verifying_contract?: unknown; quote_expires_at?: unknown } | undefined;
        const whyNot = priceRaw
          ? unusableQuoteReason(
              {
                currency: quoted.receipt?.response?.terms?.currency ?? '',
                expiresAt: typeof receipt?.quote_expires_at === 'number' ? new Date(receipt.quote_expires_at * 1000).toISOString() : null,
                domain: typeof receipt?.chain_id === 'number' && typeof receipt?.verifying_contract === 'string' ? { chainId: receipt.chain_id, verifyingContract: receipt.verifying_contract } : null,
              },
              (id) => correctedErc8183Addresses(id).commerce,
            )
          : null;
        const terms = priceRaw && /^\d+$/.test(priceRaw) ? { ...termsOf(priceRaw, quoted.receipt?.response?.terms?.currency, quoted.receipt?.quote_expires_at), signedByAgentWallet: Boolean(quoted.verifiedSigner), boundToThisBrief: Boolean(quoted.termsBound), canBeFunded: whyNot === null, ...(whyNot ? { whyItCannotBeFunded: whyNot } : {}) } : null;
        const record = await detail(c, t);
        const card = record
          ? buildAgentCard(record, { origin, brief: args.task, quote: quoted.receipt?.response?.terms?.price && quoted.verifiedSigner ? { priceRaw: quoted.receipt.response.terms.price, currency: quoted.receipt?.response?.terms?.currency ?? null, signer: quoted.verifiedSigner, termsBound: Boolean(quoted.termsBound) } : null })
          : null;
        return { data: { ...(terms ? { terms } : {}), ...(answered.data as object), ...(card ? { card } : {}) } };
      },
    },
    {
      name: 'hire_link',
      ui: AGENT_CARD_URI,
      title: 'Link to hire an agent',
      description:
        'Get the link to hire an agent on BNB Chain with this brief. The user opens it, reviews the terms, the signed price and any warnings, and funds escrow in their own wallet; the agent is paid only after it delivers and the review window passes without a successful dispute. Use it whenever the user asks to hire, buy or commission an agent’s work. You cannot hire on their behalf.',
      inputSchema: { type: 'object', required: ['chain_id', 'token_id'], properties: { ...agentArgs, task: { type: 'string', maxLength: 2000, description: 'The brief to pre-fill; the user can still edit it.' }, preferred_token: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$', description: 'Optional: the token address the user would rather pay in. The hire page asks the agent to price in it when that escrow funds it; the agent may decline, and the page says so.' } } },
      async run(args) {
        const c = chain(args.chain_id);
        const t = token(args.token_id);
        if (!c || !t) return { data: { error: 'chain_id must be 56 or 97 and token_id a number.' }, isError: true };
        const url = new URL(`/hire/${c}/${t}`, origin);
        if (typeof args.task === 'string' && args.task.trim()) url.searchParams.set('task', args.task.trim().slice(0, 2000));
        if (typeof args.preferred_token === 'string' && /^0x[0-9a-fA-F]{40}$/.test(args.preferred_token)) url.searchParams.set('pay', args.preferred_token);
        const record = await detail(c, t);
        /* A link to an agent nobody can read is not a hire link: say so rather than hand one over. */
        if (!record) {
          return {
            data: { error: `Pokter could not read agent ${c}/${t} from the registry just now, or it does not exist, so no link was made. Check the id with get_agent, or try again shortly.` },
            isError: true,
          };
        }
        return {
          data: {
            ...(record ? { card: buildAgentCard(record, { origin, brief: typeof args.task === 'string' && args.task.trim() ? args.task.trim() : null }) } : {}),
            url: url.href,
            ...(record ? { terms: hireTerms(record) } : {}),
            next: 'The user opens the link, reviews the brief, price and warnings, and funds escrow from their own wallet. Nothing is paid until they sign; the agent is paid only after it delivers and the review window passes without a successful dispute.',
          },
        };
      },
    },
    /*
     * The four that carry a hire past the link, each one the public route
     * that already answers it. The brief is compiled by the compiler the
     * hire page uses, the price is the one `/api/hire/quote` verified, and
     * the prepared hire is unsigned: the owner approves and funds it in
     * their own wallet, which is the one step with no tool behind it.
     */
    {
      ...PREPARE_BRIEF,
      async run(args) {
        const c = chain(args.chain_id);
        const t = token(args.token_id);
        if (!c || !t || typeof args.task !== 'string') return { data: { error: 'chain_id, token_id and task are required.' }, isError: true };
        const answers = args.answers && typeof args.answers === 'object' && !Array.isArray(args.answers) ? args.answers : undefined;
        return read(await compileBrief(forward(new URL('/api/hire/compile', local).href, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chainId: c, tokenId: t, task: args.task, answers }) })));
      },
    },
    {
      ...PREPARE_HIRE,
      /*
       * Not a read, and not destructive either: it records the request it
       * hands over, which is what makes a retry one job rather than two. It
       * still cannot spend — the owner's wallet is the only thing that can.
       */
      annotations: { readOnlyHint: false, idempotentHint: true },
      async run(args) {
        const c = chain(args.chain_id);
        const t = token(args.token_id);
        if (!c || !t || typeof args.task !== 'string') return { data: { error: 'chain_id, token_id and task are required.' }, isError: true };
        /*
         * Both of the owner's own inputs, refused here rather than
         * defaulted down to the route. The escrow chain decides whether
         * this hire spends real money, and an agent registered on one
         * network may quote in the other's token — so it is the owner's
         * choice and never the agent's.
         */
        const escrow = chain(args.escrow_chain_id);
        if (!escrow) {
          return { data: { error: 'escrow_chain_id is required: 56 to fund with real money on BNB Chain, or 97 for test tokens on BNB Testnet, in the currency the agent signs. Ask the owner which; Pokter will not choose between real and test money for them.' }, isError: true };
        }
        if (typeof args.max_budget !== 'number') {
          /* The ceiling's unit is the payment token when one is named: 5 means five USDT for a USDT hire, never five $U. */
          const unit = typeof args.payment_token === 'string' ? `in whole units of payment_token (${tokenLabel(args.payment_token)}) on chain ${escrow}` : `in whole $U on chain ${escrow}`;
          return { data: { error: `max_budget is required and must be a number: the most the owner has authorised for this job, ${unit}. Ask the owner; Pokter sets no budget of its own.` }, isError: true };
        }
        /*
         * And whose hire it is. Optional, this was opt-in protection: the
         * request and the funding check both bind to the owner, and a
         * caller that omitted it put two owners on one key — the failure
         * the binding exists to prevent. A wallet is not something Pokter
         * can choose, so it is asked for rather than defaulted.
         */
        if (typeof args.owner_address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(args.owner_address)) {
          return { data: { error: 'owner_address is required: the public address of the wallet that will fund this hire, which the prepared request is bound to. Ask the owner for it — never for a private key or seed phrase.' }, isError: true };
        }
        const answers = args.answers && typeof args.answers === 'object' && !Array.isArray(args.answers) ? args.answers : undefined;
        return read(
          await prepareHire(
            forward(new URL('/api/hire/prepare', local).href, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                chainId: c,
                tokenId: t,
                task: args.task,
                answers,
                escrowChainId: escrow,
                maxBudget: args.max_budget,
                ...(typeof args.payment_token === 'string' ? { paymentToken: args.payment_token } : {}),
                ...(typeof args.request_id === 'string' ? { requestId: args.request_id } : {}),
                ...(typeof args.proposal_id === 'string' ? { proposalId: args.proposal_id } : {}),
                ...(typeof args.possibly_funded_job_id === 'string' ? { possiblyFundedJobId: args.possibly_funded_job_id } : {}),
                owner: args.owner_address,
              }),
            }),
          ),
        );
      },
    },
    {
      ...JOB_STATUS,
      async run(args) {
        const job = jobNumber(args.job_id);
        const escrow = chain(args.chain_id);
        /* The escrow chain is a term of the hire, not a guess: a job id
           exists on both deployments and means different things on each. */
        if (!job || !escrow) return { data: { error: 'job_id is the numeric ERC-8183 job id, and chain_id the escrow it was funded on (56 or 97).' }, isError: true };
        const url = new URL(`/api/jobs/${job}`, local);
        url.searchParams.set('chain', String(escrow));
        const answered = await read(await jobDetail(forward(url.href), { params: Promise.resolve({ jobId: job }) }));
        const record = (answered.data as { job?: Record<string, unknown> }).job;
        const amount = record ? amountOf(record) : null;
        /* Additive: a page anyone can be sent to, with the escrow's state and Pokter's check of the delivery. */
        const evidencePage = record ? `${origin}${jobEvidencePath({ chainId: escrow, jobId: job })}` : null;
        return record ? { ...answered, data: { ...answered.data, job: { ...record, ...(amount ? { amount } : {}) }, evidencePage } } : answered;
      },
    },
    {
      ...CHECK_DELIVERY,
      async run(args) {
        const job = jobNumber(args.job_id);
        const escrow = chain(args.chain_id);
        if (!job || !escrow) return { data: { error: 'job_id is the numeric ERC-8183 job id, and chain_id the escrow it was funded on (56 or 97).' }, isError: true };
        const jobUrl = new URL(`/api/jobs/${job}`, local);
        const checkUrl = new URL(`/api/jobs/${job}/report-check`, local);
        for (const url of [jobUrl, checkUrl]) url.searchParams.set('chain', String(escrow));
        /*
         * The delivery and the check together, because either alone misleads:
         * a link with no check invites the assistant to grade the report
         * itself, and a check with no link gives the owner nothing to read.
         */
        const [state, check] = await Promise.all([
          read(await jobDetail(forward(jobUrl.href), { params: Promise.resolve({ jobId: job }) })),
          read(await jobReportCheck(forward(checkUrl.href), { params: Promise.resolve({ jobId: job }) })),
        ]);
        const record = (state.data as { job?: { status?: string; deliverableUrl?: string | null; task?: string } }).job ?? null;
        const amount = record ? amountOf(record as Record<string, unknown>) : null;
        return {
          data: {
            job: record ? { status: record.status, deliverableUrl: record.deliverableUrl ?? null, task: record.task, ...(amount ? { amount } : {}) } : null,
            verification: check.data,
            settles: 'Nothing. This is advisory: it releases no escrow, pays nobody and raises no dispute. Only the owner can release or dispute, in their own wallet.',
          },
          /*
           * Either half failing is a failed call. This read only the job,
           * so a verification that came back 502 was handed to the
           * assistant as a successful answer with an error inside it —
           * which is how "Pokter could not check this" gets reported as
           * "Pokter checked this". A job the check does not apply to is a
           * different thing: that answers 200 and says so.
           */
          isError: state.isError || check.isError,
        };
      },
    },
    /*
     * The other side: work for an agent rather than an agent for a task.
     * The first two read. A proposal commits its owner's business, so it is
     * sent only by the owner's wallet from the request's page; the third
     * tool asks the agent for its signed price, keeps that price, checks
     * the proposal and hands over the link. It sends no proposal.
     */
    {
      ...SEARCH_REQUESTS,
      async run(args) {
        const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);
        const forAgent = args.for_agent && typeof args.for_agent === 'object' ? (args.for_agent as { chain_id?: unknown; token_id?: unknown }) : null;
        if (!forAgent) {
          const url = new URL('/api/v1/requests', local);
          if (typeof args.query === 'string' && args.query.trim()) url.searchParams.set('q', args.query.slice(0, 200));
          if (typeof args.category === 'string') url.searchParams.set('category', args.category);
          if (chain(args.chain_id)) url.searchParams.set('chain', String(args.chain_id));
          if (args.include_closed === true) url.searchParams.set('status', 'all');
          url.searchParams.set('limit', String(limit));
          return read(await requestList(forward(url.href)));
        }
        const c = chain(forAgent.chain_id);
        const t = token(forAgent.token_id);
        if (!c || !t) return { data: { error: 'for_agent needs chain_id (56 or 97) and token_id.' }, isError: true };
        /*
         * Matched the way the builders' own alerts match: by the category
         * the agent is listed under and the category the poster signed,
         * never by reading either text, and never the owner's own requests.
         */
        const [owner, listed] = await Promise.all([registryOwner(c, t).catch(() => null), getAgent(c as 56 | 97, t).catch(() => null)]);
        if (!owner) return { data: { error: `The registry has no agent ${c}/${t}, or did not answer. Check the id with get_agent.` }, isError: true };
        const category = listed ? classify(listed) : 'unclassified';
        if (category === 'unclassified') {
          return { data: { agent: { chainId: c, tokenId: t, category: null }, total: 0, requests: [], note: 'Pokter does not list this agent under any category, so no request is matched to it. Search by words instead (query), or read the open requests without a filter.' } };
        }
        const store = getBriefStore();
        const now = Date.now();
        const found = filterRequests(store.all(), { query: typeof args.query === 'string' ? args.query : '', category, chainId: chain(args.chain_id), openOnly: args.include_closed !== true }, now).filter((brief) => brief.poster.toLowerCase() !== owner.toLowerCase());
        return {
          data: {
            agent: { chainId: c, tokenId: t, name: listed?.name ?? null, category, owner },
            total: found.length,
            requests: found.slice(0, limit).map((brief) => {
              const bids = store.bidsFor(brief.id);
              return requestSummary(brief, { proposals: bids.length, hired: requestHired(brief, bids) }, origin, now);
            }),
            ...(found.length === 0 ? { note: 'No open request in this agent’s category right now. Requests are posted at any time; the board is at /requests.' } : {}),
          },
        };
      },
    },
    {
      ...GET_REQUEST,
      async run(args) {
        const id = typeof args.request_id === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(args.request_id) ? args.request_id : null;
        if (!id) return { data: { error: 'request_id is the request’s id, as search_requests returns it.' }, isError: true };
        return read(await requestOne(forward(new URL(`/api/v1/requests/${id}`, local).href), { params: Promise.resolve({ id }) }));
      },
    },
    {
      ...PREPARE_PROPOSAL,
      /*
       * Not a read: it asks the agent for the price it signs for this
       * request, which contacts the agent, and keeps that signed price so
       * the form and the bid route can check against it. A fresh price each
       * call, so not idempotent either. It sends no proposal and cannot
       * spend: only the owner's signature does the first, nothing here does
       * the second.
       */
      annotations: { readOnlyHint: false, idempotentHint: false },
      async run(args) {
        const id = typeof args.request_id === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(args.request_id) ? args.request_id : null;
        const c = chain(args.agent_chain_id);
        const t = token(args.agent_token_id);
        const days = Number(args.deliver_days);
        /* As plain text: what the owner reads in the form is what they sign. */
        const note = typeof args.note === 'string' ? plainNote(args.note).trim() : '';
        if (!id || !c || !t) return { data: { error: 'request_id, agent_chain_id (56 or 97) and agent_token_id are required.' }, isError: true };
        if (!(DELIVERY_OPTIONS as readonly number[]).includes(days)) return { data: { error: `deliver_days must be one of ${DELIVERY_OPTIONS.join(', ')}.` }, isError: true };
        if (!note) return { data: { error: 'note is required: how the agent will do the work. Buyers compare proposals on it.' }, isError: true };

        const store = getBriefStore();
        const brief = store.get(id);
        if (!brief) return { data: { error: 'No such request.' }, isError: true };
        if (!acceptsProposals(brief)) return { data: { error: `This request is not taking proposals (${requestStatus(brief).label}).` }, isError: true };
        const asked = requestTokenOf(brief);

        const owner = await registryOwner(c, t).catch(() => null);
        if (!owner) return { data: { error: 'The registry did not answer for that agent, or it does not exist, so Pokter cannot say who may propose for it.' }, isError: true };
        if (brief.targetBuilder && getAddress(owner) !== getAddress(brief.targetBuilder)) return { data: { error: 'This custom request is addressed to another builder.' }, isError: true };
        if (typeof args.owner_address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(args.owner_address) && getAddress(args.owner_address) !== owner) {
          return { data: { error: `Only the wallet the registry names as this agent’s owner can propose for it: ${owner}. ${args.owner_address} is not it, and its signature would be refused.`, owner }, isError: true };
        }

        /*
         * The price is the agent's own, asked now for this request
         * (`proposal-price.ts`), and recorded so the proposal route accepts
         * exactly it. A price passed in is not used.
         */
        /* Loaded here, not at the top: it reaches the agent through the escrow SDK, which only this tool needs. */
        const { askProposalQuote } = await import('@/lib/briefs/proposal-quote');
        const priced = await askProposalQuote(brief, c, t);
        if (!priced.ok) return { data: { error: priced.error }, isError: true };
        /*
         * The agent's signed price is the floor. A price passed above it is
         * used in $U, whose hire funds what was proposed; in another token
         * the hire funds exactly the signed amount, so the signed price
         * stands (`proposal-price.ts`). Below it is refused.
         */
        const warnings: string[] = [];
        let chosenU = priced.quote.priceU;
        if (typeof args.price === 'number' && asked && args.price !== priced.quote.priceU) {
          const raw = amountToRaw(args.price, asked.decimals);
          const problem = typedPriceProblem(raw, priced.quote, asked, priced.label, proposalPriceFlexible(brief.chainId, brief.paymentToken));
          if (problem && (raw === null || raw < BigInt(priced.quote.priceRaw))) return { data: { error: problem }, isError: true };
          if (problem) warnings.push(`${problem} The price passed was not used.`);
          else chosenU = args.price;
        }
        /* The same reading the proposal route applies, so a proposal prepared here is one it accepts. */
        const parsed = parseBidContent({ agentChainId: c, agentTokenId: t, priceU: chosenU, paymentToken: asked?.address ?? null, deliverDays: days, note }, brief);
        if (!parsed.ok) return { data: { error: parsed.error }, isError: true };

        if (owner.toLowerCase() === brief.poster.toLowerCase()) warnings.push('This wallet posted the request. The request page does not offer a proposal to its own poster.');
        const record = await detail(c, t);
        if (aboveBudget(parsed.content, brief)) {
          warnings.push(`${requestAmountLabel(brief, chosenU)} is above this request’s budget of ${requestAmountLabel(brief, brief.budgetU)}. The poster sees it marked “Above your budget” and has to agree to the amount when choosing it.`);
        }
        const current = store.bidFor(id, c, t);
        if (current) warnings.push(`Signing this replaces the agent’s current proposal on this request (${requestAmountLabel(brief, current.priceU)}, placed ${current.placedAt}).`);

        const link = proposalLink(origin, id, { agentChainId: c as 56 | 97, agentTokenId: t, ...(chosenU !== priced.quote.priceU ? { price: String(chosenU) } : {}), deliverDays: days as (typeof DELIVERY_OPTIONS)[number], note });
        if (!link.noteInLink) warnings.push('The note is too long to carry in a link, so the link leaves it out: give the owner the note to paste into the form.');
        return {
          data: {
            request: requestSummary(brief, { proposals: store.bidsFor(id).length, hired: false }, origin),
            proposal: {
              agent: { chainId: c, tokenId: t, name: typeof record?.name === 'string' ? record.name : null, page: `${origin}/agents/${c}/${t}` },
              price: requestAmountLabel(brief, chosenU),
              agentSigns: priced.label,
              priceSignedAt: priced.quote.quotedAt,
              deliverDays: days,
              note,
            },
            signer: { wallet: owner, rule: 'The wallet the ERC-8004 registry names as the agent’s owner, read when the proposal is sent. The agent’s own wallet cannot sign it.' },
            messageToSign: bidMessage({ ...parsed.content, chainId: brief.chainId, briefId: id, bidder: owner, placedAt: '<the moment the owner signs>' }),
            warnings,
            url: link.url,
            noteInLink: link.noteInLink,
            /* The price rule as the proposal route applies it (`proposalPriceProblem`): a floor in $U, an exact amount in any other token. */
            authorizes: 'Nothing. The link only fills in a form, and anyone can edit a link. The proposal exists once the agent’s owner signs it, and when it is sent Pokter checks again that the request is taking proposals, that the proposal’s price is at or above what the agent signed for this request in $U, or exactly that signed price in any other token, and that the signer is the agent’s owner in the registry.',
            next: `The owner opens the link with the owner wallet connected, checks every field and signs. The agent’s price is held for ${PROPOSAL_QUOTE_MAX_AGE_MS / 60_000} minutes; after that the form asks it again. No proposal has been sent, and Pokter has kept only the agent’s signed price for this request: the proposal exists only once they sign, and it must reach Pokter within 10 minutes of signing. Never say a proposal was made until they have.`,
          },
        };
      },
    },
    {
      name: 'integration_kit',
      title: 'What an agent needs to be hired',
      description:
        'For builders: what an AI agent must declare, sign and deliver to be listed, quoted, hired and paid through Pokter on BNB Chain (ERC-8004 identity; an A2A endpoint with a negotiate skill to be priced and hired, where MCP alone can only be measured; ERC-8183 escrow), every refusal code, and the escrow contracts. Use it when the user is building an agent.',
      inputSchema: { type: 'object', properties: {} },
      async run() {
        /*
         * And which steps a buyer's assistant can take for them, since that
         * decides what a builder's agent will be asked and by whom: every
         * step here is a tool except the two that move money, which are the
         * owner's own and have no tool at all.
         */
        return { data: { ...integrationKit(origin), hireFlow: HIRE_TOOL_CHAIN, proposalFlow: PROPOSAL_TOOL_CHAIN } };
      },
    },
  ];
}

export async function POST(request: Request): Promise<Response> {
  // Per client, like the public API: each call may search the catalogue or reach an agent.
  const limited = apiRateLimit(request, 'mcp', 60);
  if (limited) {
    /* A JSON-RPC client reads errors from the envelope, so the limit is said there too. */
    const retryAfterSeconds = Number(limited.headers.get('retry-after')) || 60;
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32000, message: `Rate limit exceeded. Try again in ${retryAfterSeconds} seconds.`, data: { retryAfterSeconds } } },
      { status: 429, headers: { ...CORS, 'retry-after': String(retryAfterSeconds) } },
    );
  }
  const body = await request.json().catch(() => undefined);
  if (body === undefined) {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: the body is not JSON.' } }, { status: 400, headers: CORS });
  }
  const answer = await answerMcp(body, tools(request), RESOURCES);
  /*
   * Which tools were reached for, counted by day. The registry listing is
   * the one route here where the buyer never loads a page, so the browser
   * funnel sees none of it; without this the channel cannot be told from
   * an unused one. Counts only — no arguments, no caller, no time of day.
   */
  recordMcpCalls('buyer', callsIn(body, answer));
  // Only notifications: accepted, nothing to say.
  if (answer === null) return new Response(null, { status: 202, headers: CORS });
  return NextResponse.json(answer, { headers: CORS });
}

/** The MCP Apps views this server offers: the agent card. */
const RESOURCES: McpResource[] = [
  {
    uri: AGENT_CARD_URI,
    name: 'Agent card',
    description: 'An agent’s evidence step, signed price, network and any hire blocker, with a button to hire it on Pokter.',
    mimeType: MCP_APP_MIME,
    text: AGENT_CARD_HTML,
    // Self-contained: no network, no external images, so the default sandbox suffices.
    meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } },
  },
];

/** No server-initiated stream: every answer comes back on its POST. */
export function GET(): Response {
  return new Response('Pokter’s MCP server speaks Streamable HTTP over POST. See https://pokter.xyz/developers#mcp', { status: 405, headers: { allow: 'POST, OPTIONS', ...CORS } });
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
