'use client';

import { useEffect, useRef } from 'react';

import { drop, emptyPile, PILE_COLUMNS, pileSize, shed } from './pile';
import { useWinter } from './useWinter';

/**
 * Snow gathering on the pointer.
 *
 * Hold the pointer still and grains settle on it into a small heap. Full, it
 * spills over its own edges; moved quickly, or clicked, it is shaken off and
 * falls. Over anything that can be pressed or typed in it drops at once and
 * does not come back until the pointer leaves, so a label being aimed at is
 * never under snow.
 *
 * On a canvas above the page that takes no events. Only where there is a
 * mouse, and never under reduced motion.
 */

/** A column's width and a grain's height, in px. */
const COLUMN = 2.5;
const GRAIN = 1.8;
/** Where the heap sits against the pointer's tip: over the arrow's shoulder. */
const SEAT = { x: 4, y: 5 };
/** Grains a second while it builds, and once it is full. */
const BUILD = 15;
const TRICKLE = 2.5;
/** Pointer speed, px a second, at which the heap starts to come apart. */
const HOLDS_TO = 420;
const GRAVITY = 620;
const CONTROLS = 'a, button, input, textarea, select, summary, label, video, [role="button"], [role="link"], [role="tab"]';

interface Falling {
  x: number;
  y: number;
  vy: number;
  age: number;
}
interface Loose extends Falling {
  vx: number;
  r: number;
}

