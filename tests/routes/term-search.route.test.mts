import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * Where a category's agents come from when one of its terms is too common for
 * the registry to search in time. The registry here answers "trade execution"
 * and fails "trading" on mainnet, as a search past its deadline does.
 */
const dir = mkdtempSync(join(tmpdir(), 'pokter-terms-'));
for (const name of ['PROBE', 'JOB', 'QUEST', 'CAPABILITY', 'ASSAY', 'REGISTRY']) {
  process.env[`${name}_DB_PATH`] = join(dir, `${name.toLowerCase()}.db`);
}
process.env.SCAN_BASE_URL = 'http://registry.test/api/v1';

const record = (token: string, over: Record<string, unknown> = {}) => ({
  chain_id: 56,
  token_id: token,
  name: `Trader ${token}`,
  description: `Autonomous trading agent, number ${token}.`,
  owner_address: `0x${token.padStart(40, '0')}`,
  total_score: 10,
  total_feedbacks: 0,
  supported_protocols: ['a2a'],
  ...over,
});

const asked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.host, 'registry.test', `nothing else is contacted: ${url.host}`);
  const [term, chain] = [url.searchParams.get('search'), url.searchParams.get('chain_id')];
  asked.push(`${chain}:${term}`);
  if (term === 'trading' && chain === '56') return new Response('too slow', { status: 504 });
  const items = term === 'trade execution' ? [record('1', { name: 'Live name' })] : [];
  return Response.json({ items, total: items.length, limit: 20, offset: 0 });
}) as typeof fetch;

const { termLookups } = await import('../../src/lib/scan/term-search');
const { getRegistryMirror } = await import('../../src/lib/scan/mirror');

const remember = (count: number, readAt?: string) => {
  for (let token = 1; token <= count; token += 1) getRegistryMirror().remember(record(String(token)) as never, readAt);
};
const run = async (chainId: 56 | 97) => {
  asked.length = 0;
  const settled = await Promise.allSettled(termLookups(chainId, ['trading', 'trade execution'], 60).map((lookup) => lookup()));
  return settled.map((result) => (result.status === 'fulfilled' ? result.value.items.map((agent) => agent.name) : 'failed'));
};

test('a too-common term is asked of the registry until Pokter has enough recent readings', async () => {
  remember(19);
  assert.deepEqual(await run(56), [['Live name'], 'failed']);

  remember(25, '2026-01-01T00:00:00.000Z');
  assert.deepEqual(await run(56), [['Live name'], 'failed'], 'old readings do not stand in for a live search');
  assert.deepEqual(asked.sort(), ['56:trade execution', '56:trading']);
});

test('recent readings answer it without a request, after the live rows', async () => {
  remember(25);
  const [live, saved] = await run(56);

  assert.deepEqual(asked, ['56:trade execution']);
  assert.deepEqual(live, ['Live name']);
  assert.equal(saved.length, 25);
});

test('the other network is asked for the same term', async () => {
  assert.deepEqual(await run(97), [[], ['Live name']]);
  assert.deepEqual(asked, ['97:trading', '97:trade execution']);
});
