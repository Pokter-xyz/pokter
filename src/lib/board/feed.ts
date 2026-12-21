import { requestAmountLabel, requestCategoryLabel, type Brief } from '@/lib/briefs/model';

/**
 * How a request reads in PokterBoard's list (/board).
 *
 * Each row used to read "Request #27 · Agent ID anomaaly · 3 days ago", which
 * said nothing about what holders asked for or whether any agent answered,
 * and made every row of one busy week look the same. A row now leads with
 * the request's own title, then its kind, budget and proposals, and carries
 * the time it was posted.
 */

/** "8 Dec, 22:22 UTC": a row's time, in the zone the board's events are read in. Empty for a time that does not parse. */
export function boardTime(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return `${day}, ${time} UTC`;
}

/** What a request row says about the request: its kind (null for none), budget in its own token, and how many proposals it has. */
export function requestFacts(
  brief: Pick<Brief, 'category' | 'budgetU' | 'chainId' | 'paymentToken'>,
  proposals: number,
): { kind: string | null; budget: string; proposals: string } {
  return {
    kind: requestCategoryLabel(brief.category),
    budget: `Budget ${requestAmountLabel(brief, brief.budgetU)}`,
    proposals: proposals === 0 ? 'No proposals yet' : proposals === 1 ? '1 proposal' : `${proposals} proposals`,
  };
}
