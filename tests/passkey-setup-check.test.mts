import assert from 'node:assert/strict';
import test from 'node:test';

import { isSetUpOn } from '../src/lib/wallet/passkey-setup-check';

/*
 * A restored wallet is recorded on a network only when Altana's service there
 * lists this very passkey. The answers below are the shapes the live service
 * gives.
 */

const MAINNET = { chainId: 56, relayUrl: 'https://relay.example' };
const PASSKEY = `0x${'f1'.repeat(64)}`;
const wallet = { address: '0x7E57a1c0dE00000000000000000000000000beEf', publicKey: PASSKEY };
const key = { hash: '0x34', expiry: '0x0', type: 'webauthnp256', role: 'admin', publicKey: PASSKEY, permissions: [] };

const answering = (body: unknown, seen: { url?: string; body?: string } = {}) =>
  (async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.body = String(init.body);
    return new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;

test('set up when the service lists this passkey as an admin', async () => {
  const seen: { url?: string; body?: string } = {};
  assert.equal(await isSetUpOn(MAINNET, wallet, answering({ result: { '0x38': [key] } }, seen)), true);
  assert.equal(seen.url, MAINNET.relayUrl);
  assert.deepEqual(JSON.parse(seen.body!).params, [{ address: wallet.address, chainIds: ['0x38'] }]);
  assert.equal(await isSetUpOn(MAINNET, wallet, answering({ result: { '0x38': [{ ...key, publicKey: PASSKEY.toUpperCase().replace('0X', '0x') }] } })), true);
});

test('not set up when the service does not know the wallet', async () => {
  assert.equal(await isSetUpOn(MAINNET, wallet, answering({ error: { code: -32602, message: `eoa not delegated: ${wallet.address}` } })), false);
});

test('another key, a lesser role or another network is not this wallet’s setup', async () => {
  for (const result of [
    { '0x38': [{ ...key, publicKey: `0x${'aa'.repeat(64)}` }] },
    { '0x38': [{ ...key, role: 'session' }] },
    { '0x38': [{ ...key, type: 'secp256k1' }] },
    { '0x38': [] },
    { '0x61': [key] },
  ]) {
    assert.equal(await isSetUpOn(MAINNET, wallet, answering({ result })), false, JSON.stringify(result).slice(0, 60));
  }
});

test('no answer, a broken answer or no service reads as not set up', async () => {
  const failing = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
  const garbled = (async () => new Response('<html>')) as unknown as typeof fetch;
  assert.equal(await isSetUpOn(MAINNET, wallet, failing), false);
  assert.equal(await isSetUpOn(MAINNET, wallet, garbled), false);
  assert.equal(await isSetUpOn({ chainId: 56 }, wallet, answering({ result: { '0x38': [key] } })), false);
});
