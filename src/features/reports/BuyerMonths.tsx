import type { BuyerMonth } from '@/lib/reports/repeat-buyers';
import { cn } from '@/lib/ui/cn';
import { formatCount } from '@/lib/ui/format';

import { monthName } from './words';

type Month = Omit<BuyerMonth, 'returningSellers'>;

const COLUMN = 'py-3 pl-3 text-right font-normal sm:pl-6';

function Bar({ month, most, className }: { month: Month; most: number; className: string }) {
  return (
    <span aria-hidden className={cn('flex gap-0.5', className)}>
      {month.returning > 0 && <span className="bg-signal last:rounded-r-[4px]" style={{ width: `${(month.returning / most) * 100}%` }} />}
      {month.first > 0 && <span className="rounded-r-[4px] bg-ink-3/60" style={{ width: `${(month.first / most) * 100}%` }} />}
    </span>
  );
}

/**
 * Wallets that hired each month, newest first, those that came back in the
 * signal colour. Every figure is printed in its row, so the bar repeats the
 * numbers and is hidden from screen readers.
 */
export function BuyerMonths({ months, currentMonth }: { months: readonly Month[]; currentMonth?: string }) {
  const most = Math.max(1, ...months.map((m) => m.returning + m.first));
  return (
    <table className="w-full border-collapse text-[14px]">
      <caption className="sr-only">Wallets that hired an agent each month: how many came back, how many were new, and the paid jobs delivered</caption>
      <thead>
        <tr className="border-b border-rule text-[12.5px] text-ink-3">
          <th scope="col" className="py-2 text-left font-normal">Month</th>
          <th aria-hidden className="w-[45%] max-sm:hidden" />
          <th scope="col" className={COLUMN}>
            <span className="mr-1.5 inline-block size-2 bg-signal" aria-hidden />
            Came back
          </th>
          <th scope="col" className={COLUMN}>
            <span className="mr-1.5 inline-block size-2 bg-ink-3/60" aria-hidden />
            New
          </th>
          <th scope="col" className={COLUMN}>Jobs</th>
        </tr>
      </thead>
      <tbody>
        {[...months].reverse().map((m) => (
          <tr key={m.month} className="border-b border-rule">
            <th scope="row" className="whitespace-nowrap py-3 pr-4 text-left font-medium text-ink max-sm:w-[42%]">
              {monthName(m.month, 'short')}
              {m.month === currentMonth && <span className="block text-[12px] font-normal text-ink-3">so far</span>}
              <Bar month={m} most={most} className="mt-2 h-1.5 sm:hidden" />
            </th>
            <td aria-hidden className="max-sm:hidden"><Bar month={m} most={most} className="h-3" /></td>
            <td className={`${COLUMN} t-readout text-ink`}>{formatCount(m.returning)}</td>
            <td className={`${COLUMN} t-readout text-ink-2`}>{formatCount(m.first)}</td>
            <td className={`${COLUMN} t-readout text-ink-2`}>{formatCount(m.jobs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
