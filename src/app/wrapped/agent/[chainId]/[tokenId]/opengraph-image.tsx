import { ImageResponse } from 'next/og';

import { wrappedFor, YEAR_LABEL } from '@/lib/wrapped/data';

/**
 * The card a share actually travels as.
 *
 * The page is how somebody gets one of these; this is the part that ends up
 * in a timeline, so it carries the agent, one figure, the label and the
 * provenance — and nothing about a person. Whatever is on here is what is
 * being published.
 *
 * The field behind it is the same idea as the page's: one cell per call,
 * lit where the agent answered. Drawn with elements rather than a canvas
 * because this renders through Satori, so the cells are capped in number
 * and the caption says what one cell is worth whenever they are.
 */
export const runtime = 'nodejs';
export const alt = `A year on Pokter`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const BAND = '#111214';
const INK = '#eeece5';
const INK_2 = '#a8a69e';
const SIGNAL = '#f0b90b';
const RULE = '#2b2c30';

/** Satori lays out every cell, so a very busy agent is drawn at a scale rather than one by one. */
const MAX_CELLS = 760;

export default async function Image({ params }: { params: Promise<{ chainId: string; tokenId: string }> }) {
  const { chainId, tokenId } = await params;
  const agent = await wrappedFor(Number(chainId), tokenId).catch(() => null);

  const probes = agent?.probes ?? 0;
  const answered = agent?.answered ?? 0;
  const per = probes > MAX_CELLS ? Math.ceil(probes / MAX_CELLS) : 1;
  const cells = Math.min(probes, MAX_CELLS);
  const litCells = Math.round((answered / Math.max(1, probes)) * cells);
  /* Sized to the count so the field fills the card, as it does on the page: a block of squares in one corner reads as an ornament. */
  const columns = Math.max(1, Math.ceil(Math.sqrt((Math.max(cells, 1) * size.width) / size.height)));
  const cell = Math.max(6, Math.min(size.width / columns, size.height / Math.ceil(Math.max(cells, 1) / columns)));

  const headline = agent ? (probes > 0 ? answered.toLocaleString('en-US') : String(agent.jobs.delivered)) : '—';
  const under = agent
    ? probes > 0
      ? `of ${probes.toLocaleString('en-US')} calls answered`
      : 'jobs delivered'
    : 'not measured';

  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', flexDirection: 'column', backgroundColor: BAND, color: INK, position: 'relative' }}>
        {/* the record, behind everything */}
        <div style={{ display: 'flex', position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexWrap: 'wrap', alignContent: 'flex-start' }}>
          {Array.from({ length: cells }, (_, i) => (
            <div
              key={i}
              style={{
                width: cell - 3,
                height: cell - 3,
                margin: 1.5,
                backgroundColor: i < litCells ? SIGNAL : INK,
                opacity: i < litCells ? 0.17 : 0.05,
              }}
            />
          ))}
        </div>
        {/* dimmed where the words sit */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            backgroundImage: `radial-gradient(120% 90% at 22% 70%, ${BAND} 18%, rgba(17,18,20,0.88) 48%, rgba(17,18,20,0.25) 85%)`,
          }}
        />

        <div style={{ display: 'flex', position: 'relative', flexDirection: 'column', justifyContent: 'space-between', height: '100%', padding: 58 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ display: 'flex', width: 22, height: 22, backgroundColor: SIGNAL, borderRadius: 5 }} />
            <div style={{ display: 'flex', marginLeft: 12, fontSize: 25, fontWeight: 700, letterSpacing: -0.6 }}>Pokter</div>
            <div style={{ display: 'flex', marginLeft: 18, fontSize: 19, color: INK_2 }}>{YEAR_LABEL} in review</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 27, color: INK_2, marginBottom: 6 }}>{agent?.name ?? 'Agent'}</div>
            <div style={{ display: 'flex', alignItems: 'baseline' }}>
              <div style={{ display: 'flex', fontSize: 158, fontWeight: 700, letterSpacing: -7, color: SIGNAL, lineHeight: 1 }}>{headline}</div>
              <div style={{ display: 'flex', fontSize: 31, color: INK, marginLeft: 22 }}>{under}</div>
            </div>
            {agent && (
              <div style={{ display: 'flex', alignItems: 'center', marginTop: 26 }}>
                <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, letterSpacing: 1.4, backgroundColor: SIGNAL, color: '#16171a', padding: '10px 18px', borderRadius: 999 }}>
                  {agent.label}
                </div>
                {agent.badges.slice(0, 2).map((badge) => (
                  <div key={badge} style={{ display: 'flex', fontSize: 19, color: INK_2, border: `1px solid ${RULE}`, padding: '9px 15px', borderRadius: 999, marginLeft: 11 }}>
                    {badge}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', fontSize: 18, color: INK_2 }}>
            <div style={{ display: 'flex' }}>pokter-measured</div>
            <div style={{ display: 'flex', marginLeft: 16 }}>·</div>
            <div style={{ display: 'flex', marginLeft: 16 }}>
              {per > 1 ? `one square is ${per} calls` : 'one square is one call'}
            </div>
            <div style={{ display: 'flex', marginLeft: 16 }}>·</div>
            <div style={{ display: 'flex', marginLeft: 16 }}>our record starts 30 August 2026</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
