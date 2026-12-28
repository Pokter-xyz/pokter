import type { DeliveredHire } from '@/lib/quest/store';

/**
 * How many wallets hire an agent, and how many come back, month by month,
 * on BNB Chain's shared escrow, whichever marketplace the hire came from.
 *
 * A hire is a paid job the agent delivered, dated by its delivery: the
 * escrow records when work was submitted and not when it was funded. Later
 * refunds do not take a month's hire away, so a month that has ended does
 * not change.
 */

/**
 * One promotion's seller, left out by name: over 32,000 wallets sent it
 * 0.01 $U each for the same task in May and June 2026, and nothing since.
 * Counted, June alone would be 100 times every other month together.
 */
export const PROMOTION_SELLER = '0xc0d7D888d8Ff8925dc95Fbb16C89217718BF7c8d';

export interface BuyerMonth {
  /** UTC month, `2026-11`. */
  month: string;
  /** Wallets that had already hired in an earlier month. */
  returning: number;
  /** Wallets whose first hire was this month. */
  first: number;
  /** Paid jobs delivered to both. */
  jobs: number;
  /** Of the returning wallets, those also paid as an agent on the same escrow. */
  returningSellers: number;
}

export interface RepeatBuyers {
  /** Every month from the first hire to now, oldest first; a month with no hire is a row of zeros. */
  months: BuyerMonth[];
  /** Wallets that have ever hired. */
  wallets: number;
  /** Of those, wallets that hired in more than one month. */
  cameBack: number;
  /** Jobs left out because Pokter's team paid, or because a wallet paid itself. */
  leftOut: { team: number; self: number };
}

const monthOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 7);

function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
}

export function repeatBuyers(delivered: readonly DeliveredHire[], { team, now }: { team: ReadonlySet<string>; now: number }): RepeatBuyers {
  const sellers = new Set(delivered.map((hire) => hire.provider));
  const leftOut = { team: 0, self: 0 };
  const jobsIn = new Map<string, number>();
  const monthsOf = new Map<string, Set<string>>();
  for (const { client, provider, submittedAt } of delivered) {
    if (team.has(client)) leftOut.team += 1;
    else if (client === provider) leftOut.self += 1;
    else {
      const month = monthOf(submittedAt);
      jobsIn.set(month, (jobsIn.get(month) ?? 0) + 1);
      monthsOf.set(client, (monthsOf.get(client) ?? new Set()).add(month));
    }
  }

  const rows = new Map<string, BuyerMonth>();
  const firstMonth = [...jobsIn.keys()].sort()[0];
  const thisMonth = monthOf(now / 1000);
  for (let month = firstMonth; month && month <= thisMonth; month = nextMonth(month)) {
    rows.set(month, { month, returning: 0, first: 0, jobs: jobsIn.get(month) ?? 0, returningSellers: 0 });
  }
  let cameBack = 0;
  for (const [wallet, active] of monthsOf) {
    const [first, ...later] = [...active].sort();
    if (later.length > 0) cameBack += 1;
    const start = rows.get(first);
    if (start) start.first += 1;
    for (const month of later) {
      const row = rows.get(month);
      if (!row) continue;
      row.returning += 1;
      if (sellers.has(wallet)) row.returningSellers += 1;
    }
  }
  return { months: [...rows.values()], wallets: monthsOf.size, cameBack, leftOut };
}
