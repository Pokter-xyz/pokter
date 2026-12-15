import type { CSSProperties, ReactNode } from 'react';

import { Mark } from '@/lib/og/card';
import type { WrappedAgent } from '@/lib/wrapped/data';
import { recordStart } from '@/lib/wrapped/shape';

/**
 * What every card is drawn with.
 *
 * A card is drawn twice from one description: in the page, scaled to the
 * screen, and by the image route, as the PNG somebody saves and posts. Two
 * drawings of the same card are two things to keep in step, so there is
 * only one — which sets the rules for everything under this folder:
 *
 *   - fixed pixels, on a 1080 by 1350 sheet;
 *   - inline styles only, and flex only, because the image renderer reads
 *     nothing else;
 *   - every element that holds more than one child says `display: flex`.
 *
 * The two drawings differ only in what a `Kit` carries: the names the fonts
 * go by, and whether a figure counts up or is simply printed.
 */

export const SHEET = { width: 1080, height: 1350 };
/** The landscape image a link to a year unfurls as. */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
export const PAD = 72;
export const INNER = SHEET.width - PAD * 2;

export interface Kit {
  ui: CSSProperties;
  /** The condensed cut, for figures and the words set as large as figures. */
  display: CSSProperties;
  mono: CSSProperties;
  num: (value: number) => ReactNode;
}

/**
 * The grounds a card can sit on. Each carries the ink that belongs on it,
 * for the reason the five hiring steps do: a card whose text colour is
 * chosen somewhere else is a contrast bug waiting for a palette change.
 * The colours are the site's own — the band, the paper, the signal, and
 * three of the step fills.
 */
export interface Tone {
  ground: string;
  ink: string;
  soft: string;
  /** The one colour a card spends on the figure that matters. */
  accent: string;
  rule: string;
  /** The proof tile in the mark, which must not vanish into a signal ground. */
  tile: string;
}

const SIGNAL = '#f0b90b';

export const TONES = {
  band: { ground: '#111214', ink: '#eeece5', soft: '#a8a69e', accent: SIGNAL, rule: 'rgba(238,236,229,0.16)', tile: SIGNAL },
  signal: { ground: SIGNAL, ink: '#16171a', soft: 'rgba(22,23,26,0.72)', accent: '#16171a', rule: 'rgba(22,23,26,0.22)', tile: '#f3f1eb' },
  paper: { ground: '#f3f1eb', ink: '#16171a', soft: '#55565a', accent: '#16171a', rule: 'rgba(22,23,26,0.16)', tile: SIGNAL },
  sky: { ground: '#cdd7e0', ink: '#16171a', soft: '#444a52', accent: '#16171a', rule: 'rgba(22,23,26,0.18)', tile: SIGNAL },
  teal: { ground: '#125c55', ink: '#f1f6f5', soft: 'rgba(241,246,245,0.74)', accent: SIGNAL, rule: 'rgba(241,246,245,0.2)', tile: SIGNAL },
  indigo: { ground: '#2a3a6c', ink: '#eef1f8', soft: 'rgba(238,241,248,0.74)', accent: SIGNAL, rule: 'rgba(238,241,248,0.2)', tile: SIGNAL },
  rust: { ground: '#7c4118', ink: '#f8efe6', soft: 'rgba(248,239,230,0.76)', accent: '#f7d77a', rule: 'rgba(248,239,230,0.22)', tile: SIGNAL },
} satisfies Record<string, Tone>;

export type ToneName = keyof typeof TONES;

type Box = { s?: CSSProperties; className?: string; children?: ReactNode };

/** The image renderer parses every key it is given, and fails on one whose value is undefined. */
function defined(style: CSSProperties): CSSProperties {
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as CSSProperties;
}

export const Col = ({ s, className, children }: Box) => (
  <div className={className} style={defined({ display: 'flex', flexDirection: 'column', ...s })}>
    {children}
  </div>
);

export const Row = ({ s, className, children }: Box) => (
  <div className={className} style={defined({ display: 'flex', flexDirection: 'row', ...s })}>
    {children}
  </div>
);

/** A drawn square or bar: no children, only a shape. */
export const Shape = ({ s, className }: Omit<Box, 'children'>) => <div className={className} style={defined({ display: 'flex', ...s })} />;

/** One run of text. Its own element every time, so a figure and its unit never share a node. */
export const T = Row;

export const fmt = (n: number) => n.toLocaleString('en-US');