export function SnowCursor() {
  const winter = useWinter();
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!winter || !node || !ctx) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const pile = emptyPile();
    let falling: Falling[] = [];
    let loose: Loose[] = [];
    let at: { x: number; y: number } | null = null;
    let before = { x: 0, y: 0 };
    let v = { x: 0, y: 0 };
    let over = false;
    let owed = 0;
    let last = 0;
    let frame = 0;
    let snow = '255 255 255';
    let rim = '104 138 174';
    let settled = '255 255 255';

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      node.width = Math.round(window.innerWidth * dpr);
      node.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const dye = () => {
      const style = getComputedStyle(node);
      snow = style.getPropertyValue('--snow').trim() || snow;
      rim = style.getPropertyValue('--snow-rim').trim() || rim;
      settled = style.getPropertyValue('--snow-heap').trim() || settled;
    };

    const left = () => at!.x + SEAT.x - (PILE_COLUMNS * COLUMN) / 2;
    const foot = () => at!.y + SEAT.y;

    const letGo = (count: number, kick: number) => {
      if (!at) return;
      for (const col of shed(pile, count)) {
        loose.push({
          x: left() + (col + 0.5) * COLUMN,
          y: foot() - pile[col]! * GRAIN,
          vx: v.x * 0.12 + (Math.random() - 0.5) * (50 + kick),
          vy: Math.min(0, v.y * 0.08) - Math.random() * (30 + kick * 0.6),
          age: 0,
          r: 1 + Math.random() * 1.1,
        });
      }
    };

    const flake = (x: number, y: number, r: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${snow})`;
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = `rgb(${rim} / 0.5)`;
      ctx.stroke();
    };

    const heap = () => {
      if (!at || pileSize(pile) < 3) return;
      const x0 = left();
      const y0 = foot();
      /* Trimmed to the columns holding snow, so a young heap is narrow rather than thin. */
      const first = pile.findIndex((n) => n > 0);
      const end = PILE_COLUMNS - 1 - [...pile].reverse().findIndex((n) => n > 0);
      const tops: Array<[number, number]> = [[x0 + first * COLUMN - 1.5, y0]];
      for (let i = first; i <= end; i += 1) {
        const near = (pile[Math.max(0, i - 1)]! + pile[i]! * 2 + pile[Math.min(PILE_COLUMNS - 1, i + 1)]!) / 4;
        tops.push([x0 + (i + 0.5) * COLUMN, y0 - near * GRAIN]);
      }
      tops.push([x0 + (end + 1) * COLUMN + 1.5, y0]);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(...tops[0]!);
      for (let i = 1; i < tops.length - 1; i += 1) {
        const [x, y] = tops[i]!;
        const [nx, ny] = tops[i + 1]!;
        ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      const [endX, endY] = tops[tops.length - 1]!;
      ctx.lineTo(endX, endY);
      /* Underneath it sags a little, as snow on a narrow thing does. */
      ctx.quadraticCurveTo((endX + tops[0]![0]) / 2, y0 + 4.5, ...tops[0]!);
      ctx.closePath();
      ctx.shadowColor = `rgb(${rim} / 0.35)`;
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = `rgb(${settled})`;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = `rgb(${rim} / 0.9)`;
      ctx.stroke();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000) || 0.016;
      last = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (at) {
        const seen = { x: (at.x - before.x) / dt, y: (at.y - before.y) / dt };
        before = { ...at };
        v = { x: v.x * 0.6 + seen.x * 0.4, y: v.y * 0.6 + seen.y * 0.4 };
        const speed = Math.hypot(v.x, v.y);

        if (over) letGo(Infinity, 20);
        else if (speed > HOLDS_TO) letGo(Math.ceil(((speed - HOLDS_TO) / 500) * 60 * dt), 40);
        else {
          const full = pileSize(pile) >= PILE_COLUMNS * 3;
          owed += (full ? TRICKLE : BUILD) * dt;
          while (owed >= 1) {
            owed -= 1;
            falling.push({ x: at.x + SEAT.x + (Math.random() - 0.5) * PILE_COLUMNS * COLUMN * 0.8, y: at.y - 46 - Math.random() * 34, vy: 70 + Math.random() * 40, age: 0 });
          }
        }

        falling = falling.filter((f) => {
          f.y += f.vy * dt;
          f.age += dt;
          const col = Math.round((f.x - left()) / COLUMN - 0.5);
          const onto = col >= 0 && col < PILE_COLUMNS && !over;
          if (onto && f.y >= foot() - pile[col]! * GRAIN && f.y <= foot() + 14) {
            if (!drop(pile, col)) {
              const side = f.x < at!.x + SEAT.x ? -1 : 1;
              loose.push({ x: left() + (side < 0 ? 0 : PILE_COLUMNS * COLUMN), y: foot(), vx: side * (12 + Math.random() * 16), vy: 0, age: 0, r: 1.4 });
            }
            return false;
          }
          /* The pointer moved out from under it: it falls a little way and melts. */
          return f.age < 1.3;
        });
      }

      for (const f of falling) flake(f.x, f.y, 1.4, Math.min(1, f.age * 5) * Math.min(1, (1.3 - f.age) * 3));
      loose = loose.filter((g) => {
        g.age += dt;
        g.vy += GRAVITY * dt;
        g.vx *= 1 - dt * 1.4;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        return g.age < 0.95;
      });
      for (const g of loose) flake(g.x, g.y, g.r, Math.min(1, (0.95 - g.age) * 2.4));
      heap();
      ctx.globalAlpha = 1;

      /* Nothing in the air and nowhere to land: stop until the pointer is back. */
      const idle = falling.length === 0 && loose.length === 0 && (!at || (over && pileSize(pile) === 0));
      frame = idle ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      if (!at) before = { x: event.clientX, y: event.clientY };
      at = { x: event.clientX, y: event.clientY };
      over = event.target instanceof Element && event.target.closest(CONTROLS) !== null;
      wake();
    };
    const onDown = () => {
      letGo(Infinity, 160);
      wake();
    };
    const onLeave = () => {
      letGo(Infinity, 20);
      at = null;
      falling = [];
      wake();
    };

    size();
    dye();
    const themed = new MutationObserver(dye);
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', dye);
    window.addEventListener('resize', size);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerover', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      themed.disconnect();
      scheme.removeEventListener('change', dye);
      window.removeEventListener('resize', size);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerover', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [winter]);

  if (!winter) return null;
  return <canvas ref={canvas} aria-hidden data-snow-cursor className="winter-snow pointer-events-none fixed inset-0 z-[45] size-full print:hidden" />;
}
