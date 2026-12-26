/**
 * Scout in Discord: the `/scout` command, from Discord's request to the
 * message posted in the channel.
 *
 * Discord delivers a command as a signed HTTP request and wants a reply
 * within three seconds, which is less time than Scout needs. So the first
 * reply only says an answer is coming, and the answer is written into that
 * same message afterwards, through the interaction's own token.
 *
 * Nothing here reads a store or a key: the caller supplies the public key,
 * the function that answers and the one that sends.
 */

import { createPublicKey, verify } from 'node:crypto';

import { HANDOFF_MARK, MESSAGE_LIMIT, type ScoutAnswer, type ScoutRequest } from '@/lib/scout/web-chat';
import { SUPPORT_EMAIL } from '@/lib/support/contact';
import { holdsWalletSecret } from '@/lib/telegram/scout-routing';

const SITE = 'https://pokter.xyz';
const DISCORD_API = 'https://discord.com/api/v10';

/* Discord's numbers: interaction types, reply types, and the flag for a reply only the asker sees. */
const PING = 1;
const COMMAND = 2;
const PONG = 1;
const MESSAGE = 4;
const DEFERRED_MESSAGE = 5;
const ONLY_THE_ASKER = 64;
const CONTENT_LIMIT = 2000;

export const SCOUT_COMMAND_NAME = 'scout';
const QUESTION_OPTION = 'question';

/** The command as Discord registers it: one question, in a server, never in a private message. */
export const SCOUT_COMMAND = {
  name: SCOUT_COMMAND_NAME,
  type: 1,
  description: 'Ask Scout about an agent on Pokter, or how hiring works.',
  contexts: [0],
  integration_types: [0],
  options: [{
    name: QUESTION_OPTION,
    description: 'An agent’s name, a task you need done, or a question about Pokter.',
    type: 3,
    required: true,
    max_length: MESSAGE_LIMIT,
  }],
};

export const DISCORD_INSTRUCTIONS = `This answer is posted by the /scout command in Pokter's Discord server, where everyone in the channel reads it. Each question stands alone: Scout sees no earlier messages. In Discord Scout cannot see anyone's wallet, jobs, requests or workspace, and cannot contact agents, send messages or take any action.
When the question is about one agent, explain it in plain words a newcomer understands: what its builder says it does (the builder's claim, not verified), what Pokter's checks show and what they do not, its last signed price if any, and what hiring it would involve. Translate terms such as signed price, escrow and testnet the first time they appear.
When the question needs a person rather than Pokter's public evidence and guides (a problem with someone's own job, payment, refund, dispute or account; a bug; a partnership or press question; or a question about Pokter the documentation does not answer), say in one sentence that the Pokter team can help, then end the answer with a final line containing only ${HANDOFF_MARK}. Do not write an email address: the message adds how to reach the team. Never say you have contacted anyone, and never promise when they will reply.
The message shows the links in links_below_answer as buttons under your answer, and no others. When you suggest opening a page, name one of those; when the list is empty, do not mention links, profiles or pages to open.
An empty pokter_evidence means the question did not ask about an agent, so none was looked up: answer from pokter_docs, and if the asker seems to mean an agent, ask for its name or the task they have in mind. Never talk about evidence being retrieved or missing; say plainly what Pokter has or does not have.`;

/* An Ed25519 public key as Node reads one: this fixed header, then the 32 bytes Discord publishes. */
const SPKI_HEADER = Buffer.from('302a300506032b6570032100', 'hex');

/** Whether Discord signed this body at this timestamp. False for anything malformed. */
export function signedByDiscord(publicKeyHex: string, signatureHex: string | null, timestamp: string | null, body: string): boolean {
  if (!signatureHex || !timestamp || !/^[0-9a-f]{64}$/i.test(publicKeyHex) || !/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_HEADER, Buffer.from(publicKeyHex, 'hex')]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}

export type ScoutOutcome = { ok: true; value: ScoutAnswer } | { ok: false; retryAfterSeconds: number };
type DiscordMessage = { content: string; components: unknown[]; allowed_mentions: { parse: [] } };

export type InteractionPlan = {
  /** What Discord is told at once. */
  response: Record<string, unknown>;
  /** The answer, written after the response has gone; null when the response is the whole reply. */
  followUp: (() => Promise<void>) | null;
};

const onlyToAsker = (content: string): InteractionPlan => ({
  response: { type: MESSAGE, data: { content, flags: ONLY_THE_ASKER, allowed_mentions: { parse: [] } } },
  followUp: null,
});

function onPokter(url: string): boolean {
  try {
    return /^(?:www\.)?pokter\.xyz$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Text Pokter did not write, made safe to post under Pokter's name.
 *
 * An agent's description is its builder's, and Discord turns an address
 * into a link and `[words](address)` into a link that hides where it goes.
 * Only Pokter's own addresses stay.
 */
export function withoutOutsideLinks(text: string): string {
  return text
    .replace(/\bhttps?:\/\/[^\s<>)\]]+/gi, (url) => (onPokter(url) ? url : '(link removed)'))
    .replace(/\]\(/g, '] (');
}

