import assert from 'node:assert/strict';
import test from 'node:test';

import { hireNeedsInputsReply, type HireQuestion } from '../src/lib/board/hire-reply';

/*
 * An agent declares inputs the request does not state, so there is nothing
 * to quote yet.
 *
 * `/api/hire/prepare` carries the questions in its refusal precisely so a
 * buyer is not left re-reading a sentence to find the fix. This surface
 * printed the sentence and dropped them: "Answer these and prepare again"
 * followed by nothing to answer. A holder was stopped mid-hire with the
 * money in their wallet, and their assistant — right not to invent field
 * values — offered to switch agents instead.
 */

const ORIGIN = 'https://pokter.xyz';
const WALLET = '0xE3a0F414562a447F991482F64855308B26f8859A';
const BID = '0b1d2a8e-4f7b-4c43-9d55-1f5c3e9a7b21';
const choice = { bidId: BID, agentName: 'Brain on BNB — DeFi Agent' };

const q = (over: Partial<HireQuestion> & { key: string }): HireQuestion => ({
  label: 'Position id',
  question: 'Which PancakeSwap v3 position should it read?',
  hint: null,
  suggestion: null,
  ...over,
});

test('every declared field is printed, with the key its answer belongs to', () => {
  const text = hireNeedsInputsReply({
    origin: ORIGIN,
    wallet: WALLET,
    choice,
    message: 'Pokter could not prepare the hire: Brain on BNB — DeFi Agent declares inputs this brief does not supply.',
    questions: [q({ key: 'positionId' }), q({ key: 'ownerWallet', label: 'Owner wallet', question: 'Whose position is it?' })],
  });

  assert.match(text, /Nothing was sent\./);
  assert.match(text, /needs 2 things before it will quote:/);
  assert.match(text, /1\. Position id \(positionId\): Which PancakeSwap v3 position should it read\?/);
  assert.match(text, /2\. Owner wallet \(ownerWallet\): Whose position is it\?/);
});

test('the link carries one placeholder per field, so the answers come back bound to their keys', () => {
  const text = hireNeedsInputsReply({
    origin: ORIGIN,
    wallet: WALLET,
    choice,
    message: 'Pokter could not prepare the hire.',
    questions: [q({ key: 'positionId' }), q({ key: 'ownerWallet' })],
  });

  assert.ok(text.includes(`${ORIGIN}/board/hire.txt?wallet=${WALLET}&proposal=${BID}&a.positionId=POSITION_ID&a.ownerWallet=OWNER_WALLET`));
  assert.match(text, /URL-encoded in place of the word in capitals/);
});

test('one field reads as one thing, not "1 things"', () => {
  const text = hireNeedsInputsReply({ origin: ORIGIN, wallet: WALLET, choice, message: 'No.', questions: [q({ key: 'token' })] });
  assert.match(text, /needs one thing before it will quote:/);
  assert.ok(text.includes('&a.token=TOKEN'));
});

test('a hint and a suggestion are passed on when the agent gave them, and skipped when it did not', () => {
  const withBoth = hireNeedsInputsReply({
    origin: ORIGIN,
    wallet: WALLET,
    choice,
    message: 'No.',
    questions: [q({ key: 'width', hint: 'A percentage either side of the price.', suggestion: '20' })],
  });
  assert.match(withBoth, /A percentage either side of the price\./);
  assert.match(withBoth, /Suggested: 20/);

  const bare = hireNeedsInputsReply({ origin: ORIGIN, wallet: WALLET, choice, message: 'No.', questions: [q({ key: 'width' })] });
  assert.doesNotMatch(bare, /Suggested:/);
});

test('the assistant is told to ask, and told not to invent a value', () => {
  const text = hireNeedsInputsReply({ origin: ORIGIN, wallet: WALLET, choice, message: 'No.', questions: [q({ key: 'token' })] });
  assert.match(text, /use only their answers/);
  assert.match(text, /never invent a value/);
});

test('a key that is not a plain word still yields a usable placeholder and is escaped in the link', () => {
  const text = hireNeedsInputsReply({ origin: ORIGIN, wallet: WALLET, choice, message: 'No.', questions: [q({ key: 'token address' })] });
  assert.ok(text.includes('&a.token%20address=TOKEN_ADDRESS'), text.slice(-200));
});
