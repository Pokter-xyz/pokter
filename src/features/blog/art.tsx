import type { BlogPost } from '@/lib/blog/catalogue';
import { BUYERS_2026 } from '@/lib/blog/buyers-2026';
import { INK, PAPER, SIGNAL } from '@/lib/og/card';
import { coinFace } from '@/ui/Coin';

/*
 * A picture for each post, drawn once and used twice: on the site, and on
 * the card a shared link shows. Its colours are fixed, like any picture's,
 * so it looks the same on a light page, a dark one and in somebody's feed.
 *
 * Every function here returns plain SVG elements and is called rather than
 * rendered, because the card renderer does not run components inside an SVG.
 */

export const ART = { width: 600, height: 400 };

/** What a picture stands on, and the ink that reads on it. */
export const GROUND: Record<BlogPost['slug'], { back: string; ink: string; quiet: string }> = {
  'pay-with-the-coin-you-have': { back: '#f7e7ad', ink: INK, quiet: '#6b5a1c' },
  'do-buyers-come-back': { back: '#26282d', ink: PAPER, quiet: '#a5a39b' },
  'six-agent-templates': { back: '#dcd8cd', ink: INK, quiet: '#5b5b55' },
};

const COINS: Array<{ symbol: string; x: number; y: number }> = [
  { symbol: 'USDT', x: 92, y: 200 },
  { symbol: 'USDC', x: 214, y: 78 },
  { symbol: 'BNB', x: 386, y: 78 },
  { symbol: '$U', x: 508, y: 200 },
  { symbol: 'USD1', x: 300, y: 338 },
];

/** Five coins, one hire. */
function coins() {
  return (
    <g>
      <g stroke="#c9a53a" strokeWidth="3" strokeDasharray="1 11" strokeLinecap="round" fill="none">
        {COINS.map((c) => <path key={c.symbol} d={`M${c.x} ${c.y}L300 200`} />)}
      </g>
      <rect x="242" y="142" width="116" height="116" rx="26" fill={INK} />
      <path d="M274 201l18 18 36-38" fill="none" stroke={SIGNAL} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      {COINS.map((c, i) => <g key={c.symbol} transform={`translate(${c.x - 42} ${c.y - 42}) scale(2.625)`}>{coinFace(c.symbol, `art-${i}`)}</g>)}
    </g>
  );
}

const ACROSS = 12;

/** One dot for each wallet that hired, and in colour the ones that came back. */
function wallets() {
  const { wallets: all, cameBack } = BUYERS_2026;
  const step = 44;
  const rows = Math.ceil(all / ACROSS);
  const left = (ART.width - (ACROSS - 1) * step) / 2;
  const top = (ART.height - (rows - 1) * step) / 2;
  /* 31 shares no factor with the number of wallets, so this picks each once and spreads them out. */
  const back = new Set(Array.from({ length: cameBack }, (_, i) => (i * 31 + 9) % all));
  return (
    <g>
      {Array.from({ length: all }, (_, i) => (
        <circle key={i} cx={left + (i % ACROSS) * step} cy={top + Math.floor(i / ACROSS) * step} r={back.has(i) ? 15 : 10} fill={back.has(i) ? SIGNAL : '#55575e'} />
      ))}
    </g>
  );
}

/** The icons the templates carry in their repository, in a 980 by 980 box. */
export const TEMPLATE_GLYPHS: Record<string, string> = {
  starter: 'M490 270V710M270 490H710',
  'health-factor': 'M210 640A290 290 0 1 1 770 640M490 560L640 400',
  yield: 'M250 700V580M490 700V430M730 700V280',
  liquidity: 'M330 290H240V690H330M650 290H740V690H650M460 490H520',
  'grid-trading': 'M250 650L410 330L570 650L730 330',
  'token-safety': 'M220 490a270 270 0 1 0 540 0a270 270 0 1 0 -540 0M375 500L458 583L615 415',
};

/** One template's icon: a dark tile with its sign on it. */
export function templateIcon(id: string) {
  return (
    <g>
      <rect width="980" height="980" rx="214" fill={INK} />
      <path d={TEMPLATE_GLYPHS[id]} fill="none" stroke={SIGNAL} strokeWidth="62" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

function templates() {
  const size = 128;
  const gap = 26;
  const left = (ART.width - 3 * size - 2 * gap) / 2;
  const top = (ART.height - 2 * size - gap) / 2;
  return (
    <g>
      {Object.keys(TEMPLATE_GLYPHS).map((id, i) => (
        <g key={id} transform={`translate(${left + (i % 3) * (size + gap)} ${top + Math.floor(i / 3) * (size + gap)}) scale(${size / 980})`}>{templateIcon(id)}</g>
      ))}
    </g>
  );
}

const DRAWN: Record<BlogPost['slug'], () => React.ReactElement> = {
  'pay-with-the-coin-you-have': coins,
  'do-buyers-come-back': wallets,
  'six-agent-templates': templates,
};

/** The drawing alone, `width` pixels wide, on no ground of its own. */
export function drawPost(slug: BlogPost['slug'], width: number) {
  return (
    <svg viewBox={`0 0 ${ART.width} ${ART.height}`} width={width} height={(width * ART.height) / ART.width}>
      {DRAWN[slug]()}
    </svg>
  );
}