/** The question as the message quotes it: one line of code text, which Discord neither formats nor links. */
function quoted(question: string): string {
  const line = question.replace(/[`\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `\`${line.length > 300 ? `${line.slice(0, 299)}…` : line}\``;
}

const minutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));

/** The message that replaces "Scout is thinking": the question, the answer, and Pokter's pages as buttons. */
export function scoutMessage(question: string, outcome: ScoutOutcome | null): DiscordMessage {
  const asked = `**Asked:** ${quoted(question)}`;
  const plain = (text: string): DiscordMessage => ({ content: `${asked}\n\n${text}`, components: [], allowed_mentions: { parse: [] } });
  if (!outcome) return plain(`Scout could not answer just now. Try again in a moment, or look on ${SITE}/discover.`);
  if (!outcome.ok) {
    const wait = minutes(outcome.retryAfterSeconds);
    return plain(`Scout has answered a lot of questions lately. Try again in about ${wait} ${wait === 1 ? 'minute' : 'minutes'}.`);
  }
  const { answer, links, handoff } = outcome.value;
  const team = handoff ? `\n\nThe Pokter team can help: ask in this server, or email ${SUPPORT_EMAIL}.` : '';
  const room = CONTENT_LIMIT - asked.length - team.length - 2;
  const body = withoutOutsideLinks(answer);
  const buttons = links.slice(0, 5).map((link) => ({ type: 2, style: 5, label: link.label.slice(0, 80), url: `${SITE}${link.href}` }));
  return {
    content: `${asked}\n\n${body.length > room ? `${body.slice(0, room - 1)}…` : body}${team}`,
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
    allowed_mentions: { parse: [] },
  };
}

type Interaction = {
  type?: unknown;
  token?: unknown;
  application_id?: unknown;
  guild_id?: unknown;
  member?: { user?: { id?: unknown } };
  user?: { id?: unknown };
  data?: { name?: unknown; options?: unknown };
};

const snowflake = (value: unknown): string | null => (typeof value === 'string' && /^\d{5,25}$/.test(value) ? value : null);

function questionIn(options: unknown): string {
  const option = (Array.isArray(options) ? options : []).find((item) => item && typeof item === 'object' && (item as { name?: unknown }).name === QUESTION_OPTION);
  const value = (option as { value?: unknown } | undefined)?.value;
  return typeof value === 'string' ? value.trim() : '';
}

export type InteractionDeps = {
  /** The one server Scout answers in; null answers wherever the command is installed. */
  guildId: string | null;
  answer: (request: ScoutRequest, clientKey: string) => Promise<ScoutOutcome>;
  send?: typeof fetch;
};

/**
 * What to tell Discord now, and what to do once it has been told.
 *
 * The caller has already checked the signature. A question holding a wallet
 * secret is refused before the public "thinking" message exists, and the
 * refusal does not repeat it.
 */
export function planInteraction(raw: unknown, { guildId, answer, send = fetch }: InteractionDeps): InteractionPlan {
  const interaction = (raw && typeof raw === 'object' ? raw : {}) as Interaction;
  if (interaction.type === PING) return { response: { type: PONG }, followUp: null };
  if (interaction.type !== COMMAND || interaction.data?.name !== SCOUT_COMMAND_NAME) return onlyToAsker('Scout does not know that command. Try /scout with a question.');
  if (guildId && interaction.guild_id !== guildId) return onlyToAsker(`Scout answers in Pokter’s own server and on ${SITE}.`);

  const asker = snowflake(interaction.member?.user?.id) ?? snowflake(interaction.user?.id);
  const application = snowflake(interaction.application_id);
  const token = typeof interaction.token === 'string' && /^[\w.-]{20,400}$/.test(interaction.token) ? interaction.token : null;
  if (!asker || !application || !token) return onlyToAsker('Scout could not read that command. Try it again.');

  const question = questionIn(interaction.data?.options);
  if (!question) return onlyToAsker('Ask Scout something: an agent’s name, a task, or a question about Pokter.');
  if (question.length > MESSAGE_LIMIT) return onlyToAsker(`Keep a question under ${MESSAGE_LIMIT} characters.`);
  if (holdsWalletSecret(question)) {
    return onlyToAsker('Please keep wallet secrets out of chat: Scout never needs a seed phrase or private key, and nobody at Pokter will ask for one. If you posted one anywhere, move your funds to a new wallet.');
  }

  return {
    response: { type: DEFERRED_MESSAGE },
    followUp: async () => {
      const outcome = await answer({ message: question, turns: [], about: null, recent: [] }, `discord:${asker}`).catch(() => null);
      await send(`${DISCORD_API}/webhooks/${application}/${token}/messages/@original`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(scoutMessage(question, outcome)),
        signal: AbortSignal.timeout(8_000),
      });
    },
  };
}
