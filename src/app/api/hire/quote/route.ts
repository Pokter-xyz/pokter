import { NextResponse } from 'next/server';
import { preferenceReport, preferredCurrency } from '@/lib/network/currency-preference';
import { paymentTokenAt } from '@/lib/network/tokens';

import { unpayablePriceNote } from '@/lib/erc8183/payable';
import { quoteUsableForEscrow } from '@/lib/erc8183/negotiation';
import { POKTER_TERMS, requestQuote } from '@/lib/erc8183/quote';
import { escrowChainForCurrency, isEscrowChain } from '@/lib/network/escrow';
import { BRIEF_MIN, briefAcceptable, declaredBriefs } from '@/lib/hire/brief';
import { declaredTaskProblems } from '@/lib/hire/task-fields';
import { preflightHireBrief } from '@/lib/erc8183/hire-preflight';
import { briefRefusalBody } from '@/lib/erc8183/skill-request';
import { getAgent, ScanError } from '@/lib/scan/client';
import type { ChainId } from '@/lib/scan/types';
import { consumeRateLimit, requestClientKey } from '@/lib/security/rate-limit';
import { getJobStore } from '@/lib/erc8183/store';
import { hireCriteria } from '@/lib/proofrun/hire-criteria';
import { specHashFromCriteria } from '@/lib/proofrun/acceptance';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { describeQuoteFailure, quoteFailure, type FailureLayer, type QuoteFailure, withRecentQuote } from '@/lib/hire/failure';
import { getProbeStore } from '@/lib/history/store';
import { recordHireAttempt } from '@/lib/builder/diagnostics/store';
import { canonicalTokenId, type AttemptCode } from '@/lib/builder/diagnostics/attempt';
import { withRegisteredWallet } from '@/lib/registry/live-agent';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * A seller's signed quote for the brief about to be funded.
 *
 * Sellers that answer `negotiate` sign over the request as well as the
 * response, so the hash commits to this exact task and these exact terms.
 * A quote fetched earlier — by the sweep, for the price on the card, or for
 * a draft the buyer has since edited — does not govern the job that gets
 * funded, which is why this runs at the moment of hiring rather than
 * reusing what the catalogue already holds.
 *
 * Read-only: it moves no funds, grants no permission and writes nothing on
 * chain. What it returns is only ever handed back to the buyer's own
 * funding call, which commits it into the job description.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const rate = consumeRateLimit(`hire-quote:${requestClientKey(request)}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many quote requests. Wait a moment and try again.' },
      { status: 429, headers: { 'retry-after': String(rate.retryAfterSeconds) } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }

  const chainId = Number(body.chainId) as ChainId;
  const task = String(body.task ?? '').trim();
  /*
   * One spelling, settled before anything is read or written.
   *
   * This route accepts any run of digits, and three stores key off what it
   * passes down — brief quotes, quote intents and hire attempts. A caller
   * at `tokenId=045422` wrote rows under the padded key that neither the
   * public agent card nor a builder's diagnostics ever asks for, because
   * both look up the spelling the registry uses. Canonicalising here is
   * what makes those three agree; doing it inside each store would be
   * three chances to forget.
   */
  const tokenId = canonicalTokenId(String(body.tokenId ?? ''));
  if ((chainId !== 56 && chainId !== 97) || tokenId === null) {
    return NextResponse.json({ error: 'Invalid agent identifier.' }, { status: 400 });
  }
  /*
   * Acceptance criteria to put inside the negotiated terms, which the
   * agent's signature then covers. Bounded so a caller cannot make the
   * negotiation large.
   *
   * This used to say they were "supplied by ProofRun from a spec, never
   * composed here", and nothing ever supplied any: the field was reachable
   * and unused, so every hire was quoted without one and every receipt
   * read `pokter-asserted`. A caller's own criteria still win; where none
   * are sent, `hireCriteria` composes them for the hires ProofRun will
   * actually check, which is what makes the binding the normal case rather
   * than something a buyer has to know to ask for.
   */
  const rawCriteria = body.successCriteria;
  if (rawCriteria !== undefined && (!Array.isArray(rawCriteria) || rawCriteria.length > 8 || rawCriteria.some((c) => typeof c !== 'string' || c.length === 0 || c.length > 200))) {
    return NextResponse.json({ error: 'successCriteria must be up to 8 non-empty strings of at most 200 characters.' }, { status: 400 });
  }
  const suppliedCriteria = Array.isArray(rawCriteria) && rawCriteria.length > 0 ? (rawCriteria as string[]) : undefined;
  /*
   * The agent's category when the caller knows it, as the hire envelope
   * records it. `venusHealthJob` reads it there at check time, so passing
   * it keeps the hire and the check agreeing about which jobs are this
   * check's; without it the brief alone decides, which is stricter and
   * never wrong, only narrower.
   */
  const hireCategory = typeof body.category === 'string' ? body.category : null;
  /*
   * The buyer's preferred currency, before negotiation: a token Pokter funds
   * on the escrow chain the buyer chose. Sent to the agent beside the brief;
   * the agent signs in whatever it accepts, and the hire funds exactly that.
   * Anything Pokter cannot fund there is refused here rather than asked for.
   */
  const preferredEscrow = Number(body.escrowChainId);
  const preferred = typeof body.preferredToken === 'string' && body.preferredToken
    ? preferredCurrency(preferredEscrow, body.preferredToken)
    : null;
  if (typeof body.preferredToken === 'string' && body.preferredToken && !preferred) {
    return NextResponse.json({ error: `Pokter does not fund ${body.preferredToken} on chain ${body.escrowChainId}, so it cannot be asked for.`, layer: 'input', code: 'preference-not-offered' }, { status: 400 });
  }
  const successCriteria = suppliedCriteria ?? hireCriteria({ category: hireCategory, brief: task });
  if (task.length > 2000) {
    return NextResponse.json(
      { error: 'The brief must be 2000 characters or fewer.' },
      { status: 400 },
    );
  }

  /* Only the index saying the agent is not there means it is not there. A busy or failing index was reported the same way. */
  const indexed = await getAgent(chainId, tokenId).catch((error: unknown) => (error instanceof ScanError && error.status === 404 ? null : 'unread' as const));
  if (indexed === 'unread') {
    return NextResponse.json({ error: 'Pokter could not read this agent from the registry index just now. Nothing was asked for; try again in a minute.', layer: 'network', code: 'agent-unread', retryable: true }, { status: 503 });
  }
  if (!indexed) {
    return NextResponse.json({ error: 'No such agent.' }, { status: 404 });
  }
  /* The wallet the quote is checked against and the job pays, as the registry names it now (`registeredAgentWallet`). */
  const agent = await withRegisteredWallet(indexed);

  /*
   * Every outcome from here on is recorded for the agent's builder before
   * it is returned, because this route is the only place a buyer's own
   * attempt can be seen. The sweep asks the same question on a schedule and
   * writes `quote_failures`, and a builder reading that row cannot tell
   * Pokter's traffic from a customer's — which is the gap builder
   * diagnostics exists to close, so what it records has to come from the
   * buyer's path and nowhere else.
   *
   * Declared here rather than beside the seller's refusals, which is where
   * it used to sit: eight returns stood in front of it, two of them
   * classified failures with a code and a layer, and both were dropped on
   * the floor. A buyer bounced at 400 for a brief their agent's own card
   * could not be matched against is the builder's problem more than any
   * timeout is — and while it was happening the panel printed "every buyer
   * who asked got a signed price".
   *
   * Never the brief and never the caller: `recordHireAttempt` hashes both
   * with a per-database salt to collapse retries and keeps neither.
   */
  const noted = (
    outcome: 'quoted' | 'stopped',
    at: { code?: AttemptCode | null; layer?: FailureLayer | null; sellerReason?: string | null; escrowChainId?: number | null } = {},
  ) =>
    recordHireAttempt({
      request,
      chainId,
      tokenId,
      brief: task,
      source: 'buyer',
      outcome,
      escrowChainId: at.escrowChainId ?? null,
      code: at.code ?? null,
      layer: at.layer ?? null,
      sellerReason: at.sellerReason ?? null,
    });

  /*
   * The length floor steps aside for a brief the agent published.
   * Checked after the agent is loaded, because deciding needs its card.
   */
  if (!(await briefAcceptable(task, agent))) {
    noted('stopped', { code: 'brief-too-short', layer: 'input' });
    return NextResponse.json(
      { error: `The brief must be at least ${BRIEF_MIN} characters, or one of the examples this agent publishes on its card.` },
      { status: 400 },
    );
  }

  /*
   * The same rules the hire form applies, enforced here: a JSON task is
   * read against the examples the agent declares before any seller sees it.
   */
  if (/^[[{]/.test(task)) {
    const problems = declaredTaskProblems(task, await declaredBriefs(agent));
    if (problems.length > 0) {
      noted('stopped', { code: 'invalid-task', layer: 'input' });
      return NextResponse.json(
        { error: `The brief does not match what ${agent.name || `Agent #${tokenId}`} declares: ${problems.join('; ')}.`, layer: 'input', code: 'invalid-task', problems },
        { status: 400 },
      );
    }
  }

  /*
   * The structured request Pokter will send, settled before the escrow is
   * funded rather than at delivery.
   *
   * Job 1585 was quoted here, signed, funded, and then failed delivery for
   * a day because `agent_evidence` reads its subject from `data.agent` and
   * nothing filled it. The same `skillRequestData` the courier uses decides
   * it now, so a brief that cannot be turned into a request costs the buyer
   * a message instead of a deadline. An agent whose skills Pokter cannot
   * read is not refused — see `hire-preflight`.
   */
  const preflight = await preflightHireBrief({ chainId, tokenId, task, agent });
  if (!preflight.ok) {
    /* Pokter's own refusal, under the code it already classified it with:
       the brief could not be turned into a request for any skill the card
       declares, so no agent was called and nothing was paid. */
    noted('stopped', { code: preflight.code, layer: 'input' });
    return NextResponse.json(
      briefRefusalBody({
        message: preflight.message,
        code: preflight.code,
        skill: preflight.skill,
        candidates: preflight.candidates,
        questions: preflight.brief?.missing,
      }),
      { status: 400 },
    );
  }

  let refusal: string | null = null;
  let failure: QuoteFailure | null = null;
  const quote = await requestQuote(agent, {
    timeoutMs: 20_000,
    preferredCurrency: preferred,
    enquiry: { task_description: task, terms: successCriteria ? { ...POKTER_TERMS, success_criteria: successCriteria } : POKTER_TERMS },
    onRefused: (reason) => {
      refusal = reason;
    },
    onFailure: (reason) => {
      failure = reason;
    },
  });
  if (!quote && failure) {
    // Said by layer, with the status that fits it: a seller declining is not a gateway failure.
    const known = withRecentQuote(failure as QuoteFailure, getProbeStore().quotesFor([{ chainId, tokenId }]).get(`${chainId}:${tokenId}`)?.quotedAt);
    const { message, status } = describeQuoteFailure(known.code === 'seller-declined' && refusal ? { ...known, sellerReason: refusal } : known, agent.name || `Agent #${tokenId}`);
    noted('stopped', { code: known.code, layer: known.layer, sellerReason: refusal ?? known.sellerReason ?? null });
    return NextResponse.json({ error: message, layer: known.layer, code: known.code, retryable: known.retryable }, { status });
  }
  if (!quote) {
    /*
     * A seller that says why is quoted verbatim. "lp_tier_plan needs the
     * token address" is a brief the buyer can fix; "it may be unreachable"
     * reads as a broken agent and loses the hire. Attributed, because these
     * are the seller's words and not Pokter's assessment.
     */
    const fallback = quoteFailure(refusal ? 'seller-declined' : 'no-quote');
    noted('stopped', { code: fallback.code, layer: fallback.layer, sellerReason: refusal });
    return NextResponse.json(
      {
        error: refusal
          ? `${agent.name} declined this brief: “${refusal}”`
          : 'The agent did not return a signed quote for this brief. It may be unreachable, or may not sell this work.',
        /* Coded, so the hire page can tell an agent saying no from one that could not be asked. */
        layer: fallback.layer,
        code: fallback.code,
        retryable: fallback.retryable,
      },
      { status: 502 },
    );
  }

  /*
   * Refused here rather than at funding time. Both of these produce a quote
   * that verifies and still cannot govern the job — the signature is honest
   * and bound to somewhere else — and finding that out after the escrow is
   * funded costs the buyer the wait for the deadline to pass.
   */
  // The escrow is the one that settles in the quoted token, so a price in
  // mainnet $U is funded on mainnet when mainnet is enabled, and refused here
  // when it is not.
  const escrowChainId = escrowChainForCurrency(quote.currency);
  /*
   * A buyer's brief got a signed, verified quote: proof this agent can be
   * priced, whatever the sweep's generic request got back
   * (`currentHireBlocker`). Recorded before the refusals below and carrying
   * whether an escrow settles its currency, because an agent signing
   * something unpayable must not read as an agent that can be hired — that
   * is the one thing a signature cannot establish.
   *
   * `payable` is the currency question only, which is the claim the
   * `payment-incompatible` blocker makes in so many words. The domain
   * checks under it refuse a quote for a different reason — honestly signed,
   * bound elsewhere — and have their own, so they do not fold in here.
   *
   * Bookkeeping, so a failed write never costs the quote.
   */
  try {
    getProbeStore().noteBriefQuote(chainId, tokenId, { payable: escrowChainId !== null });
  } catch {
    /* Nothing to do: the quote stands. */
  }
  if (escrowChainId === null) {
    noted('stopped', { code: 'payment-incompatible', layer: 'payment' });
    return NextResponse.json(
      {
        error: unpayablePriceNote(quote.currency, !isEscrowChain(56)),
        reason: 'currency',
        layer: 'payment',
        code: 'payment-incompatible',
        retryable: false,
      },
      { status: 409 },
    );
  }
  const usable = quoteUsableForEscrow(
    {
      expiresAt: quote.expiresAt ? Date.parse(quote.expiresAt) / 1000 : undefined,
      domain: quote.domain
        ? {
            chainId: quote.domain.chainId,
            verifyingContract: quote.domain.verifyingContract as `0x${string}`,
          }
        : undefined,
    },
    escrowChainId,
    new Date(),
    correctedErc8183Addresses(escrowChainId).commerce,
  );
  if (!usable.usable) {
    noted('stopped', {
      code: usable.code === 'expired' ? 'quote-expired' : 'payment-incompatible',
      layer: usable.code === 'expired' ? 'protocol' : 'payment',
      escrowChainId,
    });
    return NextResponse.json(
      {
        error: usable.reason,
        reason: 'domain',
        // Expired is worth asking again; a quote for another chain or contract is not.
        layer: usable.code === 'expired' ? 'protocol' : 'payment',
        code: usable.code === 'expired' ? 'quote-expired' : 'payment-incompatible',
        retryable: usable.code === 'expired',
      },
      { status: 409 },
    );
  }

  /*
   * Recorded before the buyer funds, so the job this quote governs is known
   * to be Pokter's by its hash alone: recoverable if the tab closes, and not
   * claimable for another marketplace's job in the same format.
   */
  try {
    getJobStore().recordQuoteIntent({
      negotiationHash: quote.negotiationHash,
      escrowChainId,
      /* The wallet the signature was checked against: by construction the registered one (`verifyNegotiationSignature` returns only the wallet it was told to expect). */
      provider: quote.signer,
      agentChainId: chainId,
      agentTokenId: tokenId,
      agentName: agent.name || `Agent #${tokenId}`,
    });
  } catch {
    /* A record that cannot be written costs recovery, not the quote. */
  }

  /*
   * And what the agent agreed to, keyed by the same hash the escrow will
   * hold. The binding below is returned to this caller and then gone; a
   * receipt is written days later, from the chain, with the signature and
   * the terms long out of reach. Without this row the receipt page had
   * nothing to read and fell back to the scenario default, so a job whose
   * agent had signed still published `pokter-asserted`.
   *
   * Written whenever criteria were sent, including when the agent did not
   * echo them: "asked and declined" is a different fact from "never
   * asked", and only the row can tell them apart afterwards.
   */
  /*
   * The spec the criteria name, read from the criteria themselves so a
   * caller's own set is recorded by the same rule as a composed one.
   */
  const specHashSent = specHashFromCriteria(successCriteria);
  if (successCriteria && specHashSent) {
    try {
      getJobStore().recordCriteriaAgreement({
        negotiationHash: quote.negotiationHash,
        specHash: specHashSent,
        sentCriteria: successCriteria,
        signedCriteria: quote.signedCriteria,
        /*
         * Always true for a quote that exists: `requestQuote` refuses a
         * quote whose signature does not cover its terms, as
         * `terms-mismatch`, before it is ever returned. Recorded as a
         * field rather than assumed at read time because `bindingFor`
         * takes it, and a row that silently meant "probably" would be the
         * wrong kind of convenient.
         */
        termsBound: true,
        task,
        provider: quote.signer,
        escrowChainId,
        quotedAt: new Date().toISOString(),
      });
    } catch {
      /* Same rule: a row that cannot be written costs the binding, not the hire. */
    }
  }

  noted('quoted', { escrowChainId });

  /* The money the price is in, named by address with its scale. `priceU` is that amount in whole units of it, whatever the token. */
  const token = paymentTokenAt(escrowChainId, quote.currency);
  const signedSymbol = token ? (token.symbol === 'U' ? '$U' : token.symbol) : quote.currency;
  return NextResponse.json({
    token: token ? { address: token.address, symbol: signedSymbol, decimals: token.decimals, chainId: token.chainId, disclosure: token.disclosure ?? null } : null,
    /* Whether the agent signed in the currency asked for; never converted when it did not. */
    preference: preferenceReport(preferred, quote.currency, agent.name),
    quote: {
      negotiationHash: quote.negotiationHash,
      providerSignature: quote.providerSignature,
      priceRaw: quote.priceRaw,
      priceU: quote.priceU,
      currency: quote.currency,
      signer: quote.signer,
      expiresAt: quote.expiresAt,
      domain: quote.domain,
      anchor: quote.anchor,
    },
    /*
     * Whether the agent signed the acceptance criteria it was sent:
     * `signed-terms` when the spec line (which fixes every criterion by
     * hash) is inside the terms its signature covers, or, with no spec
     * line, every criterion is; otherwise they are only recorded by Pokter.
     */
    binding: successCriteria
      ? quote.criteriaSigned
        ? { kind: 'signed-terms' as const, negotiationHash: quote.negotiationHash, boundAt: quote.quotedAt }
        : { kind: 'pokter-asserted' as const }
      : null,
    /* The escrow this price can be paid on, which the caller funds and no other. */
    escrowChainId,
    /* The exact text the signature covers, so the caller funds that and not a variant. */
    task,
    /*
     * What Pokter will ask, beyond the brief itself: the skill it resolved
     * and the subject it read out of the brief. Shown to the buyer so the
     * request they are funding is the request they can see.
     */
    request: { skill: preflight.skill, subject: preflight.subject },
    /*
     * And the whole compiled request, for the buyer to read against their
     * own words before they confirm it.
     *
     * `brief.payload` is the text this signature covers and the text the
     * courier will send. Returned rather than recomputed in the browser so
     * there is one authority for it: a payload the page composed itself
     * could differ from the server's by a space and still be quoted,
     * funded, and then refused by the agent.
     */
    brief: preflight.brief,
    observedAt: new Date().toISOString(),
  });
}
