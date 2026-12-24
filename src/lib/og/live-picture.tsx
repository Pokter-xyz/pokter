import { ImageResponse } from 'next/og';
import type { ReactElement } from 'react';

import { contentType, size } from '@/lib/og/card';
import type { PictureFacts } from '@/lib/og/facts';
import { keep } from '@/lib/wrapped/cache';

/**
 * A share picture whose figures come from the running site.
 *
 * Drawn when it is asked for and never during the build: the build has no
 * catalogue and no job index, so a picture made there went out without its
 * figures after every release, and feeds kept that copy.
 *
 * One drawing serves everyone who asks within the window, since drawing uses
 * the one CPU that answers every page. A picture without its figures is
 * handed over but not kept, so the next ask tries again.
 */

const KEEP_FOR = 10 * 60_000;
/** A link crawler gives up after a few seconds, and remembers that it did. */
const WAIT_FOR_FIGURES = 3_000;

class WithoutFigures extends Error {
  constructor(readonly image: ArrayBuffer) {
    super('Drawn without its figures');
  }
}

const remember = keep<ArrayBuffer>(8);

/** `read` answers with its figures, or null when they are late or could not be read. */
export function inTime<T>(read: Promise<T>, waitMs = WAIT_FOR_FIGURES): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  return Promise.race([read.catch(() => null), late]).finally(() => clearTimeout(timer));
}

export async function livePicture(name: string, facts: () => Promise<PictureFacts>, draw: (facts: PictureFacts['facts']) => ReactElement): Promise<Response> {
  const image = await remember(name, KEEP_FOR, async () => {
    const found = await facts();
    const drawn = await new ImageResponse(draw(found.facts), size).arrayBuffer();
    if (!found.figures) throw new WithoutFigures(drawn);
    return drawn;
  }).catch((error: unknown) => {
    if (error instanceof WithoutFigures) return error.image;
    throw error;
  });
  return new Response(image, { headers: { 'content-type': contentType, 'cache-control': 'public, max-age=0, must-revalidate' } });
}
