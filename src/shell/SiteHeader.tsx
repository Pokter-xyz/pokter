'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { IS_TESTNET, MAINNET_ESCROW } from '@/lib/network/presentation';
import { cn } from '@/lib/ui/cn';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { HeaderMenus } from './HeaderMenus';
import { HeaderSearch } from './HeaderSearch';
import { Wordmark } from './Logo';
import { drawerGroups, isActive, NAV_DIRECT } from './nav';
import { ThemeSegmented, ThemeToggle } from './ThemeControl';
import { LazyHeaderWallet } from './wallet/LazyHeaderWallet';

/** The surface every pill in the row shares: raised and hairlined, opaque enough to read over content without a blur. */
const PILL = 'rounded-full border border-rule bg-[color-mix(in_oklab,var(--raised)_94%,transparent)] transition-shadow duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]';
/** Once the row is one pill, the pills inside it give up their own edge. */
const GATHERED_IN = 'border-transparent bg-transparent';
/** Added once the page scrolls: the row lifts off the content passing under it. */
const LIFT = 'shadow-[0_1px_2px_rgb(0_0_0/0.04),0_10px_28px_-14px_rgb(0_0_0/0.22)]';
/** How far the row draws in once the page scrolls, from the frame's 1240px: no further than the search field, the bell and a connected wallet still fit. */
const GATHERED = 1140;

/**
 * The site header, on every page including Hiring and Building. Four menus
 * and one link (Discover, Requests, Hire, Build, Proof; see `nav.ts`),
 * search, the account control, and nothing else; How it works is in the
 * footer.
 *
 * It floats: no bar and no rule, only its pieces over the page. At the top
 * the mark stands on its own, the navigation sits in one pill, theme and
 * search in a smaller one, and the account control keeps its square corners.
 * On a wide screen search is a field in that smaller pill's place.
 *
 * Scrolling gathers it: the row draws in towards the middle and becomes one
 * raised pill holding everything, mark included, so nothing in it is read
 * against the content passing underneath. It opens out again at the top.
 */
export function SiteHeader() {
  const pathname = usePathname() ?? '/';
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">
        Skip to content
      </a>
      <header
        className={cn(
          'sticky top-0 z-40 flex items-center transition-[height] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
          /* The header keeps the height pages place their own sticky rows under; once scrolled, the pill sits inside it with the page showing around it. */
          scrolled ? 'h-14' : 'h-16',
        )}
      >
        {/* A narrower gap on phones: with a wallet connected, 24px here was part of a 13px overflow at 375px. */}
        {/* The frame's width is set in unlayered CSS, so the gathered width goes inline, where it wins, rather than as a utility. */}
        <div
          className={cn(
            'frame flex items-center gap-3 w-full rounded-full border transition-[height,max-width,background-color,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:gap-6',
            scrolled ? cn('h-12 border-rule bg-raised', LIFT) : 'h-16 border-transparent',
          )}
          style={scrolled ? { maxWidth: `min(${GATHERED}px, calc(100% - 16px))`, paddingInline: '18px 5px' } : undefined}
        >
          <Wordmark className="shrink-0" />
          {/*
            Shown only while every hire really is test money.

            This badge said "Testnet", with a tooltip claiming escrow
            runs on testnet with test tokens, in the most prominent text
            on the site — and it kept saying it after mainnet escrow was
            enabled and a hire settled in real $U. A global claim cannot
            be true when hires settle on whichever chain the agent's
            signed price names, so it is made only when it holds, and
            each price now carries its own currency beside it.
          */}
          {IS_TESTNET && !MAINNET_ESCROW && (
            <span className="hidden rounded-full border border-rule-strong px-2 py-0.5 text-[11px] font-medium text-ink-3 sm:inline" title="Escrow runs on BNB Smart Chain testnet with test tokens">
              Testnet
            </span>
          )}

          {/* The navigation pill hugs its labels and sits centred between the mark and the controls. */}
          {/* While search is open its field takes the menus' place, so they step aside whole instead of being cut off mid-word. */}
          <HeaderMenus className={cn(PILL, scrolled && GATHERED_IN, 'mx-auto h-10 px-1.5 transition-opacity duration-200 [header:has(.anim-search)_&]:pointer-events-none [header:has(.anim-search)_&]:opacity-0')} />

          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            {/* One pill while search is an icon. From `xl` search is a field with an edge of its own, so the pill gives way to it and theme stands beside it. */}
            <div
              className={cn(
                PILL,
                scrolled && GATHERED_IN,
                'flex h-10 items-center gap-0.5 px-1 xl:gap-1 xl:border-transparent xl:bg-transparent xl:px-0 xl:shadow-none [&_button]:rounded-full',
              )}
            >
              <HeaderSearch />
              <span aria-hidden className="hidden size-1 rounded-full bg-rule-strong lg:block xl:hidden" />
              <ThemeToggle className="hidden lg:grid" />
              <button
                type="button"
                onClick={() => setMenu(true)}
                className="grid size-9 place-items-center text-ink lg:hidden"
                aria-label="Open menu"
                aria-expanded={menu}
              >
                <Icon.Menu size={19} />
              </button>
            </div>
            {/* Inside the pill it takes the pill's own curve, so it sits within the edge and not against it. */}
            <span className={cn('flex', scrolled && '[&>*>button]:rounded-full [&>button]:rounded-full')}>
              <LazyHeaderWallet />
            </span>
          </div>
        </div>
      </header>

      <Sheet open={menu} onClose={() => setMenu(false)} variant="drawer" title="Menu">
        <div onClick={(e) => (e.target as HTMLElement).closest('a') && setMenu(false)}>
        <nav aria-label="Mobile" className="flex flex-col">
          <Link href="/" className={cn('flex items-center justify-between border-b border-rule py-4 text-lg font-medium', pathname === '/' ? 'text-ink' : 'text-ink-2')}>
            Home
            <Icon.ChevronRight className="text-ink-3" />
          </Link>
          {/* Proof right under Home: one tap away here too, as it is one click on desktop. */}
          {NAV_DIRECT.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn('flex items-center justify-between border-b border-rule py-4 text-lg font-medium', isActive(pathname, item.href) ? 'text-ink' : 'text-ink-2')}
            >
              {item.label}
              <Icon.ChevronRight className="text-ink-3" />
            </Link>
          ))}
          {drawerGroups().map((group) => (
            <div key={group.label} className="mt-5">
              <span className="t-label">{group.label}</span>
              {group.links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn('flex items-center justify-between border-b border-rule py-3 text-lg', isActive(pathname, link.href) ? 'text-ink' : 'text-ink-2')}
                >
                  {link.label}
                  <Icon.ChevronRight className="text-ink-3" />
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-6 flex flex-col gap-2">
          <span className="t-label">Your space</span>
          {[
            { href: '/workspace', label: 'My workspace', icon: <Icon.Briefcase size={16} /> },
            { href: '/account', label: 'Settings', icon: <Icon.Gear size={16} /> },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="flex items-center gap-3 py-2 text-[15px] text-ink-2">
              <span className="text-ink-3">{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </div>
        <div className="mt-8 flex flex-col gap-2">
          <span className="t-label">Appearance</span>
          <ThemeSegmented />
        </div>
        </div>
      </Sheet>
    </>
  );
}
