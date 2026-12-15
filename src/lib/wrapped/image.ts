import 'server-only';

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ImageResponse } from 'next/og';

import { deckFor, renderCard, SHARE_CARD, type ShareTone } from '@/features/wrapped/cards/deck';
import { SHEET, type Kit } from '@/features/wrapped/cards/kit';

import { keep } from './cache';
import type { WrappedAgent } from './data';

/**
 * The faces the cards are set in, for the image renderer.
 *
 * The site's two families are variable and shipped as woff2, and the
 * renderer reads neither: it wants one static cut per weight, as ttf. The
 * files under `app/fonts/static` are those cuts, instanced from the same
 * two variable fonts, so a saved card is set in the type the page is.
 *
 * Read once and kept: four small files, and every card needs all of them.
 */

const CUTS = [
  { file: 'instrument-sans-400.ttf', name: 'Instrument Sans', weight: 400 },
  { file: 'instrument-sans-600.ttf', name: 'Instrument Sans', weight: 600 },
  { file: 'instrument-sans-display.ttf', name: 'Instrument Display', weight: 700 },
  { file: 'jetbrains-mono-500.ttf', name: 'JetBrains Mono', weight: 500 },
] as const;

type ImageFont = { name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: 'normal' };

let loaded: Promise<ImageFont[]> | null = null;

export function cardFonts(): Promise<ImageFont[]> {
  loaded ??= Promise.all(
    CUTS.map(async ({ file, name, weight }) => {
      const bytes = await readFile(join(process.cwd(), 'src/app/fonts/static', file));
      return { name, weight, style: 'normal' as const, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
    }),
  ).catch((error) => {
    /* A failed read must not be remembered, or one bad moment costs every later image its type. */
    loaded = null;
    throw error;
  });
  return loaded;
}

/** The kit an image is drawn with: the cuts above by name, and figures printed rather than counted up. */
export const IMAGE_KIT: Kit = {
  ui: { fontFamily: 'Instrument Sans', fontWeight: 400 },
  display: { fontFamily: 'Instrument Display', fontWeight: 700 },
  mono: { fontFamily: 'JetBrains Mono', fontWeight: 500 },
  num: (value) => value.toLocaleString('en-US'),
};

/** As long as the figures a card is drawn from are served, so a card and its page never disagree for longer than that. */
export const IMAGE_TTL_MS = 10 * 60_000;
const drawn = keep<Uint8Array<ArrayBuffer>>(400, { stale: true });

/**
 * One card as PNG bytes, or null when the agent's year has no such card.
 *
 * Drawing is the dearest thing these pages do and it holds the CPU while it
 * runs, so a card is drawn once and kept: the page, the picker, a link's
 * preview and a group chat all get the same bytes.
 */
export async function cardPng(agent: WrappedAgent, key: string, ground: ShareTone): Promise<Uint8Array<ArrayBuffer> | null> {
  const deck = deckFor(agent);
  const index = deck.findIndex((card) => card.key === key);
  if (index < 0) return null;
  /* Only the year card takes a ground, so the others share one entry whatever was asked for. */
  const tone = key === SHARE_CARD ? ground : '';
  return drawn(`${agent.chainId}/${agent.tokenId}/${key}/${tone}`, IMAGE_TTL_MS, async () => {
    const image = new ImageResponse(renderCard(agent, deck, index, IMAGE_KIT, ground), { ...SHEET, fonts: await cardFonts() });
    return new Uint8Array(await image.arrayBuffer());
  });
}
