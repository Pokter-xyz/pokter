import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress, type Address } from 'viem';

import { aiProTryPrompt, boardTryUrl } from '../src/lib/board/ai-pro-message';
import { boardDraftCall, composeBoardDraft, type Chooser } from '../src/lib/board/drafts';
import { tryNoAgentIdReply, tryPostedReply, tryReadyReply, tryUsageReply } from '../src/lib/board/try-reply';
import { enabledHireTokens } from '../src/lib/network/tokens';

/*
 * The one prompt everyone pastes into Binance AI Pro, and the plain text
 * AI Pro reads back from `/board/try.txt`: the request in a line, and the
 * call written exactly as in the message pasted from the board page, so the
 * holder previews PokterBoard, a zero value and the call data, and nothing
 * else.
 */

const USDT: Address = getAddress('0x55d398326f99059fF775485246999027B3197955');
const ENABLED = enabledHireTokens(`56:${USDT}`);
const BOARD: Address = getAddress('0xF9c882896424e7aA2CD71334FC8D8E95025E69C0');
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
const counting: Chooser = (() => {
  let i = 0;
  return (n: number) => i++ % n;
})();

test('the one prompt is a single line that names the fetch, the board and a zero value', () => {
  const prompt = aiProTryPrompt({ origin: 'https://pokter.xyz', board: BOARD });
  assert.doesNotMatch(prompt, /\n/);
  assert.ok(prompt.includes('open https://pokter.xyz/board/try.txt?wallet=<that address> and read it.'));
  assert.ok(prompt.includes(`Only continue if it goes to ${BOARD} with a value of 0.`));
  assert.match(prompt, /Send it only after I confirm\.$/);
  assert.equal(boardTryUrl('https://pokter.xyz', '0xabc'), 'https://pokter.xyz/board/try.txt?wallet=0xabc');
});

test('the plain-text reply carries the call in the paste-in message’s format, and says posting pays nothing', () => {
  const draft = composeBoardDraft({ now: NOW, pick: counting, enabled: ENABLED })!;
  const call = boardDraftCall(draft, BOARD);
  const wallet = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
  const text = tryReadyReply({ origin: 'https://pokter.xyz', draft: { ...draft, poster: wallet, requestId: 'r-1' }, call, answerer: { sentence: 'Touchstone answers.' } });
  const lines = text.split('\n');
  assert.equal(lines[0], `PokterBoard request ready for ${wallet}`);
  assert.ok(lines.includes(`To: ${BOARD}`));
  assert.ok(lines.includes('Value: 0'));
  assert.ok(lines.includes(`Input data: ${call.data}`));
  assert.ok(lines[1].startsWith(`Request: ${draft.content.title}`) && lines[1].endsWith(` ${draft.content.brief}`));
  assert.match(lines[1], /^Request: [^\n]*[.?!] \S/, 'the title ends a sentence before the task');
  assert.match(text, new RegExp(`Budget: ${draft.content.budgetU} USDT, paid only if you hire an agent; posting pays nothing\\.`));
  assert.match(text, /postRequest\(briefHash, expiry\) on PokterBoard\. It sends no tokens and approves nothing/);
  assert.match(text, /https:\/\/pokter\.xyz\/requests\/r-1 and on https:\/\/pokter\.xyz\/board within about 10 minutes\. Touchstone answers\.\n/);
  assert.ok(text.endsWith(`hire one from this wallet later, open https://pokter.xyz/board/hire.txt?wallet=${wallet}`), 'the reply ends with where to hire from');

  assert.match(tryUsageReply('https://pokter.xyz', null), /wallet parameter:\nhttps:\/\/pokter\.xyz\/board\/try\.txt\?wallet=0x\.\.\.$/);
  assert.match(tryUsageReply('https://pokter.xyz', 'me'), /^"me" is not a wallet address\./);
  assert.match(tryNoAgentIdReply('https://pokter.xyz', wallet), /holds no Agent ID[\s\S]*Claim an Agent ID for free in the Binance app, then open this again/);
});

test('a wallet that already posted is pointed at its request, and at a fresh one with new=1', () => {
  const wallet = getAddress('0x564cbb1c360af36681591f47af469913b6364431');
  const text = tryPostedReply({ origin: 'https://pokter.xyz', draft: { poster: wallet, requestId: 'r-2', content: { title: 'Is TWT safe to buy on BNB Chain?' } as never } });
  assert.match(text, /already posted its PokterBoard request: Is TWT safe to buy on BNB Chain\?/);
  assert.match(text, /https:\/\/pokter\.xyz\/requests\/r-2/);
  assert.match(text, new RegExp(`https://pokter\\.xyz/board/try\\.txt\\?wallet=${wallet}&new=1$`));
});
