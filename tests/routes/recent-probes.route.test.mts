import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

/*
 * The newest checks across every agent, which the home page and Discover
 * read on each render: what comes back, and that the store answers it from
 * an index however many checks it holds.
 */
const dir = mkdtempSync(join(tmpdir(), 'pokter-recent-'));
process.env.PROBE_DB_PATH = join(dir, 'probes.db');

const { getProbeStore, RECENT_PROBES_SQL } = (await import('../../src/lib/history/store')) as typeof import('../../src/lib/history/store');

const store = getProbeStore();
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const probe = (tokenId: string, minute: number, protocol = 'a2a') => ({ chainId: 97, tokenId, endpoint: 'https://agent.example', protocol, ok: true, latencyMs: 40, status: 200, detail: 'answered', probedAt: at(minute) });

test('the newest checks come first, across agents, without the ones marked as Pokter’s own error', () => {
  /* Stored out of time order, as a sweep that retries does. */
  store.record([probe('1', 5), probe('2', 9, 'mcp'), probe('3', 2), probe('1', 7), probe('2', 1)]);
  const wrong = store.correctableMcpRows().find((row) => row.tokenId === '2' && row.probedAt === at(9));
  assert.ok(wrong);
  store.applyCorrections([{ probeId: wrong.id, rule: 'test-rule', reason: 'the probe was wrong' }]);

  assert.deepEqual(store.recent(3).map((p) => [p.tokenId, p.probedAt]), [['1', at(7)], ['1', at(5)], ['3', at(2)]]);
  assert.equal(store.recent(1)[0].probedAt, at(7));
  assert.equal(store.recent(50).length, 4);
});

test('the read walks an index in time order instead of sorting every check', () => {
  const db = new DatabaseSync(process.env.PROBE_DB_PATH!, { readOnly: true });
  const plan = (db.prepare(`EXPLAIN QUERY PLAN ${RECENT_PROBES_SQL}`).all(1) as Array<{ detail: string }>).map((step) => step.detail).join(' | ');
  db.close();
  assert.match(plan, /SCAN probes USING INDEX idx_probes_newest/);
  assert.doesNotMatch(plan, /TEMP B-TREE FOR ORDER BY/);
});
