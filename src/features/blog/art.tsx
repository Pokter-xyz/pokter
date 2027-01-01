import type { ReactElement } from 'react';

import type { BlogPost } from '@/lib/blog/catalogue';
import { BUYERS_2026 } from '@/lib/blog/buyers-2026';
import { INK, SIGNAL } from '@/lib/og/card';
import { coinFace } from '@/ui/Coin';

/*
 * A picture for each post: one piece of Pokter, drawn plain, on a sheet of
 * paper. Used on the site and on the card a shared link shows.
 *
 * Every function here returns plain SVG elements and is called rather than
 * rendered, because the card renderer does not run components inside an SVG.
 */

export const ART = { width: 600, height: 400 };

export interface Palette {
  /** The paper the drawing is on. */
  sheet: string;
  ink: string;
  /** Hairlines and the faintest marks. */
  line: string;
  /** Marks that stand for words. */
  quiet: string;
  /** A tile on the sheet. */
  tile: string;
  shadow: string;
}

/** The page's own colours, so a picture turns dark with it. */
export const ON_PAGE: Palette = { sheet: 'var(--raised)', ink: 'var(--ink)', line: 'var(--rule)', quiet: 'var(--rule-strong)', tile: 'var(--sunken)', shadow: 'light-dark(#3a2f0a, #000)' };
/** The same in the light theme, for a card, which has no page to take them from. */
export const ON_CARD: Palette = { sheet: '#fbfaf6', ink: INK, line: '#dcd8cd', quiet: '#bfbaad', tile: '#eae7df', shadow: '#3a2f0a' };
export const CARD_GROUND = '#f7e7ad';

/** A sheet of paper and the soft shadow under it. The filter is the same in every picture, so a page holding several can share its id. */
function paper(shape: string, p: Palette) {
  return (
    <g>
      <defs>
        <filter id="blog-sheet-shadow" colorInterpolationFilters="sRGB" x="-20%" y="-20%" width="140%" height="150%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
      </defs>
      <path d={shape} transform="translate(0 12)" fill={p.shadow} opacity="0.16" filter="url(#blog-sheet-shadow)" />
      <path d={shape} fill={p.sheet} />
    </g>
  );
}

