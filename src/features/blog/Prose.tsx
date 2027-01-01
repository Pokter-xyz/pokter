import type { ReactNode } from 'react';
import Link from 'next/link';

import { LinkButton } from '@/ui/Button';

/* What a post's words are made of. Apart from `Post`, which needs the covers, so a test can render a post and count them. */

export function Heading({ children }: { children: ReactNode }) {
  return <h2 className="t-h2 mt-7 text-ink">{children}</h2>;
}

export function Steps({ steps }: { steps: Array<{ title: string; body: ReactNode }> }) {
  return (
    <ol className="flex flex-col gap-5">
      {steps.map((step, index) => (
        <li key={step.title} className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
          <span aria-hidden className="t-readout text-ink-3">{index + 1}</span>
          <div>
            <strong>{step.title}</strong>
            <div>{step.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Points({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-3 pl-5 marker:text-ink-3">{children}</ul>;
}

/** Where a reader goes next: one thing to do, and at most one other. */
export function Next({ href, label, other }: { href: string; label: string; other?: { href: string; label: string } }) {
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <LinkButton href={href}>{label}</LinkButton>
      {other && <LinkButton href={other.href} intent="secondary">{other.label}</LinkButton>}
    </div>
  );
}

/** A link out of a post: to another page here, or to another site in its own tab. */
export function A({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith('/')
    ? <Link href={href} className="link text-ink">{children}</Link>
    : <a href={href} target="_blank" rel="noreferrer noopener" className="link text-ink">{children}</a>;
}
