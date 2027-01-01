import type { BuyerMonth } from '@/lib/reports/repeat-buyers';

/** The repeat buyers report as it stood when 2026 ended, for the post that discusses it. */
export const BUYERS_2026 = {
  wallets: 79,
  cameBack: 16,
  /** Of December's returning wallets, those also paid as an agent. */
  decemberSellers: 3,
  months: [
    { month: '2026-05', returning: 0, first: 3, jobs: 12 },
    { month: '2026-06', returning: 0, first: 3, jobs: 6 },
    { month: '2026-07', returning: 0, first: 13, jobs: 73 },
    { month: '2026-08', returning: 0, first: 10, jobs: 35 },
    { month: '2026-09', returning: 7, first: 20, jobs: 84 },
    { month: '2026-10', returning: 5, first: 25, jobs: 167 },
    { month: '2026-11', returning: 7, first: 4, jobs: 109 },
    { month: '2026-12', returning: 5, first: 1, jobs: 18 },
  ],
} as const satisfies { wallets: number; cameBack: number; decemberSellers: number; months: readonly Omit<BuyerMonth, 'returningSellers'>[] };