/** Names come from a registry anybody can write to, and a card has one line for one. */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The largest size at which `chars` of the condensed cut fit `width`. */
export function fit(chars: number, width: number, max: number, perChar = 0.46): number {
  return Math.floor(Math.min(max, width / (Math.max(1, chars) * perChar)));
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export interface FrameProps {
  agent: WrappedAgent;
  kit: Kit;
  tone: Tone;
  /** `03 / 09`, so a card seen alone says it came from a set. */
  place: string;
  provenance: string;
  children: ReactNode;
}

/**
 * The sheet itself: the mark, where the card sits in the set, and along the
 * bottom whose year this is, how the figure was come by, and when the
 * record began. The last three travel with every image, because a figure
 * that arrives without its window is a figure that gets quoted wrongly.
 */
export function Frame({ agent, kit, tone, place, provenance, children }: FrameProps) {
  return (
    <Col s={{ position: 'relative', width: SHEET.width, height: SHEET.height, padding: PAD, backgroundColor: tone.ground, color: tone.ink, overflow: 'hidden', ...kit.ui }}>
      <Row s={{ alignItems: 'center', justifyContent: 'space-between', height: 48 }}>
        <Row s={{ alignItems: 'center' }}>
          <FestiveMark size={44} ink={tone.ink} tile={tone.tile} />
          <T s={{ marginLeft: 14, fontSize: 34, fontWeight: 600, letterSpacing: -1 }}>Pokter</T>
        </Row>
        <Row s={{ alignItems: 'center', ...kit.mono, fontSize: 22, letterSpacing: 1.6, color: tone.soft }}>
          <T>WRAPPED 2026</T>
          <T s={{ marginLeft: 18, padding: '7px 14px', border: `2px solid ${tone.rule}`, borderRadius: 999, color: tone.ink }}>{place}</T>
        </Row>
      </Row>

      <Col s={{ flex: 1, minHeight: 0, paddingTop: 44, paddingBottom: 40 }}>{children}</Col>

      <Row s={{ alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: 26, borderTop: `2px solid ${tone.rule}` }}>
        <Col>
          <T s={{ fontSize: 30, fontWeight: 600, letterSpacing: -0.6 }}>{clip(agent.name, 30)}</T>
          <T s={{ marginTop: 8, ...kit.mono, fontSize: 20, letterSpacing: 0.4, color: tone.soft }}>
            {`${agent.chainId}/${agent.tokenId} · ${agent.chainId === 97 ? 'BNB testnet' : 'BNB Chain'}`}
          </T>
        </Col>
        <Col s={{ alignItems: 'flex-end' }}>
          <T s={{ ...kit.mono, fontSize: 20, letterSpacing: 0.4 }}>{provenance}</T>
          <T s={{ marginTop: 8, ...kit.mono, fontSize: 20, letterSpacing: 0.4, color: tone.soft }}>{`record from ${shortDate(recordStart(agent.chainId))} · pokter.xyz/wrapped`}</T>
        </Col>
      </Row>
    </Col>
  );
}

/**
 * The mark in a Santa hat. Wrapped is a December page and nothing else on
 * the site is, so the hat is worn here and the mark itself is left alone.
 */
export function FestiveMark({ size, ink, tile }: { size: number; ink: string; tile?: string }) {
  const hat = size * 0.86;
  return (
    <Row s={{ position: 'relative', width: size, height: size }}>
      <Mark size={size} ink={ink} tile={tile} />
      <svg width={hat} height={hat * 0.8} viewBox="0 0 50 40" style={{ position: 'absolute', left: -size * 0.3, top: -size * 0.4, transform: 'rotate(-16deg)' }}>
        <path d="M7 30 Q12 5 31 5 Q43 6 45 22 L38 21 Q35 13 28 14 Q25 21 31 30 Z" fill="#c8372d" />
        <rect x="3" y="27" width="31" height="10" rx="5" fill="#f3f1eb" />
        <circle cx="43" cy="23" r="5.5" fill="#f3f1eb" />
      </svg>
    </Row>
  );
}

/* The three sizes of sentence a card is written in. */

export const Lede = ({ tone, children, s }: { tone: Tone; children: ReactNode; s?: CSSProperties }) => (
  <T className="wr-in wr-in-1" s={{ fontSize: 46, lineHeight: 1.22, letterSpacing: -1, color: tone.soft, ...s }}>
    {children}
  </T>
);

export const Say = ({ children, s }: { children: ReactNode; s?: CSSProperties }) => (
  <T className="wr-in wr-in-3" s={{ fontSize: 40, lineHeight: 1.25, letterSpacing: -0.8, ...s }}>
    {children}
  </T>
);

export const Fine = ({ tone, kit, children, s }: { tone: Tone; kit: Kit; children: ReactNode; s?: CSSProperties }) => (
  <T className="wr-in wr-in-4" s={{ ...kit.mono, fontSize: 21, lineHeight: 1.45, letterSpacing: 0.2, color: tone.soft, ...s }}>
    {children}
  </T>
);

/** The figure a card is about, with its unit set smaller on the same baseline. */
export function Figure({ kit, color, value, unit, size = 300 }: { kit: Kit; color: string; value: ReactNode; unit?: string; size?: number }) {
  return (
    <Row className="wr-in wr-in-2" s={{ alignItems: 'baseline', color }}>
      <T s={{ ...kit.display, fontSize: size, lineHeight: 0.86, letterSpacing: -size * 0.035 }}>{value}</T>
      {unit ? <T s={{ ...kit.display, marginLeft: size * 0.07, fontSize: size * 0.34, lineHeight: 1, letterSpacing: -size * 0.008 }}>{unit}</T> : null}
    </Row>
  );
}

/** A key under a drawing: a swatch and what it stands for. */
export function Legend({ kit, tone, items }: { kit: Kit; tone: Tone; items: Array<{ color: string; label: string; outline?: boolean }> }) {
  return (
    <Row className="wr-in wr-in-5" s={{ flexWrap: 'wrap', ...kit.mono, fontSize: 20, letterSpacing: 0.3, color: tone.soft }}>
      {items.map((item) => (
        <Row key={item.label} s={{ alignItems: 'center', marginRight: 30, marginTop: 6 }}>
          <Shape s={{ width: 18, height: 18, borderRadius: 4, backgroundColor: item.outline ? 'transparent' : item.color, border: item.outline ? `2px solid ${item.color}` : undefined }} />
          <T s={{ marginLeft: 10 }}>{item.label}</T>
        </Row>
      ))}
    </Row>
  );
}
