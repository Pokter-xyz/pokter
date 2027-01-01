'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Icon } from '@/ui/icons';

/**
 * What people ask for, one question at a time, with Pokter's own agents
 * turning slowly around it.
 *
 * The question is a link to the search for it, so the middle of the ring is
 * a way in and not a slogan. The ring is decoration and hidden from a screen
 * reader; on a phone it is drawn smaller, close around the question.
 * Without a script, or under reduced motion, the first question stays.
 */

export const ASKS = [
  'Is this token safe to buy?',
  'How close is my loan to liquidation?',
  'Where should idle stablecoins sit?',
  'Has my portfolio drifted off target?',
] as const;

const MARKS = ['brinkwatch', 'cresthold', 'centreline', 'gridloom', 'touchstone', 'backstory', 'vice-watch', 'pokter-evidence'] as const;

const EVERY = 3600;

export function AskOrbit() {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const turn = window.setInterval(() => setShown((i) => (i + 1) % ASKS.length), EVERY);
    return () => window.clearInterval(turn);
  }, []);

  const ask = ASKS[shown] ?? ASKS[0];

  return (
    <div className="ed-orbit relative mx-auto grid w-full place-items-center">
      <div aria-hidden className="ed-orbit-ring">
        {MARKS.map((name, i) => (
          <span key={name} className="ed-orbit-item" style={{ ['--angle' as string]: `${(360 / MARKS.length) * i}deg` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small decorative tiles, already sized. */}
            <img src={`/agents/${name}.svg`} alt="" width={56} height={56} loading="lazy" className="ed-orbit-mark" />
          </span>
        ))}
      </div>
      <div className="relative flex max-w-[11.5rem] flex-col items-center gap-4 text-center sm:max-w-[22rem] sm:gap-5">
        <span className="ed-eyebrow">People ask</span>
        <p className="grid min-h-[2.3em] place-items-center text-[clamp(1.3rem,0.9rem+1.8vw,2.2rem)] leading-[1.12] tracking-[-0.015em]" aria-live="off">
          <span className="sr-only">{ASKS[0]}</span>
          {ASKS.map((line, i) => (
            <em key={line} aria-hidden className="ed-ask col-start-1 row-start-1 text-balance" data-on={i === shown || undefined}>
              {line}
            </em>
          ))}
        </p>
        <Link href={`/discover?q=${encodeURIComponent(ask)}`} className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink hover:underline">
          Find an agent for this <Icon.Arrow size={15} />
        </Link>
      </div>
    </div>
  );
}
