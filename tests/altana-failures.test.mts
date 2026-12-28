import assert from 'node:assert/strict';
import test from 'node:test';

import { AltanaError } from '@altananetwork/sdk';

import { assertNotUndone, failureText, landedHash } from '../src/lib/altana/failures';
import { settlementError } from '../src/lib/jobs/settlement-error';
import { walletActionError } from '../src/lib/wallet/errors';

/*
 * What a passkey wallet's owner reads when Altana refuses an action. Built
 * from the SDK's real error class, so a change in its shape shows up here.
 */

const HASH = `0x${'ab'.repeat(32)}` as const;

test('a wallet Altana does not recognise is never told to make a new one', () => {
  const raw = new AltanaError({ code: 'wallet_unknown_to_relay', statement: 'Invalid authorization item.', action: 'Create a new wallet to continue.' });
  const said = walletActionError(raw, 'The transfer');
  assert.match(said, /Nothing was sent\. Keep this wallet/);
  assert.doesNotMatch(said, /new wallet|authorization item/i);
});

test('no answer from Altana does not claim that nothing was sent', () => {
  const raw = new AltanaError({ code: 'relay_unreachable', statement: 'Could not reach the Altana relay at https://relay.altana.network.', action: 'Check the connection and try again.' });
  const said = walletActionError(raw, 'Commissioning');
  assert.match(said, /check whether it went through before trying again/);
  assert.doesNotMatch(said, /Nothing was sent|relay\.altana/);
});

test('a transaction refused before any block says so without the SDK’s log text', () => {
  const raw = new Error('The relay reported this transaction FAILED (status code 300) with no receipt on any chain, so it never reached a block: it was refused before being broadcast, not reverted on chain. Bundle 0x01 on chain 97, nonce 4');
  assert.equal(walletActionError(raw, 'The transfer'), 'The transfer was refused before it reached the network, so nothing was sent and no fee was paid. Try again.');
});

test('a shortfall keeps the SDK’s sentence, which names the amounts', () => {
  const raw = new AltanaError({ code: 'insufficient_funds', statement: 'This needs 0.0012 BNB and the wallet holds 0.0004 BNB.', action: 'Add at least 0.0008 BNB and try again.' });
  assert.match(walletActionError(raw, 'The transfer'), /needs 0\.0012 BNB/);
});

test('a contract’s error code is found wherever the SDK put it', () => {
  const inDetail = new AltanaError({ code: 'unknown', statement: 'This could not be carried out, and the relay gave no reason.', action: 'Try again.', detail: 'simulating settle: 0x17be5b7b' });
  assert.match(failureText(inDetail), /0x17be5b7b/);
  assert.match(settlementError(inDetail, false), /review window is still open/);
  const inRelay = new AltanaError({ code: 'unknown', statement: 'Refused.', action: 'Try again.', relayMessage: 'op reverted: 0x8e78f0cb' });
  assert.match(settlementError(inRelay, false), /already settled, refunded or reclaimed/);
});

test('a transaction the network undid is not a sent transfer, even with a hash', () => {
  assert.throws(() => landedHash({ status: 'FAILED', transactionHash: HASH }, 'The transfer', 'none'), /did not go through/);
  assert.throws(() => landedHash({ status: 'PENDING' }, 'The transfer', 'No hash came back.'), /No hash came back/);
  assert.equal(landedHash({ status: 'CONFIRMED', transactionHash: HASH }, 'The transfer', 'none'), HASH);
});

test('an undone payment stops the hire; one that landed or is still on its way does not', () => {
  assert.throws(() => assertNotUndone({ status: 'FAILED' }, 'The payment'), /The payment did not go through: the network undid the transaction/);
  assert.doesNotThrow(() => assertNotUndone({ status: 'CONFIRMED' }, 'The payment'));
  assert.doesNotThrow(() => assertNotUndone({ status: 'PENDING' }, 'The payment'));
});
