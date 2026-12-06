'use client';

import { useEffect, useRef } from 'react';

/**
 * The year's calls, as the page's background.
 *
 * One cell per call Pokter made to this agent: lit in the signal colour
 * when it answered, left dark when it did not. The field ignites in the
 * order the calls were made, so what moves behind the cards is the record
 * itself rather than decoration — the same reason the landing's motion was
 * taken out, read the other way round. There is nothing here pretending to
 * measure; it is the measurement.
 *
 * Canvas rather than elements: a thousand animated nodes is a thousand
 * things for the compositor, and this runs behind text that has to stay
 * readable. It draws only while igniting and after a resize, then stops.
 *
 * Under reduced motion the field is drawn once, already lit.
 */
export function CallField({ answered, missed, seed = 0 }: { answered: number; missed: number; seed?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const context = node.getContext('2d');
    if (!context) return;

    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const total = Math.max(1, answered + missed);
    /* Which cells missed, spread deterministically so the same agent draws the same field twice. */
    const miss = new Set<number>();
    for (let i = 0, step = missed > 0 ? total / missed : 0; i < missed; i += 1) {
      miss.add(Math.floor(i * step + (seed % Math.max(1, Math.floor(step || 1)))) % total);
    }

    let raf = 0;
    let started = 0;
    let cols = 0;
    let rows = 0;
    let size = 0;
    let padX = 0;
    let padY = 0;

    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = node.clientWidth;
      const h = node.clientHeight;
      node.width = Math.floor(w * dpr);
      node.height = Math.floor(h * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      /* A square-ish grid that fills the viewport whatever the count. */
      cols = Math.max(1, Math.ceil(Math.sqrt((total * w) / Math.max(1, h))));
      rows = Math.ceil(total / cols);
      /* Capped so a handful of calls does not draw a few enormous slabs; above
       * a hundred or so the cap never binds and the field fills the frame. */
      size = Math.min(w / cols, h / rows, 38);
      padX = (w - cols * size) / 2;
      padY = (h - rows * size) / 2;
      if (padY < 0) padY = 0;
    };

    const draw = (progress: number) => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      context.clearRect(0, 0, w, h);
      const lit = Math.floor(total * progress);
      const gap = Math.max(1, size * 0.18);
      const box = Math.max(1, size - gap);

      for (let i = 0; i < total; i += 1) {
        const on = i < lit;
        const answeredCell = !miss.has(i);
        /*
         * The newest few burn brighter, so the eye follows the edge of the
         * sweep, and what is already lit stays legible: the field is the
         * record, not a texture, and a record nobody can read is decoration.
         */
        const edge = on ? Math.max(0, 1 - (lit - i) / 70) : 0;
        context.fillStyle = answeredCell
          ? `rgba(240, 185, 11, ${on ? 0.14 + edge * 0.5 : 0.03})`
          : `rgba(238, 236, 229, ${on ? 0.09 : 0.02})`;
        context.fillRect(padX + (i % cols) * size, padY + Math.floor(i / cols) * size, box, box);
      }
    };

    const frame = (now: number) => {
      if (!started) started = now;
      const progress = Math.min(1, (now - started) / 2600);
      draw(progress);
      if (progress < 1) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      layout();
      cancelAnimationFrame(raf);
      if (still) {
        draw(1);
        return;
      }
      started = 0;
      raf = requestAnimationFrame(frame);
    };

    start();
    const observer = new ResizeObserver(start);
    observer.observe(node);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [answered, missed, seed]);

  return <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 size-full" />;
}
