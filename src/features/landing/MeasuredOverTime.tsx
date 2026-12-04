'use client';

import Link from 'next/link';
import { useState } from 'react';

import type { MeasuredMonth } from '@/lib/census/history-query';
import { cn } from '@/lib/ui/cn';
import { Icon } from '@/ui/icons';

/**
 * The record over time, as a frame you change the reading of.
 *
 * A snapshot says how far the registry gets today. It cannot say whether
 * the gap is closing, and the gap closing is the only thing that would make
 * this marketplace worth more next year than it is now. Three readings, all
 * of them Pokter's own measurement, none of them anybody else's numbers.
 *
 * The views are along the head of the frame rather than under it, as the
 * walkthrough's chapters are: the reading you are on is also the control
 * that changes it.
 *
 * Every column is drawn from a stored row. A month Pokter did not sweep is
 * drawn as the gap it is, never as a zero, because nobody was called that
 * month and so nobody failed to answer.
 */

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

type View = {
  key: string;
  label: string;
  /** The wider count, drawn behind. */
  of: (month: MeasuredMonth) => number | null;
  /** What survived it, drawn in the signal colour in front. */
  got: (month: MeasuredMonth) => number | null;
  ofWord: string;
  gotWord: string;
  note: string;
};

const VIEWS: View[] = [
  {
    key: 'coverage',
    label: 'Agents',
    of: (m) => m.called,
    got: (m) => m.answered,
    ofWord: 'called',
    gotWord: 'answered',
    note: 'Agents Pokter called that month, and how many answered at least once. An agent called twice counts once.',
  },
  {
    key: 'calls',
    label: 'Calls',
    of: (m) => m.calls,
    got: (m) => m.callsAnswered,
    ofWord: 'made',
    gotWord: 'came back',
    note: 'Every call Pokter sent that month, and how many came back. Calls Pokter later marked as its own error are left out.',
  },
  {
    key: 'hires',
    label: 'Hires',
    of: (m) => m.funded,
    got: (m) => m.delivered,
    ofWord: 'funded',
    gotWord: 'delivered',
    note: 'Escrows funded that month, and how many the agent delivered and the escrow settled. Both networks; most of it is test money.',
  },
];

function monthLabel(month: string): string {
  const index = Number(month.slice(5, 7));
  return MONTH_NAMES[index - 1] ?? month;
}

function fullMonth(month: string): string {
  const index = Number(month.slice(5, 7));
  const name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][index - 1];
  return `${name ?? month} ${month.slice(0, 4)}`;
}

export function MeasuredOverTime({ months }: { months: MeasuredMonth[] }) {
  const [at, setAt] = useState(0);
  const view = VIEWS[at] ?? VIEWS[0]!;

  /* A scale the whole row shares, so one month's column means the same as the next one's. */
  const ceiling = Math.max(1, ...months.map((month) => view.of(month) ?? 0));
  const mainnet = months.reduce((sum, month) => sum + month.mainnet, 0);

  return (
    <div className="mx-auto w-full max-w-[66rem]">
      <div className="overflow-hidden rounded-[14px] border border-rule-strong bg-raised shadow-[0_1px_0_rgb(0_0_0/0.04),0_24px_48px_-28px_rgb(0_0_0/0.28)]">
        <div className="flex items-center gap-2.5 border-b border-rule bg-paper px-3.5 py-2">
          <span aria-hidden className="hidden shrink-0 gap-1.5 sm:flex">
            <span className="size-[9px] rounded-full bg-rule-strong" />
            <span className="size-[9px] rounded-full bg-rule-strong" />
            <span className="size-[9px] rounded-full bg-rule-strong" />
          </span>
          <div role="tablist" aria-label="What to read" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((option, i) => (
              <button
                key={option.key}
                type="button"
                role="tab"
                aria-selected={i === at}
                onClick={() => setAt(i)}
                className={cn(
                  'shrink-0 rounded-full px-3 py-[5px] text-[12.5px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  i === at ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Link
            href="/methodology"
            className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span className="hidden sm:inline">How this is counted</span>
            <span className="sm:hidden">Method</span>
            <Icon.Arrow size={13} aria-hidden />
          </Link>
        </div>

        <div className="px-4 pb-4 pt-6 sm:px-6 sm:pb-6">
          <ul aria-label={`${view.label} ${view.ofWord} and ${view.gotWord}, by month`} className="flex items-end gap-[3px] sm:gap-2">
            {months.map((month) => {
              const of = view.of(month);
              const got = view.got(month);
              const unread = of === null;
              return (
                <li
                  key={month.month}
                  className="flex min-w-0 flex-1 flex-col items-center gap-2"
                  aria-label={
                    unread
                      ? `${fullMonth(month.month)}: not swept`
                      : `${fullMonth(month.month)}: ${of} ${view.ofWord}, ${got ?? 0} ${view.gotWord}`
                  }
                >
                  <span className="t-readout text-[11px] leading-none text-ink-2">{unread ? '—' : (got ?? 0).toLocaleString('en-US')}</span>
                  <span aria-hidden className="relative flex h-[120px] w-full items-end sm:h-[150px]">
                    {unread ? (
                      /* Nothing was read, so nothing is drawn: a dotted slot, not a column of height zero. */
                      <span className="w-full rounded-[3px] border border-dashed border-rule-strong/70" style={{ height: '100%' }} />
                    ) : (
                      <>
                        {/* A month with none drew a sliver and read as a few; zero is drawn as nothing. */}
                        <span className="absolute inset-x-0 bottom-0 rounded-[3px] bg-ink/[0.09]" style={{ height: `${of === 0 ? 0 : Math.max((of / ceiling) * 100, 1.5)}%` }} />
                        <span className="absolute inset-x-0 bottom-0 rounded-[3px] bg-signal" style={{ height: `${Math.max(((got ?? 0) / ceiling) * 100, got ? 1.5 : 0)}%` }} />
                      </>
                    )}
                  </span>
                  <span className="t-readout truncate text-[10.5px] leading-none text-ink-3">{monthLabel(month.month)}</span>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule pt-4 text-[12.5px] text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-[2px] bg-signal" />
              {view.gotWord}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-[2px] bg-ink/[0.14]" />
              {view.ofWord}
            </span>
            <span className="min-w-0 flex-1 text-pretty">
              {view.note}
              {view.key === 'hires' && mainnet > 0 ? ` ${mainnet.toLocaleString('en-US')} ${mainnet === 1 ? 'was' : 'were'} funded on mainnet.` : ''}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
