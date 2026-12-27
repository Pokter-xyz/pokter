import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

/* The report from the escrow index itself. Server conditions, because the store is `server-only`. */
process.env.QUEST_DB_PATH = join(mkdtempSync(join(tmpdir(), 'pokter-repeat-buyers-')), 'quest.db');

const { getQuestStore } = await import('../../src/lib/quest/store');
const { readRepeatBuyers } = await import('../../src/lib/reports/repeat-buyers-read');
const { PROMOTION_SELLER } = await import('../../src/lib/reports/repeat-buyers');
const { TEAM_WALLETS } = await import('../../src/lib/team/wallets');

const BUYER = '0x00000000000000000000000000000000000000B1';
const SELLER = '0x00000000000000000000000000000000000000A1';
const NOW = Date.parse('2026-12-27T00:00:00Z');
const at = (iso: string) => Date.parse(iso) / 1000;
const job = (jobId: number, client: string, provider: string, submittedAt: number, budget = '10000000000000000') => ({
  chainId: 56, jobId, client, provider, budget, expiredAt: at('2026-12-26T00:00:00Z'), status: submittedAt ? 3 : 1, description: 'task', submittedAt,
});

test('nothing is reported until the index reaches the first job', () => {
  assert.equal(readRepeatBuyers(NOW), null, 'no index yet');
  getQuestStore().advance(56, [job(5, BUYER, SELLER, at('2026-12-03T00:00:00Z'))], 5, 9);
  assert.equal(readRepeatBuyers(NOW), null, 'jobs 1 to 4 not read, so this buyer may not be new');
});

test('paid, delivered mainnet jobs are counted, whoever sells; the promotion, the team and unpaid work are not', () => {
  const store = getQuestStore();
  store.extendBack(56, [
    job(1, BUYER, SELLER, at('2026-11-03T00:00:00Z')),
    job(2, BUYER, PROMOTION_SELLER, at('2026-06-03T00:00:00Z')),
    job(3, TEAM_WALLETS[0].address, SELLER, at('2026-11-04T00:00:00Z')),
    job(4, '0x00000000000000000000000000000000000000b2', SELLER, at('2026-11-04T00:00:00Z'), '0'),
  ], 1);
  store.advance(56, [job(6, '0x00000000000000000000000000000000000000b3', SELLER, 0)], 1, 9);
  store.advance(97, [{ ...job(1, '0x00000000000000000000000000000000000000b4', SELLER, at('2026-11-04T00:00:00Z')), chainId: 97 }], 1, 2);

  const report = readRepeatBuyers(NOW)!;
  assert.deepEqual(report.months.map((m) => [m.month, m.returning, m.first, m.jobs]), [['2026-11', 0, 1, 1], ['2026-12', 1, 0, 1]]);
  assert.deepEqual([report.wallets, report.cameBack, report.leftOut], [1, 1, { team: 1, self: 0 }]);
});
