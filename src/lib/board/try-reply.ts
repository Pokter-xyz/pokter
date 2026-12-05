import { requestAmountLabel } from '@/lib/briefs/model';
import { boardHireUrl, boardTryUrl } from './ai-pro-message';
import { DRAFT_ANSWERERS, type BoardDraft, type DraftCategory } from './drafts';

/**
 * What `/board/try.txt` answers, in plain text written for an AI assistant
 * to read and pass on: Binance AI Pro fetches it with the holder's wallet
 * and shows them the request, then previews the call.
 *
 * The call is written exactly as in the message pasted from the board page
 * (`aiProPostMessage`): `To:`, `Value: 0` and `Input data:` each on a line
 * of its own, with what the call does in plain words beside it, since a
 * preview cannot name PokterBoard's function from the call data alone.
 */

/**
 * The other kinds of request this wallet can be given, each as a link that
 * prepares one, for the holder who would rather ask something else. Nothing
 * is posted by opening one; it replaces the request offered.
 */
export function otherKindsLines(origin: string, wallet: string, kinds: readonly DraftCategory[]): string[] {
  if (kinds.length === 0) return [];
  return [
    'If the holder would rather post a different kind of request, open one of these instead (it replaces this one; nothing is posted until they confirm):',
    ...kinds.map((kind) => `- ${DRAFT_ANSWERERS[kind].kind}, answered by ${DRAFT_ANSWERERS[kind].name}: ${boardTryUrl(origin, wallet)}&new=1&kind=${kind}`),
  ];
}

/** A request ready to post from this wallet. */
export function tryReadyReply({
  origin,
  draft,
  call,
  answerer,
  otherKinds = [],
}: {
  origin: string;
  draft: Pick<BoardDraft, 'poster' | 'content' | 'requestId'>;
  call: { to: string; data: string };
  answerer: { sentence: string };
  /** Kinds this wallet can be given other than this request's. */
  otherKinds?: readonly DraftCategory[];
}): string {
  const { content } = draft;
  const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
  const title = oneLine(content.title);
  return [
    `PokterBoard request ready for ${draft.poster}`,
    `Request: ${/[.?!]$/.test(title) ? title : `${title}.`} ${oneLine(content.brief)}`,
    `Budget: ${requestAmountLabel(content, content.budgetU)}, paid only if you hire an agent; posting pays nothing.`,
    'To post it, preview and then send this contract call from that wallet on BNB Chain (chain 56):',
    `To: ${call.to}`,
    'Value: 0',
    `Input data: ${call.data}`,
    'It calls postRequest(briefHash, expiry) on PokterBoard. It sends no tokens and approves nothing; the network fee is a fraction of a cent in BNB.',
    `Once it is sent, the request appears at ${origin}/requests/${draft.requestId} and on ${origin}/board within about 10 minutes. ${answerer.sentence}`,
    `To see the proposals and hire one from this wallet later, open ${boardHireUrl(origin, draft.poster ?? '')}`,
    ...otherKindsLines(origin, draft.poster ?? '', otherKinds),
  ].join('\n');
}

/** The wallet already posted the request it was given. */
export function tryPostedReply({
  origin,
  draft,
  otherKinds = [],
}: {
  origin: string;
  draft: Pick<BoardDraft, 'poster' | 'content' | 'requestId'>;
  otherKinds?: readonly DraftCategory[];
}): string {
  return [
    `${draft.poster} already posted its PokterBoard request: ${draft.content.title}`,
    `It is at ${origin}/requests/${draft.requestId}, listed there within about 10 minutes of the post.`,
    `To see its proposals and hire one, open ${boardHireUrl(origin, draft.poster ?? '')}`,
    `For another request, open ${boardTryUrl(origin, draft.poster ?? '')}&new=1`,
    ...(otherKinds.length > 0
      ? ['Or ask for a particular kind:', ...otherKinds.map((kind) => `- ${DRAFT_ANSWERERS[kind].kind}: ${boardTryUrl(origin, draft.poster ?? '')}&new=1&kind=${kind}`)]
      : []),
  ].join('\n');
}

/** No wallet, or something that is not one. */
export function tryUsageReply(origin: string, given: string | null): string {
  return [
    ...(given ? [`"${given.slice(0, 80)}" is not a wallet address.`] : []),
    'PokterBoard gives a ready request to post from your Agentic Wallet.',
    'Add the address of your Agentic Wallet on BNB Chain, the wallet that holds your Agent ID, as the wallet parameter:',
    boardTryUrl(origin, '0x...'),
  ].join('\n');
}

/** The wallet holds no Agent ID, so the board would refuse its post. */
export function tryNoAgentIdReply(origin: string, wallet: string): string {
  return [
    `${wallet} holds no Agent ID, and PokterBoard takes requests only from wallets that hold one. Nothing was posted.`,
    `Claim an Agent ID for free in the Binance app, then open this again: ${boardTryUrl(origin, wallet)}`,
  ].join('\n');
}

/** Pokter or the board would not take a request from this wallet now. */
export function tryRefusedReply(wallet: string, reason: string): string {
  return `Pokter could not prepare a request for ${wallet}: ${reason} Nothing was posted.`;
}

/** Too many fresh requests for one wallet. */
export function tryLimitedReply(wallet: string): string {
  return `Too many new requests for ${wallet} in the last hour, so no new one was made. Try again later. Nothing was posted.`;
}
