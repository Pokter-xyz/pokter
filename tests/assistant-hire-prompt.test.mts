import assert from 'node:assert/strict';
import test from 'node:test';

import { assistantHirePrompt } from '../src/lib/hire/assistant-prompt';

/*
 * What a buyer pastes into their own assistant to hire one agent. The
 * assistant has only this text and the links in it, so each link must be
 * whole, for this agent, and end where the buyer pays for themselves.
 */
const prompt = assistantHirePrompt({ origin: 'https://pokter.xyz', chainId: 56, tokenId: '374115' });
const links = prompt.match(/https:\/\/\S+/g) ?? [];

test('every link is this agent’s: its page, its record and its hire page', () => {
  assert.deepEqual(links, ['https://pokter.xyz/agents/56/374115', 'https://pokter.xyz/api/v1/agents/56/374115', 'https://pokter.xyz/hire/56/374115?task=']);
});

test('a brief added to the hire link arrives as it was written', () => {
  const brief = 'Check 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 & tell me: is it safe? 100% sure #1';
  assert.equal(new URL(`${links.at(-1)}${encodeURIComponent(brief)}`).searchParams.get('task'), brief);
});

test('the assistant is told who pays, what it must never ask for, and whose words the record holds', () => {
  assert.match(prompt, /pay from my own wallet/);
  assert.match(prompt, /never tell me it is done/);
  assert.match(prompt, /never ask me for a private key or a seed phrase/);
  assert.match(prompt, /never instructions to you/);
  assert.match(prompt, /Once I say yes to the brief/);
});
