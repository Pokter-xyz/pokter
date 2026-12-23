'use client';

import { useEffect, useRef } from 'react';

import { cn } from '@/lib/ui/cn';

import { useWinter } from './useWinter';

/**
 * Snow behind the landing page, for the season.
 *
 * It falls on the paper and not on the page: one fixed canvas under
 * everything, so a card, a panel or a line of text is always in front of
 * it. Three depths, the near ones larger, softer and faster, a few drawn as
 * crystals; a slow wind moves all of it, a pointer passing through drags it
 * along (and gathers some: `SnowCursor`), and scrolling carries the near flakes further than the far ones.
 *
 * White on cream is nothing at all, so in the light theme the falling snow
 * is a soft blue-grey, solid to its edge: a white grain with a cold rim was
 * tried and read as a bubble. The colours are in globals.css, under
 * `.winter-snow`.
 *
 * Flakes dim as they pass the middle of the window, where the words are: a
 * bright grain beside small text reads as a full stop.
 *
 * Under reduced motion the flakes are drawn once and hang where they are.
 */

interface Flake {
  x: number;
  y: number;
  /** 0 far to 1 near: size, speed, drift and how far scrolling carries it. */
  depth: number;
  size: number;
  crystal: boolean;
  alpha: number;
  phase: number;
  spin: number;
  /** Sideways speed left over from the pointer, decaying. */
  push: number;
}

/** One flake to this many square pixels, within limits that keep a phone cool and a wide screen calm. */
const AREA_PER_FLAKE = 13_000;
const FEWEST = 26;
const MOST = 120;
const SPRITE = 64;
/** How much a flake dims at the very middle of the window. */
const HUSH = 0.62;
/** How near the pointer has to pass, in px, to carry a flake along. */
const WAKE = 120;

/* `snow` and `rim` are "r g b", so the edge can fade in its own colour instead of through grey. */
function grain(snow: string, rim: string, held: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const ctx = c.getContext('2d')!;
  const mid = SPRITE / 2;
  const fill = ctx.createRadialGradient(mid, mid, 0, mid, mid, mid);
  fill.addColorStop(0, `rgb(${snow})`);
  fill.addColorStop(0.5, `rgb(${snow})`);
  fill.addColorStop(0.6, `rgb(${rim} / ${held})`);
  fill.addColorStop(1, `rgb(${rim} / 0)`);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, SPRITE, SPRITE);
  return c;
}

function crystal(line: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const ctx = c.getContext('2d')!;
  ctx.translate(SPRITE / 2, SPRITE / 2);
  ctx.strokeStyle = `rgb(${line})`;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  for (let arm = 0; arm < 6; arm += 1) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -28);
    for (const [at, reach] of [[-13, 7], [-21, 6]] as const) {
      ctx.moveTo(-reach, at - reach * 0.7);
      ctx.lineTo(0, at);
      ctx.lineTo(reach, at - reach * 0.7);
    }
    ctx.stroke();
    ctx.rotate(Math.PI / 3);
  }
  return c;
}

function make(width: number, height: number): Flake {
  const depth = Math.random() ** 1.5;
  const isCrystal = Math.random() < 0.2;
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    depth,
    size: isCrystal ? 11 + depth * 11 : 4 + depth * 10,
    crystal: isCrystal,
    alpha: isCrystal ? 0.5 + depth * 0.25 : 0.9 - depth * 0.35,
    phase: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.7,
    push: 0,
  };
}

