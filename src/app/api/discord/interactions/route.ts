import { after } from 'next/server';

import { DISCORD_INSTRUCTIONS, planInteraction, signedByDiscord } from '@/lib/discord/interactions';
import { webScoutAnswer } from '@/lib/scout/web-answer';

export const dynamic = 'force-dynamic';
/* The reply to Discord goes at once; the answer that follows has the model's 5.5 seconds behind registry reads and a catalogue search. */
export const maxDuration = 30;

const BODY_LIMIT = 16_384;

/**
 * Discord's side of the `/scout` command.
 *
 * Only a request Discord signed with this application's key is read, so the
 * route needs no secret of its own: the public key is enough to check, and
 * the answer is written back with the token each command carries. Nothing
 * about a question is stored or logged; the rate-limit counter is keyed by
 * the asker's Discord id and cleared within the hour.
 */
export async function POST(request: Request): Promise<Response> {
  const publicKey = process.env.DISCORD_PUBLIC_KEY;
  if (!publicKey) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (Number(request.headers.get('content-length') ?? '0') > BODY_LIMIT) return Response.json({ error: 'Too large' }, { status: 413 });
  const body = await request.text();
  if (body.length > BODY_LIMIT) return Response.json({ error: 'Too large' }, { status: 413 });
  if (!signedByDiscord(publicKey, request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'), body)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let interaction: unknown;
  try {
    interaction = JSON.parse(body);
  } catch {
    return Response.json({ error: 'Invalid interaction' }, { status: 400 });
  }
  const { response, followUp } = planInteraction(interaction, {
    guildId: process.env.DISCORD_GUILD_ID || null,
    answer: (question, clientKey) => webScoutAnswer(question, clientKey, DISCORD_INSTRUCTIONS),
  });
  if (followUp) after(() => followUp().catch(() => { /* The asker sees Discord's own "did not respond"; there is nobody else to tell. */ }));
  return Response.json(response);
}