function rounded(x: number, y: number, width: number, height: number, r: number) {
  return `M${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height - r}A${r} ${r} 0 0 1 ${x + width - r} ${y + height}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + height - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

/** Numerals drawn as the template signs are, one line each, 62 wide and 92 high. */
const TWO = 'M4 27a27 27 0 0 1 54 0c0 24-54 36-54 65h56';
const ZERO = 'M31 0a27 27 0 0 1 27 27v38a27 27 0 0 1-54 0V27a27 27 0 0 1 27-27Z';
const SIX = 'M46 0C24 12 4 36 4 65a27 27 0 1 0 54 0a27 27 0 0 0-54 0';

/** A page off a wall calendar for 2026, with the months Pokter has existed in colour: September to December. */
function year(p: Palette) {
  const left = 146;
  return (
    <g>
      {paper(rounded(105, 52, 390, 296, 18), p)}
      <path d="M105 112V70a18 18 0 0 1 18-18H477a18 18 0 0 1 18 18V112Z" fill={SIGNAL} />
      {[200, 400].map((x) => <rect key={x} x={x - 6} y="34" width="12" height="40" rx="6" fill={p.ink} />)}
      {[TWO, ZERO, TWO, SIX].map((numeral, i) => (
        <path key={i} d={numeral} transform={`translate(${left + i * 82} 152)`} fill="none" stroke={p.ink} strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {Array.from({ length: 12 }, (_, month) => (
        <rect key={month} x={left + month * 26.5} y="290" width="17" height="17" rx="5" fill={month < 8 ? p.line : SIGNAL} />
      ))}
    </g>
  );
}

const COINS = ['$U', 'USDT', 'BNB', 'USDC', 'USD1'];

/** The hire page's receipt, torn along the bottom, with the coin to pay with chosen at the top. */
function receipt(p: Palette) {
  const [left, right, top, foot] = [165, 435, 34, 350];
  const teeth = 15;
  const tooth = (right - left) / teeth;
  const torn = Array.from({ length: teeth }, () => `l${-tooth / 2} 9l${-tooth / 2} -9`).join('');
  const edge = `M${left} ${foot}V${top + 16}a16 16 0 0 1 16 -16H${right - 16}a16 16 0 0 1 16 16V${foot}${torn}Z`;
  const [from, to] = [left + 28, right - 28];
  const dashes = (y: number) => <path d={`M${from} ${y}H${to}`} stroke={p.quiet} strokeWidth="1.5" strokeDasharray="4 4" />;
  const row = (y: number, label: number, value: number, height: number, fill: string) => (
    <g fill={fill}>
      <rect x={from} y={y} width={label} height={height} rx={height / 2} />
      <rect x={to - value} y={y} width={value} height={height} rx={height / 2} />
    </g>
  );
  return (
    <g>
      {paper(edge, p)}
      {COINS.map((symbol, i) => {
        const x = from + 18 + (i * (to - from - 36)) / (COINS.length - 1);
        return (
          <g key={symbol}>
            {symbol === 'BNB' && <circle cx={x} cy="80" r="22.5" fill="none" stroke={p.ink} strokeWidth="2.5" />}
            <g transform={`translate(${x - 17} 63) scale(1.0625)`}>{coinFace(symbol, `art-${i}`)}</g>
          </g>
        );
      })}
      {dashes(122)}
      {row(144, 52, 74, 8, p.quiet)}
      {row(170, 92, 46, 8, p.quiet)}
      {row(196, 68, 34, 8, p.quiet)}
      {dashes(226)}
      {row(246, 58, 86, 11, p.ink)}
      <rect x={from} y="282" width={to - from} height="42" rx="10" fill={SIGNAL} />
      <path d="M290 303l7 7 14-15" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

const ACROSS = 12;
/** Which dots are in colour: as many as came back, placed by eye. */
const RETURNED = new Set([3, 9, 13, 20, 26, 31, 35, 40, 45, 50, 55, 58, 63, 69, 72, 78]);

/** One dot for each wallet that hired, and in colour the ones that came back. */
function wallets(p: Palette) {
  const step = 31;
  const rows = Math.ceil(BUYERS_2026.wallets / ACROSS);
  const left = (ART.width - (ACROSS - 1) * step) / 2;
  const top = (ART.height - (rows - 1) * step) / 2;
  return (
    <g>
      {paper(rounded(90, 58, 420, 284, 18), p)}
      {Array.from({ length: BUYERS_2026.wallets }, (_, i) => (
        <circle key={i} cx={left + (i % ACROSS) * step} cy={top + Math.floor(i / ACROSS) * step} r={RETURNED.has(i) ? 10.5 : 7} fill={RETURNED.has(i) ? SIGNAL : p.line} />
      ))}
    </g>
  );
}

/** The signs the templates carry in their repository, in a 980 by 980 box. */
const TEMPLATE_SIGNS: Record<string, string> = {
  starter: 'M490 270V710M270 490H710',
  'health-factor': 'M210 640A290 290 0 1 1 770 640M490 560L640 400',
  yield: 'M250 700V580M490 700V430M730 700V280',
  liquidity: 'M330 290H240V690H330M650 290H740V690H650M460 490H520',
  'grid-trading': 'M250 650L410 330L570 650L730 330',
  'token-safety': 'M220 490a270 270 0 1 0 540 0a270 270 0 1 0 -540 0M375 500L458 583L615 415',
};

/** One template's sign on a tile; `chosen` is the tile somebody has picked. */
export function templateIcon(id: string, p: Palette, chosen = false) {
  return (
    <g>
      <rect width="980" height="980" rx="214" fill={chosen ? SIGNAL : p.tile} />
      <path d={TEMPLATE_SIGNS[id]} fill="none" stroke={chosen ? INK : p.ink} strokeWidth="56" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** A window with the six templates in it, one of them picked. */
function templates(p: Palette) {
  const size = 84;
  const gap = 20;
  const left = (ART.width - 3 * size - 2 * gap) / 2;
  return (
    <g>
      {paper(rounded(105, 46, 390, 308, 18), p)}
      {[131, 147, 163].map((x) => <circle key={x} cx={x} cy="68" r="5" fill={p.quiet} />)}
      <path d="M105 90H495" stroke={p.line} strokeWidth="1.5" />
      {Object.keys(TEMPLATE_SIGNS).map((id, i) => (
        <g key={id} transform={`translate(${left + (i % 3) * (size + gap)} ${128 + Math.floor(i / 3) * (size + gap)}) scale(${size / 980})`}>{templateIcon(id, p, i === 0)}</g>
      ))}
    </g>
  );
}

const DRAWN: Record<BlogPost['slug'], (p: Palette) => ReactElement> = {
  'pokter-in-2026': year,
  'pay-with-the-coin-you-have': receipt,
  'do-buyers-come-back': wallets,
  'six-agent-templates': templates,
};

/** The drawing alone, `width` pixels wide, on no ground of its own. */
export function drawPost(slug: BlogPost['slug'], width: number, palette: Palette) {
  return (
    <svg viewBox={`0 0 ${ART.width} ${ART.height}`} width={width} height={(width * ART.height) / ART.width}>
      {DRAWN[slug](palette)}
    </svg>
  );
}
