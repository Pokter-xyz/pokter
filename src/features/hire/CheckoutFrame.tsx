import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@/lib/ui/cn';
import { Mark } from '@/shell/Logo';
import { ThemeToggle } from '@/shell/ThemeControl';
import { Icon } from '@/ui/icons';

/**
 * The checkout's two columns: what is being asked for on the left, the
 * receipt on the right.
 *
 * Sized by the room it has, not by the screen. In the sheet over the
 * catalogue there is never room for both, whatever the screen, so the
 * receipt comes after it and the button stays at the bottom edge, as on a phone.
 *
 * `embedded` leaves out the bar at the top, which the sheet already draws.
 */
export function CheckoutFrame({ agent, embedded = false, children, receipt, below, action }: {
  agent: { chainId: number; tokenId: string };
  embedded?: boolean;
  children: ReactNode;
  receipt: ReactNode;
  /** Read beside the receipt: under it, at its width. */
  below?: ReactNode;
  /** The button and its line, for the bottom edge where the receipt's own is out of reach. Null when there is nothing to press. */
  action: ReactNode;
}) {
  return (
    <div className={cn('@container', !embedded && 'min-h-dvh')}>
      {!embedded && (
        <>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">
            Skip to content
          </a>
          <header className="mx-auto flex h-14 max-w-[1208px] items-center justify-between gap-4 px-4 sm:px-6">
            <span className="flex items-center gap-2.5">
              <Mark size={20} />
              <span className="text-[15px] font-semibold">Hire</span>
            </span>
            <span className="flex items-center gap-3">
              <ThemeToggle />
              <Link href={`/agents/${agent.chainId}/${agent.tokenId}`} className="inline-flex items-center gap-1.5 text-[13.5px] text-ink-3 hover:text-ink">
                <Icon.Close size={15} /> Exit
              </Link>
            </span>
          </header>
        </>
      )}
      <div className={cn('grid items-start gap-9 @[56rem]:grid-cols-[minmax(0,1fr)_340px] @[56rem]:gap-14', !embedded && 'mx-auto max-w-[1208px] px-4 pb-10 pt-3 sm:px-6 @[56rem]:pb-6')}>
        <main id={embedded ? undefined : 'main'} className="relative flex min-w-0 max-w-[680px] flex-col gap-9 @[56rem]:gap-7">
          {children}
        </main>
        <div className={cn('flex min-w-0 flex-col gap-7 @[56rem]:sticky @[56rem]:top-4 @[56rem]:gap-5', embedded && 'pb-6')}>
          {receipt}
          {/* In line with the receipt's own words, not with its edge. */}
          {below && <div className="@[56rem]:px-[22px]">{below}</div>}
        </div>
      </div>
      {action && (
        /* `-bottom-5` in the sheet: its scrolling area has 20px of padding, and a sticky element pins inside that. */
        <div className={cn('sticky z-10 flex flex-col gap-2 bg-raised px-4 py-3 shadow-[0_-10px_30px_rgb(22_23_26/0.1)] @[56rem]:hidden', embedded ? '-bottom-5 -mx-5 -mb-5 px-5' : 'bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6')}>
          {action}
        </div>
      )}
    </div>
  );
}

/** One part of the checkout, under its own heading. `id` is where the button's line points when this part is in the way. */
export function Part({ id, title, children, className }: { id?: string; title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('flex scroll-mt-6 flex-col gap-3', className)}>
      {title && <h2 className="text-[17px] font-semibold leading-snug tracking-[-0.01em]">{title}</h2>}
      {children}
    </section>
  );
}