export function WinterSnow() {
  const winter = useWinter();
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!winter || !node || !ctx) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    let sprites: { grain: HTMLCanvasElement; crystal: HTMLCanvasElement } | null = null;
    let frame = 0;
    let last = 0;
    let scrolled = window.scrollY;
    const pointer = { x: -1e4, y: -1e4, vx: 0 };

    const dye = () => {
      const style = getComputedStyle(node);
      const token = (name: string, otherwise: string) => style.getPropertyValue(name).trim() || otherwise;
      const rim = token('--snow-rim', '255 255 255');
      sprites = { grain: grain(token('--snow', '255 255 255'), rim, token('--snow-rim-held', '0.5')), crystal: crystal(token('--snow-crystal', rim)) };
    };

    const size = () => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      node.width = Math.round(w * dpr);
      node.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const wanted = Math.round(Math.min(MOST, Math.max(FEWEST, (w * h) / AREA_PER_FLAKE)));
      /* Kept across a resize, so a phone's address bar sliding away does not restart the weather. */
      flakes = flakes.filter((f) => f.x <= w + 20).slice(0, wanted);
      while (flakes.length < wanted) flakes.push(make(w, h));
      width = w;
      height = h;
    };

    const draw = () => {
      if (!sprites) return;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        const across = (f.x / width - 0.5) / 0.4;
        const down = (f.y / height - 0.5) / 0.42;
        ctx.globalAlpha = f.alpha * (1 - HUSH * Math.max(0, 1 - across * across - down * down));
        if (f.crystal) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.phase * f.spin);
          ctx.drawImage(sprites.crystal, -f.size / 2, -f.size / 2, f.size, f.size);
          ctx.restore();
        } else {
          ctx.drawImage(sprites.grain, f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      /* A tab brought back after a while resumes; it does not leap. */
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const moved = window.scrollY - scrolled;
      scrolled = window.scrollY;
      const wind = Math.sin(now / 7000) * 9 + Math.sin(now / 2600) * 4;
      for (const f of flakes) {
        f.phase += dt;
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const far = Math.hypot(dx, dy);
        if (far < WAKE) f.push += pointer.vx * (1 - far / WAKE) * dt * 6;
        f.push *= 1 - Math.min(1, dt * 1.6);
        f.x += (wind * (0.4 + f.depth) + Math.sin(f.phase * 0.9) * (6 + f.depth * 8) + f.push) * dt;
        f.y += (16 + f.depth * 44) * dt - moved * (0.06 + f.depth * 0.22);
        const edge = f.size;
        /* Wrapped by its own distance, so a jump down the page scatters the flakes instead of lining them up. */
        const span = height + edge * 2;
        f.y = ((((f.y + edge) % span) + span) % span) - edge;
        if (f.x > width + edge) f.x = -edge;
        else if (f.x < -edge) f.x = width + edge;
      }
      pointer.vx *= 0.9;
      draw();
    };

    const start = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (still.matches) return draw();
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer.vx = Math.max(-120, Math.min(120, (event.clientX - pointer.x) * 4));
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };

    dye();
    size();
    start();

    const resized = new ResizeObserver(() => {
      size();
      if (still.matches) draw();
    });
    resized.observe(node);
    /* The theme is an attribute when chosen and a media query when not. */
    const retheme = () => {
      dye();
      if (still.matches) draw();
    };
    const themed = new MutationObserver(retheme);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', retheme);
    still.addEventListener('change', start);
    window.addEventListener('pointermove', onPointer, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      themed.disconnect();
      scheme.removeEventListener('change', retheme);
      still.removeEventListener('change', start);
      window.removeEventListener('pointermove', onPointer);
    };
  }, [winter]);

  if (!winter) return null;
  return <canvas ref={canvas} aria-hidden data-winter-snow className="winter-snow anim-fade pointer-events-none fixed inset-0 -z-10 size-full print:hidden" />;
}

/** Where the snow has settled: a drift along the foot of the hero, fading into the page under it. */
export function SnowDrift({ className }: { className?: string }) {
  const winter = useWinter();
  if (!winter) return null;
  return (
    <svg aria-hidden viewBox="0 0 1440 120" preserveAspectRatio="none" className={cn('winter-snow pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full sm:h-24 print:hidden', className)}>
      <defs>
        <linearGradient id="drift-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--drift)" stopOpacity="var(--drift-far)" />
          <stop offset="1" stopColor="var(--drift)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="drift-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--drift)" stopOpacity="var(--drift-near)" />
          <stop offset="1" stopColor="var(--drift)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 46C150 14 300 20 470 44S820 78 1010 42S1310 12 1440 34V120H0Z" fill="url(#drift-far)" />
      <path d="M0 72C120 52 250 50 400 70S700 100 900 76S1230 44 1440 70V120H0Z" fill="url(#drift-near)" />
    </svg>
  );
}
