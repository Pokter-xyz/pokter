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
 * that changes it. One month is always read out in words beside the
 * columns, so the share that survived is a figure and not a judgement of
 * two heights.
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

const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

function monthLabel(month: string): string {
  const index = Number(month.slice(5, 7));
  return MONTH_NAMES[index - 1] ?? month;
}

function fullMonth(month: string): string {
  const index = Number(month.slice(5, 7));
  return `${FULL_MONTHS[index - 1] ?? month} ${month.slice(0, 4)}`;
}

const count = (n: number) => n.toLocaleString('en-US');

/** The top of the scale: the first round figure at or above the tallest column. */
function roundCeiling(top: number): number {
  if (top <= 5) return Math.max(top, 1);
  const unit = 10 ** Math.floor(Math.log10(top));
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((s) => s * unit >= top) ?? 10;
  return step * unit;
}

/** The month read out in words: the share in large type, then the two counts it is made of. */
function Readout({ view, month }: { view: View; month: MeasuredMonth }) {
  const of = view.of(month);
  const got = view.got(month) ?? 0;
  return (
    <div aria-live="polite" className="flex shrink-0 flex-col gap-3 lg:w-[15rem]">
      <span className="t-readout text-[11px] uppercase tracking-[0.12em] text-ink-3">{fullMonth(month.month)}</span>
      <span className="ed-figure text-[clamp(3.6rem,2.6rem+4vw,5.6rem)] leading-[0.9] text-ink">
        {of ? (
          <>
            {Math.round((got / of) * 100)}
            <span className="text-[0.5em] text-ink-3">%</span>
          </>
        ) : (
          '—'
        )}
      </span>
      {of === null ? (
        <p className="text-[14px] text-ink-3">Pokter did not call anyone this month.</p>
      ) : (
        <p className="flex flex-col gap-1 text-[14px] text-ink-2">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-full bg-signal" />
            <strong className="t-readout font-medium text-ink">{count(got)}</strong> {view.gotWord}
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-full bg-ink/[0.16]" />
            <strong className="t-readout font-medium text-ink">{count(of)}</strong> {view.ofWord}
          </span>
        </p>
      )}
    </div>
  );
}

function Column({ view, month, ceiling, picked, onPick }: { view: View; month: MeasuredMonth; ceiling: number; picked: boolean; onPick: () => void }) {
  const of = view.of(month);
  const got = view.got(month) ?? 0;
  const unread = of === null;
  return (
    <li className="flex min-w-0 flex-1">
      <button
        type="button"
        aria-pressed={picked}
        aria-label={unread ? `${fullMonth(month.month)}: not swept` : `${fullMonth(month.month)}: ${of} ${view.ofWord}, ${got} ${view.gotWord}`}
        onClick={onPick}
        onMouseEnter={onPick}
        onFocus={onPick}
        className="group flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-2.5 rounded-[10px] pt-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"
      >
        <span aria-hidden className="relative flex h-[150px] w-full max-w-[64px] items-end sm:h-[190px]">
          {unread ? (
            /* Nothing was read, so nothing is drawn: a dotted slot, not a column of height zero. */
            <span className="h-full w-full rounded-[10px] border border-dashed border-rule-strong/70" />
          ) : (
            <>
              {/* A month with none drew a sliver and read as a few; zero is drawn as nothing. */}
              <span
                className={cn('absolute inset-x-0 bottom-0 rounded-t-[10px] rounded-b-[3px] transition-[height,background-color] duration-500 ease-out', picked ? 'bg-ink/[0.16]' : 'bg-ink/[0.08]')}
                style={{ height: `${of === 0 ? 0 : Math.max((of / ceiling) * 100, 2)}%` }}
              />
              <span
                className={cn('absolute inset-x-0 bottom-0 rounded-t-[10px] rounded-b-[3px] bg-signal transition-[height,opacity] duration-500 ease-out', picked ? 'opacity-100' : 'opacity-55 group-hover:opacity-100')}
                style={{ height: `${Math.max((got / ceiling) * 100, got ? 2 : 0)}%` }}
              />
            </>
          )}
        </span>
        <span className={cn('t-readout truncate rounded-full px-2 py-1 text-[11px] leading-none transition-colors duration-200', picked ? 'bg-ink text-paper' : 'text-ink-3 group-hover:text-ink')}>
          {monthLabel(month.month)}
        </span>
      </button>
    </li>
  );
}

export function MeasuredOverTime({ months }: { months: MeasuredMonth[] }) {
  const [at, setAt] = useState(0);
  const [chosen, setPicked] = useState<number | null>(null);
  const view = VIEWS[at] ?? VIEWS[0]!;

  /* Until a month is chosen the busiest one is read out: a month that has only just begun says little. */
  const busiest = months.reduce((best, each, i) => ((view.of(each) ?? 0) > (view.of(months[best]!) ?? 0) ? i : best), 0);
  const picked = chosen ?? busiest;
  const month = months[picked] ?? months[busiest]!;

  /* A scale the whole row shares, so one month's column means the same as the next one's. */
  const ceiling = roundCeiling(Math.max(1, ...months.map((each) => view.of(each) ?? 0)));
  const mainnet = months.reduce((sum, each) => sum + each.mainnet, 0);

  return (
    <div className="mx-auto w-full max-w-[66rem]">
      <div className="rounded-[22px] border border-rule bg-raised px-5 py-5 shadow-[0_1px_0_rgb(0_0_0/0.04),0_24px_48px_-28px_rgb(0_0_0/0.28)] sm:px-8 sm:py-7">
        <div className="flex items-center gap-3">
          <div role="tablist" aria-label="What to read" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {VIEWS.map((option, i) => (
              <button
                key={option.key}
                type="button"
                role="tab"
                aria-selected={i === at}
                onClick={() => setAt(i)}
                className={cn(
                  'shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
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

        <div className="mt-8 flex flex-col gap-8 lg:flex-row lg:items-end lg:gap-12">
          <Readout view={view} month={month} />

          <div className="relative min-w-0 flex-1">
            {/* The scale: the ceiling and its half, so a column can be read without the readout. */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1 h-[150px] sm:h-[190px]">
              {[1, 0.5].map((share) => (
                <span key={share} className="absolute inset-x-0 flex items-center gap-2" style={{ bottom: `${share * 100}%` }}>
                  <span className="t-readout text-[10px] leading-none text-ink-3">{count(Math.round(ceiling * share))}</span>
                  <span className="h-px flex-1 border-t border-dashed border-rule" />
                </span>
              ))}
              <span className="absolute inset-x-0 bottom-0 h-px bg-rule-strong" />
            </div>
            <ul aria-label={`${view.label} ${view.ofWord} and ${view.gotWord}, by month`} className="relative flex items-end gap-1 pl-9 sm:gap-3">
              {months.map((each, i) => (
                <Column key={each.month} view={view} month={each} ceiling={ceiling} picked={i === picked} onPick={() => setPicked(i)} />
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-7 max-w-[62ch] text-pretty text-[12.5px] leading-relaxed text-ink-3">
          {view.note}
          {view.key === 'hires' && mainnet > 0 ? ` ${count(mainnet)} ${mainnet === 1 ? 'was' : 'were'} funded on mainnet.` : ''}
        </p>
      </div>
    </div>
  );
}
