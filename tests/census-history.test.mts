import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { measuredMonths, readCoverageByMonth, readHiresByMonth } from '../src/lib/census/history-query';

/*
 * The record month by month, run against a real database: the SQL is the
 * part that can be wrong without typecheck, lint or the build noticing.
 */

function probesDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE probes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chain_id INTEGER NOT NULL,
      token_id TEXT NOT NULL,
      ok INTEGER NOT NULL,
      probed_at TEXT NOT NULL
    );
    CREATE TABLE probe_corrections (probe_id INTEGER NOT NULL);
  `);
  return db;
}

function jobsDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY,
      is_testnet INTEGER NOT NULL,
      status TEXT NOT NULL,
      hired_at TEXT NOT NULL
    );
  `);
  return db;
}

const probe = (db: DatabaseSync, chainId: number, tokenId: string, ok: 0 | 1, probedAt: string) =>
  db.prepare('INSERT INTO probes (chain_id, token_id, ok, probed_at) VALUES (?, ?, ?, ?)').run(chainId, tokenId, ok, probedAt);

const job = (db: DatabaseSync, id: string, isTestnet: 0 | 1, status: string, hiredAt: string) =>
  db.prepare('INSERT INTO jobs (id, is_testnet, status, hired_at) VALUES (?, ?, ?, ?)').run(id, isTestnet, status, hiredAt);

test('an agent called twice in a month counts once, and answers once however often it answered', () => {
  const db = probesDb();
  probe(db, 56, '1', 1, '2026-08-03T10:00:00.000Z');
  probe(db, 56, '1', 1, '2026-08-19T10:00:00.000Z');
  probe(db, 56, '2', 0, '2026-08-20T10:00:00.000Z');

  const [august] = readCoverageByMonth(db);
  assert.equal(august?.month, '2026-08');
  assert.equal(august?.called, 2, 'two agents, not three calls');
  assert.equal(august?.answered, 1);
  assert.equal(august?.calls, 3);
  assert.equal(august?.callsAnswered, 2);
});

test('the same token id on two chains is two agents', () => {
  const db = probesDb();
  probe(db, 56, '7', 1, '2026-09-01T00:00:00.000Z');
  probe(db, 97, '7', 1, '2026-09-01T00:00:00.000Z');
  assert.equal(readCoverageByMonth(db)[0]?.called, 2);
});

test("a probe Pokter marked as its own error is not a call anybody made", () => {
  const db = probesDb();
  probe(db, 56, '1', 0, '2026-09-04T00:00:00.000Z');
  db.prepare('INSERT INTO probe_corrections (probe_id) VALUES (1)').run();
  probe(db, 56, '2', 1, '2026-09-05T00:00:00.000Z');

  const [september] = readCoverageByMonth(db);
  assert.equal(september?.called, 1, 'the corrected agent is not counted as called');
  assert.equal(september?.calls, 1);
  assert.equal(september?.answered, 1);
});

test('months come back in order, one row each', () => {
  const db = probesDb();
  probe(db, 56, '1', 1, '2026-10-02T00:00:00.000Z');
  probe(db, 56, '1', 1, '2026-08-02T00:00:00.000Z');
  assert.deepEqual(
    readCoverageByMonth(db).map((row) => row.month),
    ['2026-08', '2026-10'],
  );
});

test('hires are counted by the month they were funded, with mainnet apart from test money', () => {
  const db = jobsDb();
  job(db, 'a', 1, 'COMPLETED', '2026-09-10T00:00:00.000Z');
  job(db, 'b', 1, 'EXPIRED', '2026-09-11T00:00:00.000Z');
  job(db, 'c', 0, 'COMPLETED', '2026-10-01T00:00:00.000Z');

  const [september, october] = readHiresByMonth(db);
  assert.deepEqual({ ...september }, { month: '2026-09', funded: 2, delivered: 1, mainnet: 0 });
  assert.deepEqual({ ...october }, { month: '2026-10', funded: 1, delivered: 1, mainnet: 1 });
});

test('a month nobody swept reads as absence; a month nobody hired in reads as none', () => {
  const months = measuredMonths(
    [
      { month: '2026-08', called: 20, answered: 17, calls: 240, callsAnswered: 204 },
      { month: '2026-10', called: 295, answered: 189, calls: 14204, callsAnswered: 12945 },
    ],
    [{ month: '2026-10', funded: 47, delivered: 13, mainnet: 1 }],
  );

  assert.deepEqual(
    months.map((m) => m.month),
    ['2026-08', '2026-09', '2026-10'],
    'the empty month between is kept, so a sparse record is not drawn as a solid run',
  );

  const september = months[1]!;
  assert.equal(september.called, null, 'nobody was called, so nobody failed to answer');
  assert.equal(september.answered, null);
  assert.equal(september.funded, 0, 'the jobs table is the whole record, so none funded is a count');

  assert.equal(months[0]?.funded, 0);
  assert.equal(months[2]?.called, 295);
});

test('a December reading rolls into the next year rather than looping', () => {
  const months = measuredMonths(
    [{ month: '2026-12', called: 1, answered: 1, calls: 1, callsAnswered: 1 }],
    [{ month: '2027-02', funded: 1, delivered: 0, mainnet: 1 }],
  );
  assert.deepEqual(
    months.map((m) => m.month),
    ['2026-12', '2027-01', '2027-02'],
  );
});

test('no readings at all is an empty record, not a crash', () => {
  assert.deepEqual(measuredMonths([], []), []);
});
