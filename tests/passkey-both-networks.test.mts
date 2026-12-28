import assert from 'node:assert/strict';
import test from 'node:test';

import { BNB, BNB_TESTNET, createClient } from '@altananetwork/sdk';

import { ALTANA_CLIENT_OPTIONS } from '../src/lib/altana/client-options';
import { createPasskeyError } from '../src/lib/wallet/passkey-errors';

/*
 * What Pokter relies on the SDK for when it makes a passkey wallet: one
 * prompt, one address, and a setup lodged with the service of every network
 * the client names. A network missed here could never be added to that wallet.
 * The device and both services are stand-ins; nothing leaves this machine.
 */

/** A device that makes one real P-256 passkey, and counts how often it was asked. */
async function fakeDevice() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const device = {
    prompts: 0,
    createFn: async () => {
      device.prompts += 1;
      return { id: 'cGFzc2tleQ', type: 'public-key', response: { getPublicKey: () => spki, attestationObject: new ArrayBuffer(0), clientDataJSON: new ArrayBuffer(0) } };
    },
  };
  return device;
}

interface RelayCall { url: string; method: string; params: Array<Record<string, unknown>> }

/** Both services: each takes a setup for its own chain and records what it was sent. */
function fakeServices(calls: RelayCall[], down?: string) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (down && url.startsWith(down)) throw new TypeError('Failed to fetch');
    const { id, method, params } = JSON.parse(String(init?.body));
    calls.push({ url, method, params });
    const chain = url.startsWith(BNB.relayUrl!) ? 56 : 97;
    const hex = `0x${chain.toString(16)}`;
    const at = (byte: string, version: string | null = null) => ({ address: `0x${byte.repeat(20)}`, version });
    const results: Record<string, unknown> = {
      eth_chainId: hex,
      wallet_getCapabilities: {
        [hex]: {
          contracts: {
            orchestrator: at('a1', '0.5.5'),
            accountImplementation: at('a2', '0.5.10'),
            legacyOrchestrators: [],
            legacyAccountImplementations: [],
            accountProxy: at('a3'),
            simulator: at('a4'),
          },
          fees: { recipient: at('a5').address, quoteConfig: { constantRate: null, gas: { intentBuffer: 50_000, txBuffer: 0 }, ttl: 30, rateTtl: 300 }, tokens: [] },
        },
      },
      wallet_prepareUpgradeAccount: {
        capabilities: params?.[0]?.capabilities,
        chainId: hex,
        context: {
          address: params?.[0]?.address,
          authorization: { address: at('a3').address, chainId: '0x0', nonce: '0x0' },
          chainId: hex,
          preCall: { chainId: '0x0', eoa: params?.[0]?.address, executionData: '0x', nonce: '0x0', signature: '0x' },
        },
        digests: { auth: `0x${'0a'.repeat(32)}`, exec: `0x${'0b'.repeat(32)}` },
        typedData: { domain: {}, message: {}, primaryType: '', types: {} },
      },
    };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: results[method] ?? null }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

async function createOnBoth(down?: string) {
  const device = await fakeDevice();
  const calls: RelayCall[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeServices(calls, down);
  try {
    const client = createClient({ ...ALTANA_CLIENT_OPTIONS, chains: [BNB_TESTNET, BNB], defaultChainId: 97 });
    const wallet = await client.createPasskeyWallet({ name: 'Pokter', rpId: 'pokter.xyz', webAuthn: { createFn: device.createFn as never } });
    return { wallet, device, calls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('one prompt sets one address up on both networks', async () => {
  const { wallet, device, calls } = await createOnBoth();
  assert.equal(device.prompts, 1);
  const lodged = calls.filter((call) => call.method === 'wallet_upgradeAccount').map((call) => new URL(call.url).origin);
  assert.deepEqual(lodged, [BNB_TESTNET.relayUrl, BNB.relayUrl]);
  const prepared = calls.filter((call) => call.method === 'wallet_prepareUpgradeAccount').map((call) => String(call.params[0].address).toLowerCase());
  assert.deepEqual(prepared, [wallet.address.toLowerCase(), wallet.address.toLowerCase()]);
});

test('no wallet is returned when one network’s setup fails', async () => {
  await assert.rejects(createOnBoth(BNB.relayUrl), (caught) => /^The wallet was not created/.test(createPasskeyError(caught)));
});
