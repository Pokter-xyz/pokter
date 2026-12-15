import type { ReactElement } from 'react';

import type { WrappedAgent } from '@/lib/wrapped/data';

import { Calls, Cover, First, Label, Paid, Rank, Speed, Streak, Summary, type Face } from './faces';
import { fmt, Frame, TONES, type Kit, type ToneName } from './kit';

/**
 * Which cards an agent has, in the order they are read.
 *
 * A card is left out when its figure was never measured, rather than shown
 * with a zero in it, so a thin agent gets a short set and not an empty one.
 * The page and the image route both build the set here, which is what keeps
 * `03 / 09` on a saved image true to the page it was saved from.
 */

export interface Card {
  key: string;
  /** A few words for the control that moves to it. */
  title: string;
  tone: ToneName;
  provenance: string;
  /** The card's figure is a miss, which is dealt with a lower sound than the rest. */
  miss?: boolean;
  face: Face;
}

/** The card that holds the whole year, and the only one whose ground the visitor chooses. */
export const SHARE_CARD = 'year';

/** The grounds it can be posted on, in the order they are offered. */
export const SHARE_TONES = ['teal', 'signal', 'indigo', 'rust', 'sky', 'paper', 'band'] as const satisfies readonly ToneName[];
export type ShareTone = (typeof SHARE_TONES)[number];
export const DEFAULT_SHARE_TONE: ShareTone = 'teal';

/** A ground named in an address, or the default when the address names none we offer. */
export function shareTone(value: string | null | undefined): ShareTone {
  return SHARE_TONES.find((tone) => tone === value) ?? DEFAULT_SHARE_TONE;
}

export function deckFor(a: WrappedAgent): Card[] {
  const cards: Array<Card | false> = [
    { key: 'open', title: 'Your 2026', tone: 'band', provenance: 'pokter-measured', face: Cover },
    a.probes > 0 && { key: 'calls', title: 'Calls', tone: 'paper', provenance: 'pokter-measured', miss: a.answered * 2 <= a.probes, face: Calls },
    a.beats !== null && { key: 'rank', title: 'Rank', tone: 'indigo', provenance: 'calculated', face: Rank },
    a.firstSeen !== null && { key: 'first', title: 'First call', tone: 'sky', provenance: 'pokter-measured', face: First },
    a.run !== null && { key: 'run', title: 'Longest run', tone: 'teal', provenance: 'pokter-measured', face: Streak },
    a.medianMs !== null && { key: 'speed', title: 'Speed', tone: 'band', provenance: 'pokter-measured', face: Speed },
    { key: 'paid', title: 'Paid work', tone: 'rust', provenance: 'onchain', miss: a.jobs.delivered === 0, face: Paid },
    { key: 'label', title: 'What you are', tone: 'signal', provenance: 'calculated', face: Label },
    { key: 'year', title: 'The year', tone: DEFAULT_SHARE_TONE, provenance: 'pokter-measured · onchain', face: Summary },
  ];
  return cards.filter((card): card is Card => card !== false);
}

export function renderCard(a: WrappedAgent, deck: Card[], index: number, kit: Kit, ground?: ShareTone): ReactElement {
  const card = deck[index]!;
  /* Only the year card takes a chosen ground: the others draw in colours that belong to their own. */
  const tone = TONES[card.key === SHARE_CARD && ground ? ground : card.tone];
  const place = `${String(index + 1).padStart(2, '0')} / ${String(deck.length).padStart(2, '0')}`;
  return (
    <Frame agent={a} kit={kit} tone={tone} place={place} provenance={card.provenance}>
      {card.face({ a, kit, tone })}
    </Frame>
  );
}

/** What a post says beside the image. One fact, whose it is, and Pokter by its handle so the post reaches it. */
export function shareText(a: WrappedAgent): string {
  if (a.probes > 0) return `${a.name} answered ${fmt(a.answered)} of ${fmt(a.probes)} calls on @usepokter in 2026.`;
  return `${a.name} on @usepokter in 2026.`;
}
