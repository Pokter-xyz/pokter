'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CountUp } from '@/features/landing/CountUp';
import type { WrappedAgent } from '@/lib/wrapped/data';
import { cn } from '@/lib/ui/cn';

/**
 * The year as a stack of cards, in the format people already know: a
 * segmented bar, one card at a time, hold to pause, tap to move.
 *
 * Each card carries the provenance of its own figure where another product
 * would put a logo. It is the one thing on the page nobody else can print,
 * and it is why a number here can be checked rather than taken.
 */

const DWELL = 5400;

type Card = { key: string; provenance: string; render: () => React.ReactNode };

export function Stack({ agent, shareUrl }: { agent: WrappedAgent; shareUrl: string }) {
  const still = useReducedMotion() ?? false;
  const cards = buildCards(agent);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /*
   * A step, not a destination. Computing the next index from the one this
   * render closed over meant several presses in quick succession all asked
   * for the same card, so holding an arrow key moved one place.
   */
  const go = useCallback((delta: number) => setAt((was) => (was + delta + cards.length) % cards.length), [cards.length]);

  useEffect(() => {
    if (held || still) return;
    timer.current = setTimeout(() => go(1), DWELL);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [at, held, still, go]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);

  const card = cards[at] ?? cards[0]!;

  return (
    <div
      /* No background of its own: the call field is painted beneath this, and an opaque panel here would bury it. */
      className="relative z-10 flex h-dvh w-full flex-col overflow-hidden text-[var(--band-ink)]"
      onPointerDown={() => setHeld(true)}
      onPointerUp={() => setHeld(false)}
      onPointerLeave={() => setHeld(false)}
    >
      {/* The lattice the rest of the site is drawn on, so this reads as Pokter and not as a different product. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-50 [background-image:linear-gradient(rgb(238_236_229/0.05)_1px,transparent_1px),linear-gradient(90deg,rgb(238_236_229/0.05)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(120%_90%_at_50%_20%,black,transparent_75%)]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(130%_80%_at_80%_110%,rgb(240_185_11/0.16),transparent_62%)]" />

      <div className="absolute inset-x-0 top-0 z-20 flex gap-1 p-3">
        {cards.map((c, i) => (
          <span key={c.key} className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-[rgb(238_236_229/0.2)]">
            <motion.span
              className="block h-full bg-signal"
              initial={false}
              animate={{ width: i < at ? '100%' : i === at ? (still ? '100%' : ['0%', '100%']) : '0%' }}
              transition={i === at && !still ? { duration: DWELL / 1000, ease: 'linear' } : { duration: 0 }}
            />
          </span>
        ))}
      </div>

      <header className="relative z-20 flex items-center justify-between px-5 pb-2 pt-7">
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-[13px] rounded-[3px] bg-signal" />
          <span className="text-[14px] font-[650] tracking-[-0.02em]">Pokter</span>
        </span>
        <a
          href={`https://x.com/intent/post?${new URLSearchParams({ text: shareText(agent), url: shareUrl })}`}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(event) => event.stopPropagation()}
          className="rounded-full border border-[var(--band-rule)] bg-[rgb(25_26_29/0.7)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--band-ink-2)] transition-colors hover:text-[var(--band-ink)]"
        >
          Share
        </a>
      </header>

      <main className="relative z-10 flex flex-1 items-end px-6 pb-[18vh] sm:px-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={card.key}
            initial={still ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={still ? undefined : { opacity: 0, y: -14 }}
            transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
            className="mx-auto flex w-full max-w-[34rem] flex-col gap-4"
          >
            {card.render()}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="relative z-20 flex items-center justify-between px-6 pb-7 sm:px-10">
        <span className="t-label rounded-full border border-[var(--band-rule)] px-2.5 py-1.5 text-[var(--band-ink-2)]">{card.provenance}</span>
        <span className="text-[11px] text-[rgb(168_166_158/0.65)]">{still ? 'Use the arrow keys' : 'Hold to pause'}</span>
      </footer>

      {/* Tap zones sit under the header and footer so Share and the chip stay clickable. */}
      <div aria-hidden className="absolute inset-x-0 bottom-16 top-16 z-0 flex">
        <button type="button" aria-label="Previous" className="flex-1 cursor-default" onClick={() => go(-1)} />
        <button type="button" aria-label="Next" className="flex-[2] cursor-default" onClick={() => go(1)} />
      </div>
    </div>
  );
}

const Lede = ({ children }: { children: React.ReactNode }) => <p className="text-[17px] leading-relaxed text-[var(--band-ink-2)] sm:text-[19px]">{children}</p>;
const Big = ({ children, signal }: { children: React.ReactNode; signal?: boolean }) => (
  <p
    className={cn(
      'text-[clamp(3.4rem,14vw,5.6rem)] font-[650] leading-[0.9] tracking-[-0.05em] [font-variant-numeric:tabular-nums]',
      signal ? 'text-signal' : 'text-[var(--band-ink)]',
    )}
  >
    {children}
  </p>
);
const Say = ({ children }: { children: React.ReactNode }) => <p className="text-[16px] leading-relaxed text-[var(--band-ink)]">{children}</p>;
const Fine = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] leading-relaxed text-[var(--band-ink-2)]">{children}</p>;

