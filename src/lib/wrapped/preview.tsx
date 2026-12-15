import 'server-only';

import { ImageResponse } from 'next/og';

import { deckFor, SHARE_CARD, type ShareTone } from '@/features/wrapped/cards/deck';
import { fit, fmt, FestiveMark, PREVIEW_SIZE, TONES } from '@/features/wrapped/cards/kit';

import type { WrappedAgent } from './data';
import { keep } from './cache';
import { cardFonts, cardPng, IMAGE_TTL_MS } from './image';

const previews = keep<Uint8Array<ArrayBuffer>>(200, { stale: true });

/**
 * What a link to somebody's year unfurls as.
 *
 * The cards are the thing being shared, so the preview is the cards: two of
 * the agent's own, drawn from the same description as the page and the
 * saved images, beside its name and the one figure the whole set rests on —
 * all of it on the solid ground the sharer chose, so a post in a timeline
 * reads as a coloured card and not as a dark screenshot.
 *
 * Whatever is on here is what is being published, so it carries the agent,
 * the figure, and nothing about a person.
 */
/** The picker's own preview: the question it asks, beside the cards of the agent it shows as its example. */
export function pickerPreviewPng(example: WrappedAgent): Promise<Uint8Array<ArrayBuffer>> {
  return previews('picker', IMAGE_TTL_MS, async () => new Uint8Array(await (await draw(example, 'teal', true)).arrayBuffer()));
}

export function previewPng(agent: WrappedAgent, ground: ShareTone): Promise<Uint8Array<ArrayBuffer>> {
  return previews(`${agent.chainId}/${agent.tokenId}/${ground}`, IMAGE_TTL_MS, async () => new Uint8Array(await (await draw(agent, ground)).arrayBuffer()));
}

async function draw(agent: WrappedAgent, ground: ShareTone, picker = false): Promise<ImageResponse> {
  const fonts = await cardFonts();
  const tone = TONES[ground];
  const deck = deckFor(agent);
  const name = agent.name.length > 22 ? `${agent.name.slice(0, 21).trimEnd()}…` : agent.name;

  /*
   * Each card is drawn to its own image first and placed as a picture. The
   * renderer clips a scaled element by its unscaled box, so a card scaled in
   * place loses most of its face.
   */
  const drawn = async (key: string, recolour?: ShareTone) => {
    const png = await cardPng(agent, key, recolour ?? ground);
    return `data:image/png;base64,${Buffer.from(png!).toString('base64')}`;
  };
  /* The yellow card leads, except on the yellow ground, where it would vanish and the year card leads instead. */
  const [back, front] = await Promise.all([
    drawn(agent.probes > 0 ? 'calls' : 'open'),
    ground === 'signal' ? drawn(SHARE_CARD, 'band') : drawn('label'),
  ]);
  const placed = (src: string, left: number, top: number, turn: number) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into an image, where there is no reader to describe it to
    <img src={src} width={432} height={540} style={{ position: 'absolute', left, top, borderRadius: 20, transform: `rotate(${turn}deg)`, boxShadow: '0 30px 70px rgba(0,0,0,0.45)' }} />
  );

  return new ImageResponse(
    (
      <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', backgroundColor: tone.ground, color: tone.ink, fontFamily: 'Instrument Sans' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 610, height: '100%', padding: '56px 0 56px 60px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <FestiveMark size={38} ink={tone.ink} tile={tone.tile} />
            <div style={{ display: 'flex', marginLeft: 12, fontSize: 30, fontWeight: 600, letterSpacing: -0.8 }}>Pokter</div>
            <div style={{ display: 'flex', marginLeft: 18, padding: '6px 14px', border: `2px solid ${tone.rule}`, borderRadius: 999, fontFamily: 'JetBrains Mono', fontSize: 17, letterSpacing: 1.4, color: tone.soft }}>WRAPPED 2026</div>
          </div>

          {picker ? (
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'Instrument Display', fontWeight: 700, fontSize: 84, lineHeight: 0.98, letterSpacing: -2.5 }}>
              <div style={{ display: 'flex' }}>What did your</div>
              <div style={{ display: 'flex' }}>
                agent<span style={{ marginLeft: 20, color: tone.accent }}>actually do</span>
              </div>
              <div style={{ display: 'flex' }}>in 2026?</div>
              <div style={{ display: 'flex', marginTop: 22, fontFamily: 'Instrument Sans', fontWeight: 400, fontSize: 27, lineHeight: 1.25, letterSpacing: -0.3, color: tone.soft }}>We called every agent we list, on a schedule. Get its year back as cards.</div>
            </div>
          ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontFamily: 'Instrument Display', fontWeight: 700, fontSize: fit(name.length, 540, 86), lineHeight: 1.05, letterSpacing: -2, whiteSpace: 'nowrap' }}>{name}</div>
              {agent.probes > 0 ? (
                <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 10 }}>
                  <div style={{ display: 'flex', fontFamily: 'Instrument Display', fontWeight: 700, fontSize: 150, lineHeight: 0.95, letterSpacing: -5, color: tone.accent }}>{fmt(agent.answered)}</div>
                  <div style={{ display: 'flex', marginLeft: 18, fontSize: 30 }}>{`of ${fmt(agent.probes)} calls answered`}</div>
                </div>
              ) : (
                <div style={{ display: 'flex', marginTop: 14, fontSize: 34, color: tone.soft }}>{`${fmt(agent.jobs.delivered)} jobs delivered. No calls on the record.`}</div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', fontFamily: 'JetBrains Mono', fontSize: 17, letterSpacing: 0.4, color: tone.soft }}>{picker ? 'find your agent · pokter.xyz/wrapped' : `pokter-measured · ${deck.length} cards · pokter.xyz/wrapped`}</div>
        </div>

        {placed(back, 640, 40, -8)}
        {placed(front, 722, 52, 5)}
      </div>
    ),
    { ...PREVIEW_SIZE, fonts },
  );
}
