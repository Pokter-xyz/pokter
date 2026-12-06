import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { longestAnsweringRun, readAgentDays, readAgentYear, readMedianLatency, readRateDistribution, shareBeaten } from '../src/lib/wrapped/query';

/*
 * The year-scoped read, run against a real database. Every other read of
 * the probe store is capped at thirty days, so the thing most worth proving
 * is that this one is not.
 */

function db(): DatabaseSync {
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE probes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chain_id INTEGER NOT NULL,
      token_id TEXT NOT NULL,
      ok INTEGER NOT NULL,
      latency_ms INTEGER,
      probed_at TEXT NOT NULL
    );
    CREATE TABLE probe_corrections (probe_id INTEGER NOT NULL);
  `);
  return d;
}

const put = (d: DatabaseSync, token: string, ok: 0 | 1, at: string, ms: number | null = 100, chain = 56) =>
  d.prepare('INSERT INTO probes (chain_id, token_id, ok, latency_ms, probed_at) VALUES (?, ?, ?, ?, ?)').run(chain, token, ok, ms, at);

const YEAR = '2026-01-01T00:00:00.000Z';

test('the year read reaches past thirty days, which every other read of this store does not', () => {
  const d = db();
  put(d, '1', 1, '2026-08-30T10:00:00.000Z');
  put(d, '1', 1, '2026-10-15T10:00:00.000Z');
  put(d, '1', 0, '2026-12-06T10:00:00.000Z');

  const year = readAgentYear(d, 56, '1', YEAR);
  assert.equal(year.probes, 3, 'the August call is in the year and outside any thirty-day window');
  assert.equal(year.answered, 2);
  assert.equal(year.firstSeen, '2026-08-30T10:00:00.000Z');
  assert.equal(year.lastSeen, '2026-12-06T10:00:00.000Z');

  const month = readAgentYear(d, 56, '1', '2026-11-20T00:00:00.000Z');
  assert.equal(month.probes, 1, 'and the same query windowed still windows');
});

test('a corrected probe is not a call anybody made', () => {
  const d = db();
  put(d, '1', 0, '2026-09-01T10:00:00.000Z');
  d.prepare('INSERT INTO probe_corrections (probe_id) VALUES (1)').run();
  put(d, '1', 1, '2026-09-02T10:00:00.000Z');

  const year = readAgentYear(d, 56, '1', YEAR);
  assert.equal(year.probes, 1);
  assert.equal(year.answered, 1);
  assert.equal(year.firstSeen, '2026-09-02T10:00:00.000Z', 'the corrected probe does not set the first-seen date either');
});

test('an agent on another chain is another agent', () => {
  const d = db();
  put(d, '7', 1, '2026-09-01T10:00:00.000Z', 100, 56);
  put(d, '7', 1, '2026-09-01T10:00:00.000Z', 100, 97);
  assert.equal(readAgentYear(d, 56, '7', YEAR).probes, 1);
});

test('median latency is a figure that was measured, and ignores calls that failed', () => {
  const d = db();
  for (const ms of [500, 100, 300]) put(d, '1', 1, '2026-09-01T10:00:00.000Z', ms);
  put(d, '1', 0, '2026-09-01T10:00:00.000Z', 9000);
  assert.equal(readAgentYear(d, 56, '1', YEAR).medianMs, 300, 'the 9s failure is not a response time');

  const even = db();
  for (const ms of [100, 200]) put(even, '1', 1, '2026-09-01T10:00:00.000Z', ms);
  assert.equal(readAgentYear(even, 56, '1', YEAR).medianMs, 100, 'an even count takes a real reading, not an average of two');
});

test('nothing read is null, never zero', () => {
  const year = readAgentYear(db(), 56, 'nobody', YEAR);
  assert.equal(year.probes, 0);
  assert.equal(year.firstSeen, null);
  assert.equal(year.medianMs, null);
  assert.equal(readMedianLatency(db(), 56, YEAR), null);
  assert.equal(shareBeaten([], 1), null);
});

test('the rank set leaves out agents nobody called enough to judge', () => {
  const d = db();
  for (let i = 0; i < 5; i += 1) put(d, 'thin', 1, `2026-09-0${i + 1}T10:00:00.000Z`);
  for (let i = 0; i < 10; i += 1) put(d, 'thick', i < 5 ? 1 : 0, `2026-09-0${(i % 9) + 1}T10:00:00.000Z`);

  assert.deepEqual(readRateDistribution(d, 56, YEAR, 10), [0.5], 'only the agent with ten calls is ranked');
  assert.equal(readRateDistribution(d, 56, YEAR, 5).length, 2);
});

test('a rank counts agents strictly beaten, so an identical agent is not one you beat', () => {
  const rates = [0.2, 0.5, 0.9, 0.9, 1];
  assert.equal(shareBeaten(rates, 0.9), 0.4, 'the other 0.9 is not beaten');
  assert.equal(shareBeaten(rates, 1), 0.8);
  assert.equal(shareBeaten(rates, 0.1), 0);
});

test('a run needs consecutive days, and a day nobody called ends it', () => {
  const days = [
    { date: '2026-10-01', probes: 4, answered: 4 },
    { date: '2026-10-02', probes: 4, answered: 4 },
    /* the 3rd is missing: nobody called, so the run stops rather than carrying over our own quiet day */
    { date: '2026-10-04', probes: 4, answered: 4 },
    { date: '2026-10-05', probes: 4, answered: 3 },
    { date: '2026-10-06', probes: 4, answered: 4 },
  ];
  assert.equal(longestAnsweringRun(days), 2);
  assert.equal(longestAnsweringRun([]), 0);
  assert.equal(longestAnsweringRun([{ date: '2026-10-01', probes: 2, answered: 1 }]), 0);
});

test('days come back in order, one row each, and a missed call shows in its own day', () => {
  const d = db();
  put(d, '1', 1, '2026-10-02T23:00:00.000Z');
  put(d, '1', 0, '2026-10-01T01:00:00.000Z');
  put(d, '1', 1, '2026-10-01T02:00:00.000Z');

  /* Rows arrive with a null prototype from node:sqlite, so compare their contents. */
  assert.deepEqual(
    readAgentDays(d, 56, '1', YEAR).map((day) => ({ ...day })),
    [
      { date: '2026-10-01', probes: 2, answered: 1 },
      { date: '2026-10-02', probes: 1, answered: 1 },
    ],
  );
});