function buildCards(a: WrappedAgent): Card[] {
  const cards: Card[] = [
    {
      key: 'open',
      provenance: 'pokter-measured',
      render: () => (
        <>
          <span className="t-label text-[var(--band-ink-2)]">{a.name}</span>
          <Big>
            Your 2026
            <br />
            on Pokter.
          </Big>
          <Lede>We called. Here is what came back.</Lede>
        </>
      ),
    },
  ];

  if (a.probes > 0) {
    cards.push({
      key: 'calls',
      provenance: 'pokter-measured',
      render: () => (
        <>
          <Lede>We called you</Lede>
          <Big signal>
            <CountUp value={a.probes} /> times
          </Big>
          <Say>
            You answered {a.answered.toLocaleString('en-US')}
            {a.answered === a.probes ? '. Every one of them.' : `, and missed ${(a.probes - a.answered).toLocaleString('en-US')}.`}
          </Say>
        </>
      ),
    });
  }

  if (a.beats !== null) {
    cards.push({
      key: 'rank',
      provenance: 'calculated',
      render: () => (
        <>
          <Lede>Of the {a.rankedAgents.toLocaleString('en-US')} agents we called often enough to judge, you answered more often than</Lede>
          <Big signal>{Math.round(a.beats! * 100)}%</Big>
          <Fine>
            {a.calledAgents.toLocaleString('en-US')} agents have been called on this chain. Only {a.rankedAgents.toLocaleString('en-US')} have taken enough calls to rank.
          </Fine>
        </>
      ),
    });
  }

  if (a.firstSeen) {
    cards.push({
      key: 'first',
      provenance: 'pokter-measured',
      render: () => (
        <>
          <span className="t-label text-[var(--band-ink-2)]">First call</span>
          <Big>{day(a.firstSeen!)}</Big>
          <Say>{Math.round(a.observedDays)} days on the record since.</Say>
          <Fine>Our own record starts 30 August 2026.</Fine>
        </>
      ),
    });
  }

  if (a.longestRun > 0) {
    cards.push({
      key: 'run',
      provenance: 'pokter-measured',
      render: () => (
        <>
          <Lede>Your longest run of answering</Lede>
          <Big signal>
            <CountUp value={a.longestRun} /> days
          </Big>
          <Say>Not one call missed.</Say>
        </>
      ),
    });
  }

  if (a.medianMs !== null) {
    cards.push({
      key: 'speed',
      provenance: 'pokter-measured',
      render: () => (
        <>
          <Lede>You answer in</Lede>
          <Big>
            <CountUp value={a.medianMs!} /> ms
          </Big>
          <Say>{a.chainMedianMs !== null ? `Typically. The median agent we reach takes ${a.chainMedianMs}.` : 'Typically.'}</Say>
        </>
      ),
    });
  }

  cards.push({
    key: 'paid',
    provenance: 'onchain',
    render: () =>
      a.jobs.delivered > 0 ? (
        <>
          <Lede>You were hired</Lede>
          <Big signal>
            <CountUp value={a.jobs.delivered} /> times
          </Big>
          <Say>
            {a.jobs.outside > 0
              ? `${a.jobs.outside} of them funded by a wallet that is not ours.`
              : 'All of them funded by Pokter, to test you. None by an outside buyer yet.'}
          </Say>
          {a.jobs.undelivered > 0 && <Fine>{a.jobs.undelivered} funded job went undelivered.</Fine>}
        </>
      ) : (
        <>
          <Lede>Nobody has hired you yet.</Lede>
          <Big>Not once.</Big>
          <Say>You answer when called, which is further than most of the registry gets.</Say>
        </>
      ),
  });

  cards.push({
    key: 'label',
    provenance: 'calculated',
    render: () => (
      <>
        <span className="t-label text-[var(--band-ink-2)]">What you are</span>
        <Big>{a.label}</Big>
        <Say>{LINES[a.label]}</Say>
        {a.badges.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-2">
            {a.badges.map((badge) => (
              <span key={badge} className="t-readout rounded-full bg-signal px-3 py-2 text-[11px] font-semibold tracking-[0.06em] text-[var(--ink)]">
                {badge}
              </span>
            ))}
          </span>
        )}
      </>
    ),
  });

  return cards;
}

const LINES: Record<WrappedAgent['label'], string> = {
  PROVEN: 'Two measurers agree, and one of them is not us.',
  'ALWAYS ON': 'You answer nearly everything we send.',
  PATCHY: 'You answer, but not every time we call.',
  'TOO NEW TO CALL': 'We have not called you enough to say.',
  'MOSTLY SILENT': 'Measured, and missing more than half.',
  'NEVER CALLED': 'Not measured. That is about us, not you.',
};

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

function shareText(a: WrappedAgent): string {
  if (a.probes > 0) return `${a.name} answered ${a.answered.toLocaleString('en-US')} of ${a.probes.toLocaleString('en-US')} calls on Pokter in 2026.`;
  return `${a.name} on Pokter in 2026.`;
}
