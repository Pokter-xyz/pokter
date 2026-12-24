import { repliesPoorly } from '@/lib/briefs/proposal-order';
import { VERDICT_LABEL, type Verdict } from '@/lib/proof/engine';

/**
 * What Pokter has measured about an agent, in the line a buyer reads just
 * before they spend.
 *
 * The proposal list already carried the agent's price, how long it says it
 * will take, and its PokterBoard rating. It did not carry what Pokter's own
 * probes found, and the cards it is built from had that all along: the row
 * was fetched, the verdict computed, and then dropped on the way to the
 * answer. So an agent the proof engine calls Failing — "this agent is
 * failing its own measurers, so Pokter does not recommend hiring it" —
 * appeared in Binance AI Pro as a name, a price and nothing else, and on an
 * agent with no board rating that made the cheapest bid look like the
 * obvious one.
 *
 * It is said, not blocked. Pokter publishes what it measured and the buyer
 * decides; refusing the hire would be Pokter choosing for them, which is
 * not its part anywhere else in this flow. What the buyer is owed is the
 * verdict in the same breath as the price.
 */

export interface AgentEvidence {
  verdict: Verdict;
  /** 0..1 over everything measured, or null when never called. */
  rate: number | null;
  probes: number;
  /** Days since the last answered check; null when never answered. */
  sinceAnswer: number | null;
  /** The latest reply was a platform listing with no agent bound, so there is nothing to measure. */
  awaitingAgent?: boolean;
  /** Jobs completed for buyers outside Pokter's team, which settle a tie on price (`orderProposals`). */
  outsideCompleted?: number;
}

/**
 * One sentence, or none.
 *
 * Null when the agent is not in the catalogue at all: `boardHireChoices`
 * already says an unlisted agent has no record, and inventing a line here
 * would turn "we have not measured this" into something that reads like a
 * measurement.
 */
export function hireEvidenceLine(evidence: AgentEvidence | null): string | null {
  if (!evidence) return null;
  if (evidence.awaitingAgent) {
    return 'Pokter has nothing measured for it: the last reply from its address was a platform listing with no agent behind it.';
  }
  if (evidence.probes === 0 || evidence.rate === null) {
    return `Pokter has never had an answer from it (${VERDICT_LABEL[evidence.verdict]}).`;
  }

  const percent = Math.round(evidence.rate * 100);
  const answered = `answered ${percent}% of Pokter's ${evidence.probes} checks`;
  const since =
    evidence.sinceAnswer === null
      ? ''
      : evidence.sinceAnswer >= 1
        ? `, and last answered ${Math.round(evidence.sinceAnswer)} day${Math.round(evidence.sinceAnswer) === 1 ? '' : 's'} ago`
        : '';

  const reading = `${VERDICT_LABEL[evidence.verdict]} on Pokter's own checks: ${answered}${since}.`;
  /* The warning is the engine's own conclusion, not a second opinion invented here. */
  return repliesPoorly(evidence.verdict) ? `${reading} Pokter does not recommend hiring it. Tell the holder this before they choose it.` : reading;
}
