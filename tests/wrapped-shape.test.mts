import assert from 'node:assert/strict';
import test from 'node:test';

import { longestAnsweringSpan } from '../src/lib/wrapped/query';
import { along, calendar, callCells, dissolve, fitGrid, recordStart } from '../src/lib/wrapped/shape';

/*
 * The arrangements the cards draw from. A card is a picture of a count, so
 * the thing worth proving is that the picture cannot say more or less than
 * the count did.
 */

const day = (date: string, probes: number, answered: number) => ({ date, probes, answered });

test('one cell per call, with each miss inside the day it happened', () => {
  const { cells, per } = callCells([day('2026-10-01', 3, 3), day('2026-10-02', 3, 1), day('2026-10-03', 2, 2)], 100);
  assert.equal(per, 1);
  assert.deepEqual(cells, ['hit', 'hit', 'hit', 'hit', 'miss', 'miss', 'hit', 'hit']);
});

test('past the cap a cell stands for several calls, and one miss among them is neither hidden nor made a dead stretch', () => {
  const { cells, per } = callCells([day('2026-10-01', 8, 7), day('2026-10-02', 4, 0)], 3);
  assert.equal(per, 4);
  /* calls 1-4 answered; 5-8 hold the one miss; 9-12 were all missed */
  assert.deepEqual(cells, ['hit', 'part', 'miss']);
});

test('an agent nobody called draws nothing, rather than a field of misses', () => {
  assert.deepEqual(callCells([], 100), { cells: [], per: 1 });
});

test('a grid fits its box whatever the count', () => {
  for (const count of [1, 6, 97, 386, 640]) {
    const { cols, rows, cell } = fitGrid(count, 936, 400, 64);
    assert.ok(cols * rows >= count, `${count} cells have a place`);
    assert.ok(rows * cell <= 400 + 1e-9, `${count} cells stay inside the height`);
    assert.ok(cols * cell <= 936 + 1e-9, `${count} cells stay inside the width`);
  }
});

test('the longest run comes with the days it fell on, and the earliest wins a tie', () => {
  const days = [day('2026-10-01', 2, 2), day('2026-10-02', 2, 2), day('2026-10-03', 2, 1), day('2026-10-04', 2, 2), day('2026-10-05', 2, 2)];
  assert.deepEqual(longestAnsweringSpan(days), { length: 2, from: '2026-10-01', to: '2026-10-02' });
  assert.equal(longestAnsweringSpan([day('2026-10-01', 2, 1)]), null);
});

test('the calendar is whole weeks from Monday, and tells a day we did not call from a day that went unanswered', () => {
  /* 1 October 2026 is a Thursday. */
  const days = [day('2026-10-01', 2, 2), day('2026-10-02', 2, 1), day('2026-10-04', 2, 0), day('2026-10-05', 2, 2)];
  const { weeks, months } = calendar(days, { length: 1, from: '2026-10-05', to: '2026-10-05' });

  assert.deepEqual(weeks, [
    ['out', 'out', 'out', 'all', 'some', 'quiet', 'none'],
    ['run', 'out', 'out', 'out', 'out', 'out', 'out'],
  ]);
  assert.deepEqual(months, [{ col: 0, label: 'Oct' }]);
  assert.deepEqual(calendar([], null), { weeks: [], months: [] });
});

test('a moment is placed along the record, and never off either end of it', () => {
  assert.equal(along('2026-08-30T00:00:00Z', '2026-09-09T00:00:00Z', '2026-09-04T00:00:00Z'), 0.5);
  assert.equal(along('2026-08-30T00:00:00Z', '2026-09-09T00:00:00Z', '2026-08-01T00:00:00Z'), 0);
  assert.equal(along('2026-08-30T00:00:00Z', '2026-09-09T00:00:00Z', '2027-01-01T00:00:00Z'), 1);
  assert.equal(along('2026-08-30T00:00:00Z', '2026-08-30T00:00:00Z', '2026-08-30T00:00:00Z'), 0);
});

test('each chain has its own first day, and each agent its own cover, drawn the same twice', () => {
  assert.notEqual(recordStart(56), recordStart(97));
  assert.deepEqual(dissolve(374115, 18, 4), dissolve(374115, 18, 4));
  assert.notDeepEqual(dissolve(374115, 18, 4), dissolve(1266, 18, 4));
  const rows = dissolve(7, 200, 4).map((row) => row.filter(Boolean).length);
  assert.ok(rows[0]! < rows[3]!, 'thin at the top, nearly full where it meets the block');
});
