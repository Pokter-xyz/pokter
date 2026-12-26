import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/*
 * Where Discover shelves an agent whose publisher chose a category its text
 * does not name. The registry here answers one search with it, the yield one.
 */
const dir = mkdtempSync(join(tmpdir(), 'pokter-declared-'));
for (const name of ['PROBE', 'JOB', 'QUEST', 'CAPABILITY', 'ASSAY', 'REGISTRY']) {
  process.env[`${name}_DB_PATH`] = join(dir, `${name.toLowerCase()}.db`);
}
process.env.SCAN_BASE_URL = 'http://registry.test/api/v1';

const record = (token: string, over: Record<string, unknown> = {}) => ({
  chain_id: 56,
  token_id: token,
  name: `Harvest ${token}`,
  description: `Compares yield and APY across vaults for idle stablecoins, report ${token}.`,
  owner_address: `0x${token.padStart(40, '0')}`,
  total_score: 10,
  total_feedbacks: 0,
  supported_protocols: ['a2a'],
  ...over,
});

const rows = [record('1'), record('2')];
const chosen = { ...rows[0], tags: [], categories: ['research'] };
const undecided = { ...rows[1], tags: [], categories: [] };

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.host, 'registry.test', `nothing else is contacted: ${url.host}`);
  const answer = (body: unknown) => Response.json(body);
  if (url.pathname.endsWith('/agents/56/1')) return answer(chosen);
  if (url.pathname.endsWith('/agents/56/2')) return answer(undecided);
  const found = url.searchParams.get('search') === 'yield' && url.searchParams.get('chain_id') === '56' ? rows : [];
  return answer({ items: found, total: found.length, limit: 20, offset: 0 });
}) as typeof fetch;

const { listMarketplace } = await import('../../src/lib/marketplace');
const { getAgent } = await import('../../src/lib/scan/client');

const shelves = async () => {
  const found = await listMarketplace({ chainId: 56, limit: 8 });
  return Object.fromEntries(found.filter((s) => s.listings.length > 0).map((s) => [s.category, s.listings.map((l) => l.agent.token_id).sort()]));
};

test('an agent moves to the category its publisher chose once Pokter has read its record', async () => {
  assert.deepEqual(await shelves(), { yield: ['1', '2'] }, 'from its text alone');
  await getAgent(56, '1');
  await getAgent(56, '2');
  assert.deepEqual(await shelves(), { yield: ['2'], research: ['1'] });
});
