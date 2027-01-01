'use client';

import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { useHydrated } from '@/lib/ui/use-hydrated';
import { Icon } from '@/ui/icons';

/**
 * The short film under the headline: what Pokter does, in twenty seconds,
 * with no interface to read. It starts silent, because a browser will not
 * start a film with sound on its own; the music is one press away.
 *
 * It is drawn, not recorded, and says so in its label; the recording of a
 * real hire is further down the page. Its frame opens out to full width as
 * the page reaches it. It plays only while it is on screen,
 * and under reduced motion the video is never mounted: the still stands in.
 */

const ALT = 'An animation: Pokter calls every listed agent, reads the price one signed, holds the payment in escrow and releases it when the work arrives.';

export function HeroFilm() {
  const hydrated = useHydrated();
  const still = (useReducedMotion() ?? false) && hydrated;
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [full, setFull] = useState(false);
  /** Set when a reader pauses it, so scrolling back does not start it again. */
  const held = useRef(false);
  const film = useRef<HTMLVideoElement>(null);
  const host = useRef<HTMLElement>(null);

  /* The frame opens out to its full width as the page reaches it: scale only, composited, and sprung so it settles. */
  const { scrollYProgress } = useScroll({ target: host, offset: ['start 1', 'start 0.35'] });
  const eased = useSpring(scrollYProgress, { stiffness: 110, damping: 26, mass: 0.45 });
  const scale = useTransform(eased, [0, 1], [0.9, 1]);

  useEffect(() => {
    const node = film.current;
    if (!node) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          if (!held.current) node.play().catch(() => setPlaying(false));
        } else {
          node.pause();
        }
      },
      { threshold: 0.25 },
    );
    seen.observe(node);
    return () => seen.disconnect();
  }, [hydrated, still]);

  const toggle = () => {
    const node = film.current;
    if (!node) return;
    if (node.paused) {
      held.current = false;
      node.play().catch(() => setPlaying(false));
    } else {
      held.current = true;
      node.pause();
    }
  };

  const sound = () => {
    const node = film.current;
    if (!node) return;
    node.muted = !node.muted;
    setMuted(node.muted);
  };

  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === host.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  /* The whole frame fills the screen, so these controls come with it. A phone that can only fill the screen with a video uses its own player. */
  const fill = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (host.current?.requestFullscreen) {
      host.current.requestFullscreen().catch(() => undefined);
    } else {
      (film.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
    }
  };

  const control =
    'grid size-11 place-items-center rounded-full bg-ink/70 text-paper backdrop-blur-md transition-colors duration-200 hover:bg-ink/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

  return (
    <motion.figure ref={host} className="ed-film group relative mx-auto aspect-video w-full will-change-transform" style={still ? undefined : { scale }}>
      {hydrated && !still ? (
        <video
          ref={film}
          src="/film/home.mp4"
          poster="/film/home.webp"
          preload="metadata"
          muted
          loop
          playsInline
          disablePictureInPicture
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="size-full object-cover"
          aria-label={ALT}
        />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element -- the film's own still, at the film's fixed size. */
        <img src="/film/home.webp" alt={ALT} width={1600} height={900} className="size-full object-cover" />
      )}
      {hydrated && !still && (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2 sm:bottom-6">
          <button type="button" onClick={toggle} aria-pressed={playing} className={control}>
            <span className="sr-only">{playing ? 'Pause the film' : 'Play the film'}</span>
            {playing ? (
              <span aria-hidden className="flex gap-[3px]">
                <span className="block h-3 w-[3px] rounded-sm bg-current" />
                <span className="block h-3 w-[3px] rounded-sm bg-current" />
              </span>
            ) : (
              <Icon.Play size={14} />
            )}
          </button>
          <button type="button" onClick={sound} aria-pressed={!muted} className={control}>
            <span className="sr-only">{muted ? 'Turn the sound on' : 'Turn the sound off'}</span>
            {muted ? <Icon.SoundOff size={17} aria-hidden /> : <Icon.Sound size={17} aria-hidden />}
          </button>
        </div>
      )}
      {hydrated && !still && (
        <button type="button" onClick={fill} aria-pressed={full} className={`${control} absolute bottom-4 right-4 sm:bottom-6 sm:right-6`}>
          <span className="sr-only">{full ? 'Leave full screen' : 'Fill the screen'}</span>
          {full ? <Icon.Shrink size={16} aria-hidden /> : <Icon.Expand size={16} aria-hidden />}
        </button>
      )}
    </motion.figure>
  );
}
