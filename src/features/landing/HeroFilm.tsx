'use client';

import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { useHydrated } from '@/lib/ui/use-hydrated';
import { Icon } from '@/ui/icons';

/**
 * The short film under the headline: what Pokter does, in twenty seconds,
 * with no sound and no interface to read.
 *
 * It is drawn, not recorded, and says so in its label; the recording of a
 * real hire is further down the page. It plays only while it is on screen,
 * and under reduced motion the video is never mounted: the still stands in.
 */

const ALT = 'An animation: Pokter calls every listed agent, reads the price one signed, holds the payment in escrow and releases it when the work arrives.';

export function HeroFilm() {
  const hydrated = useHydrated();
  const still = (useReducedMotion() ?? false) && hydrated;
  const [playing, setPlaying] = useState(false);
  /** Set when a reader pauses it, so scrolling back does not start it again. */
  const held = useRef(false);
  const film = useRef<HTMLVideoElement>(null);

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

  return (
    <figure className="ed-film group relative mx-auto aspect-video w-full">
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
        <button
          type="button"
          onClick={toggle}
          aria-pressed={playing}
          className="absolute bottom-4 left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full bg-ink/70 text-paper opacity-0 backdrop-blur-md transition-opacity duration-300 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink group-hover:opacity-100 data-[paused]:opacity-100 sm:bottom-6"
          data-paused={playing ? undefined : ''}
        >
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
      )}
    </figure>
  );
}
