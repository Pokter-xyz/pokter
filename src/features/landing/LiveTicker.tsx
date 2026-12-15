'use client';

import Link from 'next/link';

import { CountUp } from '@/features/landing/CountUp';
import type { TickerItem } from '@/lib/landing/sheet';
import { cn } from '@/lib/ui/cn';

/**
 * What happened recently, as one row.
 *
 * Calls that went out and whether they came back, escrows funded, delivered,
 * settled or returned — misses included, because they are most of the
 * record. Two figures sit in the row as cells of their own.
 *
 * The row holds still. It is the first thing on the page that could move,
 * and a page that starts moving reads as a pitch, which is the one thing
 * this record is not. It scrolls sideways for whoever wants the rest.
 */

const DOT = {
  proven: 'bg-ok',
  ok: 'bg-ok',
  watch: 'bg-watch',
  info: 'bg-info',
  bad: 'bg-bad',
  none: 'bg-rule-strong',
} as const;

function when(at: string) {
  const mins = Math.round((Date.now() - Date.parse(at)) / 60000);
  if (!Number.isFinite(mins)) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function Item({ item }: { item: TickerItem }) {
  const body = (
    <>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[item.tone])} />
      <span className="truncate text-[12.5px] text-ink-2 group-hover:text-ink">{item.text}</span>
      <span className="t-readout shrink-0 text-[11px] text-ink-3" suppressHydrationWarning>
        {when(item.at)}
      </span>
    </>
  );
  const cell = 'group flex min-w-0 max-w-[24rem] items-center gap-2.5 border-r border-rule px-5 py-4';
  return (
    <li className="flex shrink-0">
      {item.href ? (
        <Link href={item.href} className={cn(cell, 'transition-colors hover:bg-raised')}>
          {body}
        </Link>
      ) : (
        <span className={cell}>{body}</span>
      )}
    </li>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <li className="flex shrink-0">
      <span className="flex flex-col justify-center gap-0.5 border-r border-rule bg-paper px-6 py-3">
        <CountUp value={value} className="t-readout text-[19px] font-medium tracking-[-0.03em] text-ink" />
        <span className="text-[11px] text-ink-3">{label}</span>
      </span>
    </li>
  );
}

export function LiveTicker({ items, registered, delivered }: { items: TickerItem[]; registered: number | null; delivered: number }) {
  if (items.length === 0) return null;

  const row: Array<{ kind: 'item'; item: TickerItem } | { kind: 'stat'; value: number; label: string }> = [];
  items.forEach((item, i) => {
    row.push({ kind: 'item', item });
    if (i === 3 && registered !== null) row.push({ kind: 'stat', value: registered, label: 'registered on BNB Chain' });
    if (i === 12) row.push({ kind: 'stat', value: delivered, label: 'paid jobs answered for outside buyers' });
  });

  return (
    <section className="relative z-[1] border-y border-rule bg-raised/60" aria-label="Recent activity">
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-paper to-transparent sm:w-24" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-paper to-transparent sm:w-24" />
      <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ul aria-label="Recent calls and escrow activity" className="flex w-max">
          {row.map((entry, i) =>
            entry.kind === 'item' ? <Item key={entry.item.key} item={entry.item} /> : <Stat key={`stat-${i}`} value={entry.value} label={entry.label} />,
          )}
        </ul>
      </div>
    </section>
  );
}
