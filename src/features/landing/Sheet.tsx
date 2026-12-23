import type { ReactNode } from 'react';

import { cn } from '@/lib/ui/cn';

/*
 * The landing page's sheet: the pieces every section is cut from.
 *
 * The page is set like a ruled sheet rather than a stack of cards. A few
 * faint columns run its whole length (`SheetColumns`), the outer pair on the
 * frame's own edges, and sections are cut across them by full-width rules
 * with a registration cross at each edge (`SheetRule`).
 */

/** Widely spaced vertical hairlines behind whatever holds them. */
export function SheetColumns({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <div className="sheet-columns" />
    </div>
  );
}

/** A full-width rule with a cross where it meets each edge of the frame. */
export function SheetRule({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('relative overflow-x-clip border-t border-rule', className)}>
      <div className="frame relative hidden lg:block">
        <span className="sheet-cross" style={{ left: 0 }} />
        <span className="sheet-cross" style={{ left: '100%' }} />
      </div>
    </div>
  );
}

/*
 * A rule marked off in segments: ink, signal, paper showing through. Each
 * segment draws itself in from the left as it scrolls into view, where the
 * browser can tie an animation to scroll; elsewhere it is simply drawn.
 */
const SEGMENTS: Array<[number, string]> = [
  [14, 'bg-ink'],
  [9, 'bg-signal'],
  [21, 'bg-rule-strong'],
  [6, 'bg-signal'],
  [18, 'bg-ink'],
  [12, 'bg-rule-strong'],
  [8, 'bg-signal'],
  [12, 'bg-ink'],
];

export function SignalRule({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('signal-rule flex h-[2px] w-full gap-px', className)}>
      {SEGMENTS.map(([grow, tone], i) => (
        <span key={i} className={tone} style={{ flexGrow: grow, flexBasis: 0 }} />
      ))}
    </div>
  );
}

/** A section's label, heading and lede, set the same way everywhere on the page. */
export function SectionHead({
  label,
  id,
  title,
  aside,
  children,
  align = 'start',
  className,
}: {
  label: string;
  id: string;
  title: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  align?: 'start' | 'center';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-4',
        align === 'center' ? 'items-center text-center' : 'sm:flex-row sm:items-end sm:justify-between sm:gap-10',
        className,
      )}
    >
      <div className={cn('flex max-w-[40rem] flex-col gap-3.5', align === 'center' && 'items-center')}>
        <span className="t-label inline-flex items-center gap-2">
          <span aria-hidden className="size-[7px] bg-signal" />
          {label}
        </span>
        <h2 id={id} className="t-h1">
          {title}
        </h2>
        {children}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}
