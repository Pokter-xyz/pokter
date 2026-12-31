import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@/lib/ui/cn';
import { Icon } from '@/ui/icons';

const CHOICE =
  'group flex min-h-[68px] w-full items-center gap-3.5 rounded-[14px] bg-[color-mix(in_oklab,var(--sunken)_60%,transparent)] px-3.5 py-3 text-left transition-colors duration-150 hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55';

/** One way in: its picture, its name and, at most, a line about it. `href` leaves for the wallet's own site. */
export function Choice({ icon, name, detail, tag, onClick, href, disabled }: { icon: ReactNode; name: string; detail?: string; tag?: { says: string; signal?: boolean }; onClick?: () => void; href?: string; disabled?: boolean }) {
  const inside = (
    <>
      <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-raised text-ink shadow-[0_0_0_1px_var(--rule)]">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-[580] leading-tight text-ink">
          {name}
          {tag && <span className={cn('rounded-full px-2 py-[3px] text-[11px] font-medium leading-none', tag.signal ? 'bg-signal-wash text-ink' : 'bg-raised text-ink-2')}>{tag.says}</span>}
        </span>
        {detail && <span className="text-[13px] leading-snug text-ink-3">{detail}</span>}
      </span>
      <span className="shrink-0 text-ink-3 transition-colors group-hover:text-ink">{href ? <Icon.ArrowUpRight size={16} /> : <Icon.ChevronRight size={16} />}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={CHOICE}>
      {inside}
    </a>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} className={CHOICE}>
      {inside}
    </button>
  );
}

/** What going on means, under the choices. The links open beside this window, which stays as it was. */
export function SmallPrint({ children }: { children: ReactNode }) {
  return (
    <div className="mt-auto flex flex-col gap-2 pt-6 text-[12.5px] leading-relaxed text-ink-3">
      <p>{children}</p>
      <p className="flex gap-4">
        {(['Terms', 'Privacy', 'Security'] as const).map((page) => (
          <Link key={page} href={`/${page.toLowerCase()}`} target="_blank" className="link">
            {page}
          </Link>
        ))}
      </p>
    </div>
  );
}

/** A wallet's own picture, as the wallet gives it, or Pokter's drawing of one. */
export function WalletPicture({ src, size = 40 }: { src?: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- a data address handed over by the wallet itself
  return src ? <img src={src} alt="" width={size} height={size} className="size-full object-cover" /> : <Icon.Wallet size={Math.round(size / 2)} />;
}

/** One thing is happening, or did not: a picture, what it is, what to do, and the buttons for it. */
export function Status({ picture, busy, title, titleId, children, actions }: { picture: ReactNode; busy?: boolean; title: string; titleId?: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="flex flex-1 animate-[fade_200ms_var(--ease-out)] flex-col items-center justify-center gap-6 py-6 text-center" role="status" aria-live="polite">
      <span className="relative grid size-20 place-items-center">
        {busy && <span aria-hidden className="absolute inset-0 rounded-full border-2 border-rule border-t-ink motion-safe:animate-spin" />}
        <span className="grid size-14 place-items-center overflow-hidden rounded-full bg-sunken text-ink">{picture}</span>
      </span>
      <div className="flex max-w-[21rem] flex-col gap-2">
        <p id={titleId} className="t-h3">{title}</p>
        <div className="flex flex-col gap-2 text-sm leading-relaxed text-ink-2">{children}</div>
      </div>
      <div className="flex w-full max-w-[21rem] flex-col gap-2">{actions}</div>
    </div>
  );
}
