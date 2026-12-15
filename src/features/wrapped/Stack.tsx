'use client';

import Link from 'next/link';
import { AnimatePresence, motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CountUp } from '@/features/landing/CountUp';
import type { WrappedAgent } from '@/lib/wrapped/data';

import { deckFor, renderCard, SHARE_CARD, shareText, DEFAULT_SHARE_TONE, type ShareTone } from './cards/deck';
import { fmt, FestiveMark, SHEET, TONES, type Kit } from './cards/kit';
import { EndPage } from './EndPage';
import { ShareSheet, type ShareTarget } from './ShareSheet';
import { attend, hush, play, wake } from './sound';
import './wrapped.css';

/**
 * The year as a set of cards, in the format people already know: a
 * segmented bar, one card at a time, hold to pause, tap to move.
 *
 * What is on screen is the card itself, at the proportions it is saved at,
 * rather than a page with a figure on it. So the thing somebody reads and
 * the thing they post are the same object, and the page's job is only to
 * deal them: one at a time, each on its own ground, with the next two
 * showing behind it.
 */

const DWELL = 6500;
/** A press longer than this was a hold to read, not a tap to move on. */
const HOLD_MS = 320;
/** The card is drawn at 1080 wide and scaled to the screen; past this it is only bigger, not better. */
const MAX_SCALE = 0.62;

/** The page's kit: the site's own variable fonts, and figures that count up to themselves. */
const PAGE_KIT: Kit = {
  ui: { fontFamily: 'var(--font-instrument), ui-sans-serif, system-ui, sans-serif', fontWeight: 400 },
  display: { fontFamily: 'var(--font-instrument), ui-sans-serif, system-ui, sans-serif', fontWeight: 650, fontStretch: '80%' },
  mono: { fontFamily: 'var(--font-jetbrains), ui-monospace, monospace', fontWeight: 500 },
  num: (value) => <CountUp value={value} />,
};

/** The same faces with their figures printed, for the cards laid out small at the end. */
const STILL_KIT: Kit = { ...PAGE_KIT, num: fmt };

const DEAL = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 70, rotate: direction * 3.5, scale: 0.95 }),
  rest: { opacity: 1, x: 0, rotate: 0, scale: 1 },
  exit: (direction: number) => ({ opacity: 0, x: direction * -70, rotate: direction * -3.5, scale: 0.95 }),
};

