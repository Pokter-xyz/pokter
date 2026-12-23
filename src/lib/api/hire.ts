import { innerRequestFor } from './inner-request';

/**
 * Hiring from a program: the three calls a builder's own code makes.
 *
 * Each is the route the hire page already uses, called with the caller's own
 * headers so it is rate-limited and logged as them, and answered in the
 * fields a program needs. So a price asked for here is verified, refused and
 * recorded exactly as one asked for on the site, and there is no second
 * payment path: the caller's wallet builds, checks and signs every
 * transaction itself (`public/examples/hire-from-code.mjs`), and nothing
 * here returns one.
 */

type Handler = (request: Request) => Promise<Response>;
export type Answer = { status: number; body: Record<string, unknown> };

const isEscrow = (chain: number): chain is 56 | 97 => chain === 56 || chain === 97;
const bad = (error: string): Answer => ({ status: 400, body: { error } });
const readJson = async (response: Response) => (await response.json().catch(() => ({}))) as Record<string, unknown>;

/** The body of a refusal, in the fields every quote refusal carries. */
function refusal(status: number, body: Record<string, unknown>): Answer {
  const { error, code, layer, retryable } = body;
  return { status, body: { error: error ?? 'The agent did not return a signed price.', ...(code ? { code } : {}), ...(layer ? { layer } : {}), ...(typeof retryable === 'boolean' ? { retryable } : {}) } };
}

/** `POST /api/v1/quotes`: a price the agent signs for exactly this task, on the escrow and in the token the caller names. */
export async function quoteForCode(request: Request, quoteRoute: Handler): Promise<Answer> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad('Expected a JSON body.');
  const chainId = Number(body.chainId);
  const escrowChainId = Number(body.escrowChainId);
  const tokenId = String(body.tokenId ?? '');
  if (!isEscrow(chainId) || !/^\d{1,30}$/.test(tokenId)) return bad('chainId (56 or 97) and tokenId name the agent, as its page address does: /agents/{chainId}/{tokenId}.');
  /* Real or test money is the caller's choice, and never a default. */
  if (!isEscrow(escrowChainId)) return bad('escrowChainId is required: 56 to pay on BNB Chain with real money, or 97 to pay on BNB Testnet with test tokens.');
  if (typeof body.task !== 'string' || !body.task.trim()) return bad('task is required: the work, in words, as the agent will sign it.');
  if (body.task !== body.task.trim()) return bad('task must not start or end with a space or a new line: the agent signs it exactly as sent.');
  const paymentToken = typeof body.paymentToken === 'string' ? body.paymentToken : undefined;
  if (body.paymentToken !== undefined && !/^0x[0-9a-fA-F]{40}$/.test(paymentToken ?? '')) return bad('paymentToken is a token address.');

  const response = await quoteRoute(innerRequestFor(request)('/api/hire/quote', { chainId, tokenId, task: body.task, escrowChainId, ...(paymentToken ? { preferredToken: paymentToken } : {}) }));
  const answer = await readJson(response);
  if (!response.ok) return refusal(response.status, answer);

  const quote = answer.quote as { priceRaw: string; signer: string; expiresAt: string | null; anchor: Record<string, unknown> | null };
  const token = answer.token as { address: string; symbol: string; decimals: number } | null;
  if (answer.escrowChainId !== escrowChainId) {
    return refusal(409, { error: `The agent signed a price that settles on chain ${answer.escrowChainId}, and you asked to pay on chain ${escrowChainId}. Nothing was agreed.`, code: 'chain-not-asked-for', layer: 'payment', retryable: false });
  }
  if (paymentToken && token?.address.toLowerCase() !== paymentToken.toLowerCase()) {
    return refusal(409, { error: `The agent signed a price in ${token?.symbol ?? 'another token'}, not the token you asked for. Nothing was agreed.`, code: 'token-not-asked-for', layer: 'payment', retryable: false });
  }
  return {
    status: 200,
    body: {
      agent: { chainId, tokenId },
      escrowChainId,
      task: answer.task,
      price: { raw: quote.priceRaw, token },
      provider: quote.signer,
      expiresAt: quote.expiresAt,
      /* The agent's signed terms, whole, to check and then to put in the job. Null when the agent signs in a form BNB's agent SDK does not define. */
      signedQuote: quote.anchor,
    },
  };
}

/** `POST /api/v1/jobs`: a job the caller funded is recorded, and its agent told to start. Both read the job from the escrow first. */
export async function announceFromCode(
  request: Request,
  routes: { index: Handler; notify: Handler },
  indexedJob: (chainId: number, jobId: string) => { agentChainId?: number; agentTokenId: string; provider: string } | null,
): Promise<Answer> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const chainId = Number(body?.chainId);
  const jobId = String(body?.jobId ?? '');
  if (!isEscrow(chainId) || !/^\d{1,18}$/.test(jobId)) return bad('chainId (56 or 97) and jobId name the funded job.');
  const inner = innerRequestFor(request);

  const indexed = await routes.index(inner('/api/jobs/index', { chainId, jobId }));
  if (!indexed.ok) return { status: indexed.status, body: { error: (await readJson(indexed)).error ?? 'The job could not be recorded.' } };
  const job = indexedJob(chainId, jobId);
  if (!job) return { status: 502, body: { error: 'The job was read, and could not be kept. Try again.' } };

  /* Records from before agentChainId existed are mainnet identities. */
  const agentChainId = job.agentChainId ?? 56;
  /* A notice that fails is not the caller's to fix: the job is recorded, and Pokter's own sweep tells the agent again. */
  const told = await routes.notify(inner('/api/notify-funded', { agentChainId, tokenId: job.agentTokenId, jobId, provider: job.provider, escrowChainId: chainId }));
  return { status: 200, body: { chainId, jobId, recorded: true, agentTold: told.ok, agent: { chainId: agentChainId, tokenId: job.agentTokenId } } };
}

/** `GET /api/v1/jobs/{chainId}/{jobId}`: where a job stands, and where its answer is once delivered. */
export async function jobForCode(request: Request, chain: string, jobId: string, jobRoute: (request: Request, context: { params: Promise<{ jobId: string }> }) => Promise<Response>): Promise<Answer> {
  const chainId = Number(chain);
  if (!isEscrow(chainId) || !/^\d{1,18}$/.test(jobId)) return { status: 404, body: { error: 'Job not found.' } };
  const passed = innerRequestFor(request)('/', {}).headers;
  const response = await jobRoute(new Request(new URL(`/api/jobs/${jobId}?chain=${chainId}`, new URL(request.url).origin), { headers: passed }), { params: Promise.resolve({ jobId }) });
  const answer = await readJson(response);
  if (!response.ok) return { status: response.status, body: { error: answer.error ?? 'The job could not be read.' } };
  const job = answer.job as { status: string; agentChainId: number; agentTokenId: string; provider: string; budgetRaw: string; paymentToken: string | null; expiredAt: string; deliverableUrl: string | null };
  return {
    status: 200,
    body: {
      chainId,
      jobId,
      status: job.status,
      agent: { chainId: job.agentChainId, tokenId: job.agentTokenId },
      client: answer.client,
      provider: job.provider,
      amount: { raw: job.budgetRaw, label: answer.amount, token: job.paymentToken },
      deadline: job.expiredAt,
      deliverableUrl: job.deliverableUrl,
    },
  };
}
