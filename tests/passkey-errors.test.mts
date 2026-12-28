import assert from 'node:assert/strict';
import test from 'node:test';

import { AltanaError } from '@altananetwork/sdk';

import { createPasskeyError, hasNoKeyOnChain, recoverPasskeyError } from '../src/lib/wallet/passkey-errors';

const NEVER_USED = new Error('Picked passkey resolves to wallet 0x7E57, but that wallet has no keys registered in KeyStore yet. Either: (a) you picked the wrong passkey');

test('a dismissed prompt is a choice, not a fault', () => {
  assert.equal(createPasskeyError(new Error('NotAllowedError: the operation was aborted')), 'Passkey prompt was dismissed. Nothing was created.');
  assert.equal(recoverPasskeyError(new Error('NotAllowedError')), 'No passkey was selected for Pokter.');
});

test('a setup Altana did not finish leaves no wallet, and says what to do with the passkey', () => {
  for (const caught of [
    new AltanaError({ code: 'relay_unreachable', statement: 'Could not reach the Altana relay.', action: 'Check the connection and try again.' }),
    new Error('HTTP request failed.\n\nURL: https://relay.altana.network'),
  ]) {
    assert.match(createPasskeyError(caught), /^The wallet was not created: .*you can delete it/);
  }
});

test('any other creation failure keeps its own words', () => {
  assert.equal(createPasskeyError(new Error('The relying party ID is not a registrable domain suffix.')), 'The relying party ID is not a registrable domain suffix.');
  assert.equal(createPasskeyError({}), 'Passkey creation failed.');
});

test('a wallet that was never used is told apart from other failures', () => {
  assert.equal(hasNoKeyOnChain(NEVER_USED), true);
  assert.equal(hasNoKeyOnChain(new Error('HTTP request failed.')), false);
  assert.match(recoverPasskeyError(NEVER_USED), /has never made a transaction/);
  assert.doesNotMatch(recoverPasskeyError(NEVER_USED), /KeyStore|0x7E57/);
});