export function Stack({
  agent,
  shareUrl,
  imageBase,
  recordHref,
  ground: opened,
}: {
  agent: WrappedAgent;
  shareUrl: string;
  imageBase: string;
  recordHref: string;
  /** The ground the link was shared with, so the card opens as it was posted. */
  ground: ShareTone;
}) {
  const still = useReducedMotion() ?? false;
  const deck = useMemo(() => deckFor(agent), [agent]);
  const [at, setAt] = useState(0);
  const [direction, setDirection] = useState(1);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const [sound, setSound] = useState(false);
  const [ground, setGround] = useState<ShareTone>(opened);

  const stage = useRef<HTMLDivElement>(null);
  const pressedAt = useRef(0);
  const progress = useMotionValue(0);
  const last = deck.length - 1;
  /* One place past the last card: the page where a card is chosen to post. */
  const end = deck.length;
  const atEnd = at === end;
  const card = deck[Math.min(at, last)]!;
  const scale = room ? Math.max(0.1, Math.min(room.width / SHEET.width, room.height / SHEET.height, MAX_SCALE)) : null;
  const yearAt = deck.findIndex((item) => item.key === SHARE_CARD);
  const target = (key: string): ShareTarget => {
    const tinted = key === SHARE_CARD && ground !== DEFAULT_SHARE_TONE;
    return {
      imageUrl: `${imageBase}/${key}${tinted ? `?tone=${ground}` : ''}`,
      fileName: `pokter-wrapped-2026-${agent.chainId}-${agent.tokenId}-${key}.png`,
      text: shareText(agent),
      /* The link carries the ground too, so its preview arrives in the colour that was chosen. */
      url: ground === DEFAULT_SHARE_TONE ? shareUrl : `${shareUrl}?c=${ground}`,
    };
  };

  /*
   * A step, not a destination: several presses in quick succession each
   * move one place, where computing the target from the card this render
   * closed over would have them all ask for the same one.
   */
  const go = useCallback(
    (delta: number) => {
      progress.set(0);
      setDirection(delta < 0 ? -1 : 1);
      setAt((was) => Math.min(end, Math.max(0, was + delta)));
    },
    [end, progress],
  );

  const jump = (index: number) => {
    progress.set(0);
    setDirection(index < at ? -1 : 1);
    setAt(index);
  };

  /* The card is fitted to whatever room the stage has, so a phone gets it edge to edge and a desktop gets it whole. */
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setRoom({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  /* Time only runs while the card can be read: not while held, paused, or behind the share sheet. */
  const playing = !still && !held && !paused && !sharing && !atEnd && scale !== null;
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let before = performance.now();
    const tick = (now: number) => {
      const next = Math.min(1, progress.get() + (now - before) / DWELL);
      before = now;
      progress.set(next);
      /* Past the last card is the page for choosing one, where the set stops rather than going round again. */
      if (next >= 1) go(1);
      /* Keeps running across the deal: the next card's time starts from the nought `go` just set. */
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, go, progress]);

  /* The music stops with the page: when the tab is hidden, and when the visitor leaves the set. */
  useEffect(() => {
    const seen = () => attend(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', seen);
    return () => {
      document.removeEventListener('visibilitychange', seen);
      hush();
    };
  }, []);

  /* Each card is dealt with a sound, once it is on screen, and only if sound was asked for. */
  const sounded = useRef(0);
  useEffect(() => {
    if (sounded.current === at) return;
    sounded.current = at;
    if (!sound || atEnd) return;
    play(card.key === 'label' ? 'reveal' : card.miss ? 'miss' : 'deal');
  }, [at, atEnd, card, sound]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (sharing) return;
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
      /* Space on a focused control belongs to that control. */
      if (event.key === ' ' && !(event.target instanceof HTMLElement && event.target.closest('a,button'))) {
        event.preventDefault();
        setPaused((was) => !was);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go, sharing]);

  /* The card leans toward the pointer, and a highlight follows it, so it reads as an object and not a slide. */
  const tiltX = useSpring(0, { stiffness: 180, damping: 18 });
  const tiltY = useSpring(0, { stiffness: 180, damping: 18 });
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(30);
  const glare = useMotionTemplate`radial-gradient(60% 50% at ${glareX}% ${glareY}%, rgb(255 255 255 / 0.17), transparent 70%)`;

  const lean = (event: React.PointerEvent<HTMLDivElement>) => {
    if (still || event.pointerType !== 'mouse') return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    tiltY.set((x - 0.5) * 9);
    tiltX.set((0.5 - y) * 9);
    glareX.set(x * 100);
    glareY.set(y * 100);
  };
  const settle = () => {
    tiltX.set(0);
    tiltY.set(0);
    setHeld(false);
  };

  const tap = (event: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() - pressedAt.current > HOLD_MS) return;
    const box = event.currentTarget.getBoundingClientRect();
    go(event.clientX - box.left < box.width * 0.33 ? -1 : 1);
  };

  const width = SHEET.width * (scale ?? 0.3);
  const height = SHEET.height * (scale ?? 0.3);
  const radius = 44 * (scale ?? 0.3);
  const tone = TONES[card.key === SHARE_CARD ? ground : card.tone];
  const control =
    'grid size-10 place-items-center rounded-full border border-[rgb(238_236_229/0.16)] bg-[rgb(238_236_229/0.04)] text-[var(--band-ink)] transition-colors hover:border-[rgb(238_236_229/0.4)] disabled:opacity-30 disabled:hover:border-[rgb(238_236_229/0.16)]';

  return (
    <div className="relative isolate flex h-dvh w-full flex-col overflow-hidden bg-[#09090a] text-[var(--band-ink)] select-none">
      {/* The lattice the rest of the site is drawn on, and the current card's ground let out into the room behind it. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-60 [background-image:linear-gradient(rgb(238_236_229/0.045)_1px,transparent_1px),linear-gradient(90deg,rgb(238_236_229/0.045)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(90%_70%_at_50%_45%,black,transparent_80%)]"
      />
      <AnimatePresence initial={false}>
        <motion.div
          key={tone.ground}
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{ background: `radial-gradient(46% 42% at 50% 48%, ${tone.ground}, transparent 72%)` }}
          initial={{ opacity: 0 }}
          animate={{ opacity: tone === TONES.band ? 0 : atEnd ? 0.5 : 0.34 }}
          exit={{ opacity: 0 }}
          transition={{ duration: still ? 0 : 0.6 }}
        />
      </AnimatePresence>

      <header className="relative z-20 flex flex-col gap-3 px-4 pt-3 sm:px-6">
        <div className="flex gap-1">
          {deck.map((item, index) => (
            <button key={item.key} type="button" aria-label={`${item.title}, card ${index + 1} of ${deck.length}`} aria-current={index === at} className="group flex-1 py-1.5" onClick={() => jump(index)}>
              <span className="block h-[3px] overflow-hidden rounded-full bg-[rgb(238_236_229/0.18)] transition-colors group-hover:bg-[rgb(238_236_229/0.3)]">
                <Segment state={index < at ? 'done' : index === at ? 'now' : 'next'} progress={progress} still={still} />
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-4">
          <Link href="/wrapped" className="flex items-center gap-2 text-[14px] font-[650] tracking-[-0.02em]">
            <FestiveMark size={20} ink="#eeece5" />
            Pokter
            <span className="t-readout text-[11px] font-normal tracking-[0.08em] text-[var(--band-ink-2)]">WRAPPED 2026</span>
          </Link>
          <div className="flex items-center gap-4 text-[13px] text-[var(--band-ink-2)]">
            <button
              type="button"
              aria-pressed={sound}
              className="transition-colors hover:text-[var(--band-ink)]"
              onClick={() => {
                if (sound) hush();
                else wake();
                setSound(!sound);
              }}
            >
              {sound ? 'Sound on' : 'Sound off'}
            </button>
            <Link href={recordHref} className="underline-offset-4 transition-colors hover:text-[var(--band-ink)] hover:underline">
              The full record
            </Link>
          </div>
        </div>
      </header>

      <div ref={stage} className={`relative z-10 mx-4 my-3 flex min-h-0 flex-1 justify-center sm:my-5 ${atEnd ? 'items-start overflow-y-auto' : 'items-center'}`} style={{ perspective: 1600 }}>
        {atEnd ? (
          <EndPage
            width={room?.width ?? 320}
            height={room?.height ?? 480}
            ground={ground}
            onGround={(tone) => {
              setGround(tone);
              if (sound) play('select');
            }}
            target={target(SHARE_CARD)}
          >
            {renderCard(agent, deck, yearAt, STILL_KIT, ground)}
          </EndPage>
        ) : (
          <>
        {/* The next two cards, squared up behind this one. */}
        {[2, 1].map((ahead) => {
          const behind = deck[at + ahead];
          return behind ? (
            <div
              key={ahead}
              aria-hidden
              className="absolute transition-[background-color,transform] duration-500"
              style={{ width, height, borderRadius: radius, backgroundColor: TONES[behind.tone].ground, opacity: scale === null ? 0 : 0.5 / ahead, transform: `translateY(${ahead * 10}px) rotate(${ahead === 1 ? 2.4 : -2.8}deg) scale(${1 - ahead * 0.025})`, boxShadow: '0 0 0 1px rgb(238 236 229 / 0.08)' }}
            />
          ) : null;
        })}

        <motion.div
          role="group"
          aria-roledescription="card"
          aria-label={`${card.title}, card ${at + 1} of ${deck.length}`}
          className="relative cursor-pointer touch-manipulation"
          style={{ width, height, rotateX: tiltX, rotateY: tiltY, opacity: scale === null ? 0 : 1 }}
          onPointerDown={() => {
            pressedAt.current = performance.now();
            setHeld(true);
          }}
          onPointerUp={() => setHeld(false)}
          onPointerCancel={settle}
          onPointerLeave={settle}
          onPointerMove={lean}
          onClick={tap}
        >
          <AnimatePresence custom={direction} initial={false}>
            <motion.div
              key={card.key}
              custom={direction}
              variants={still ? undefined : DEAL}
              initial="enter"
              animate="rest"
              exit="exit"
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="wr-card absolute inset-0 overflow-hidden shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8),0_0_0_1px_rgb(238_236_229/0.1)]"
              style={{ borderRadius: radius }}
            >
              <div style={{ width: SHEET.width, height: SHEET.height, transform: `scale(${scale ?? 0.3})`, transformOrigin: 'top left' }}>{renderCard(agent, deck, at, PAGE_KIT, ground)}</div>
            </motion.div>
          </AnimatePresence>
          <motion.div aria-hidden className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={{ borderRadius: radius, backgroundImage: glare }} />
        </motion.div>
          </>
        )}
      </div>

      <footer className="relative z-20 mx-auto flex w-full max-w-[44rem] items-center justify-between gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous card" className={control} disabled={at === 0} onClick={() => go(-1)}>
            <Glyph d="M14.5 6 8.5 12l6 6" />
          </button>
          {!still && !atEnd && (
            <button type="button" aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} className={control} onClick={() => setPaused((was) => !was)}>
              {paused ? <Glyph d="M9 6.5v11l9-5.5z" fill /> : <Glyph d="M9 6.5v11M15 6.5v11" />}
            </button>
          )}
          <button type="button" aria-label="Next card" className={control} disabled={atEnd} onClick={() => go(1)}>
            <Glyph d="m9.5 6 6 6-6 6" />
          </button>
          <span className="t-readout ml-2 hidden text-[11px] text-[rgb(168_166_158/0.7)] sm:inline">{atEnd ? '' : still ? 'Arrow keys to move' : 'Tap to move · hold to pause'}</span>
        </div>
        {atEnd ? (
          <button type="button" className="rounded-full border border-[rgb(238_236_229/0.16)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--band-ink)] transition-colors hover:border-[rgb(238_236_229/0.4)]" onClick={() => jump(0)}>
            Watch again
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <a
              href={`${target(card.key).imageUrl}${target(card.key).imageUrl.includes('?') ? '&' : '?'}download`}
              download
              className="rounded-full border border-[rgb(238_236_229/0.16)] px-4 py-2.5 text-[13.5px] font-medium text-[var(--band-ink)] transition-colors hover:border-[rgb(238_236_229/0.4)]"
            >
              Save image
            </a>
            <button type="button" className="rounded-full bg-signal px-5 py-2.5 text-[13.5px] font-semibold text-[#16171a] transition-transform hover:scale-[1.03] active:scale-[0.98]" onClick={() => setSharing(true)}>
              Share
            </button>
          </div>
        )}
      </footer>

      <AnimatePresence>
        {sharing && (
          <ShareSheet key="share" cardTitle={card.title} onClose={() => setSharing(false)} {...target(card.key)} />
        )}
      </AnimatePresence>
    </div>
  );
}

function Segment({ state, progress, still }: { state: 'done' | 'now' | 'next'; progress: MotionValue<number>; still: boolean }) {
  const running = useTransform(progress, (value) => `${value * 100}%`);
  return <motion.span className="block h-full rounded-full bg-signal" style={{ width: state === 'done' || (state === 'now' && still) ? '100%' : state === 'now' ? running : '0%' }} />;
}

function Glyph({ d, fill }: { d: string; fill?: boolean }) {
  return (
    <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
