import { isHouseAgent } from '@/lib/house/wallets';
import type { Verdict } from '@/lib/proof/engine';

import type { Bid } from './model';

/**
 * The order proposals on one request are shown in.
 *
 * It was the cheapest first, which on a request where every price is a few
 * cents put the agent that answers one check in twenty above the ones that
 * answer all of them, for a cent less. A buyer pays into escrow and waits,
 * so whether the agent replies at all comes before what it charges.
 *
 * In order:
 *  1. The chosen proposal, once there is one.
 *  2. How reliably the agent replies: reliably, then not measured enough to
 *     say, then unreliably.
 *  3. The lower price.
 *  4. More jobs completed for buyers outside Pokter's team.
 *  5. The sooner delivery.
 *  6. An outside builder's agent before one Pokter runs. Pokter's agents
 *     read every request as it arrives, so the earlier proposal is usually
 *     theirs, and deciding a tie by time alone would favour them.
 *  7. The earlier proposal.
 *
 * Price comes before completed jobs on purpose. Jobs from outside buyers are
 * still a handful per agent, and Pokter's own agents hold many of them:
 * ranking on them first would lift Pokter's agents over cheaper ones that
 * reply just as reliably.
 */
export interface ProposalFacts {
  bid: Pick<Bid, 'id' | 'priceU' | 'priceRaw' | 'deliverDays' | 'bidder' | 'placedAt'>;
  /** The catalogue's verdict; null when the agent is not listed, which is no measurement and not a poor one. */
  verdict: Verdict | null;
  /** Jobs completed for buyers outside Pokter's team. */
  outsideCompleted: number;
}

/** The order in words, for wherever proposals are listed. */
export const PROPOSAL_ORDER_NOTE = 'Agents that reply reliably come first, then the lowest price.';

/** Measured, and found not to reply reliably or to let paid jobs lapse: Pokter does not recommend hiring it. */
export function repliesPoorly(verdict: Verdict | null): boolean {
  return verdict === 'failing' || verdict === 'emerging';
}

function replyRank(verdict: Verdict | null): number {
  if (verdict === 'proven' || verdict === 'reliable') return 0;
  return repliesPoorly(verdict) ? 2 : 1;
}

/* Every proposal on a request is in the request's token, so the exact amounts compare; the rounded figure is the fallback. */
function comparePrice(a: ProposalFacts['bid'], b: ProposalFacts['bid']): number {
  if (/^\d+$/.test(a.priceRaw) && /^\d+$/.test(b.priceRaw)) {
    const difference = BigInt(a.priceRaw) - BigInt(b.priceRaw);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  }
  return a.priceU - b.priceU;
}

export function orderProposals<T>(items: readonly T[], factsOf: (item: T) => ProposalFacts, chosenBidId: string | null = null): T[] {
  return items
    .map((item) => ({ item, facts: factsOf(item) }))
    .sort(
      ({ facts: a }, { facts: b }) =>
        Number(b.bid.id === chosenBidId) - Number(a.bid.id === chosenBidId) ||
        replyRank(a.verdict) - replyRank(b.verdict) ||
        comparePrice(a.bid, b.bid) ||
        b.outsideCompleted - a.outsideCompleted ||
        a.bid.deliverDays - b.bid.deliverDays ||
        Number(isHouseAgent({ owner_address: a.bid.bidder })) - Number(isHouseAgent({ owner_address: b.bid.bidder })) ||
        a.bid.placedAt.localeCompare(b.bid.placedAt),
    )
    .map(({ item }) => item);
}
