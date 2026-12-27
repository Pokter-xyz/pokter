import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { privateKeyToAccount } from 'viem/accounts';

/*
 * What Pokter Evidence will put a price on, asked over its own endpoint.
 * Signing is local, so nothing here reaches a network.
 */

const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
process.env.ALTANA_ADMIN_KEY = KEY;
process.env.RATE_LIMIT_DB_PATH = join(mkdtempSync(join(tmpdir(), 'pokter-evidence-price-')), 'rate-limit.db');
globalThis.fetch = (async (url: unknown) => assert.fail(`asked the network for ${String(url)}`)) as typeof fetch;

/* The SDK publishes no entry a required module can resolve, so its file is named for it here. */
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = (request, ...rest) => (request === '@altananetwork/sdk' ? join(process.cwd(), 'node_modules/@altananetwork/sdk/dist/index.js') : resolve(request, ...rest));

const { POST } = await import('../../src/app/api/evidence/a2a/route');
const { negotiationTermsBound, verifyNegotiationSignature } = await import('../../src/lib/erc8183/negotiation');

async function price(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const body = { jsonrpc: '2.0', id: 1, method: 'message/send', params: { message: { parts: [{ kind: 'data', data: { skill: 'negotiate', ...data } }] } } };
  const response = await POST(new Request('https://pokter.xyz/api/evidence/a2a?chain=97', { method: 'POST', body: JSON.stringify(body) }));
  assert.equal(response.status, 200);
  return ((await response.json()) as { result: { parts: Array<{ data: Record<string, unknown> }> } }).result.parts[0]!.data;
}

async function assertSigned(quote: Record<string, unknown>, task: string) {
  assert.equal(negotiationTermsBound(quote, task), true, task);
  await verifyNegotiationSignature({ negotiationHash: String(quote.negotiation_hash), providerSignature: String(quote.provider_sig), expectedProvider: privateKeyToAccount(KEY).address });
}

test('a brief that names one agent is priced, and the signature covers its words', async () => {
  for (const task of ['56/303779', 'Report on agent 97/2618 (Brinkwatch), and say where each number came from.']) {
    await assertSigned(await price({ task_description: task }), task);
    await assertSigned(await price({ task }), task);
  }
});

test('asking only what a report costs still gets the price', async () => {
  for (const task of ['Quote your standard deliverable so a buyer can see the price before hiring.', 'How much do you charge?']) await assertSigned(await price({ task_description: task }), task);
  await assertSigned(await price({}), 'Quote an evidence report.');
});

test('a brief it could not deliver is turned down before anyone pays', async () => {
  for (const task of ['Analyse the requested onchain objective. State every assumption and data source.', 'Compare 97/2618 with 56/303779', 'How much could I lose with agent Brinkwatch?']) {
    const reply = await price({ task_description: task });
    assert.equal(reply.accepted, false, task);
    assert.match(String(reply.reason), /names (no|more than one) agent/);
    assert.ok(reply.need);
    assert.equal(reply.provider_sig, undefined);
  }
});
