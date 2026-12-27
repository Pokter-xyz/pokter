import assert from 'node:assert/strict';
import test from 'node:test';

import { monthName, monthSentence } from '../src/features/reports/words';
import { repeatBuyers } from '../src/lib/reports/repeat-buyers';

const at = (iso: string) => Date.parse(iso) / 1000;
const hire = (client: string, provider: string, iso: string) => ({ client, provider, submittedAt: at(iso) });
const NOW = Date.parse('2026-12-27T12:00:00Z');
const report = (hires: ReturnType<typeof hire>[], team: string[] = []) => repeatBuyers(hires, { team: new Set(team), now: NOW });

test('a wallet is new in its first month and came back in every later month it hires', () => {
  const { months, wallets, cameBack } = report([
    hire('ann', 'x', '2026-10-02T00:00:00Z'),
    hire('ann', 'x', '2026-10-20T00:00:00Z'),
    hire('bob', 'x', '2026-10-31T23:59:59Z'),
    hire('ann', 'y', '2026-11-01T00:00:00Z'),
    hire('ann', 'y', '2026-12-01T00:00:00Z'),
    hire('cat', 'y', '2026-12-05T00:00:00Z'),
  ]);
  assert.deepEqual(months.map((m) => [m.month, m.returning, m.first, m.jobs]), [
    ['2026-10', 0, 2, 3],
    ['2026-11', 1, 0, 1],
    ['2026-12', 1, 1, 2],
  ]);
  assert.deepEqual([wallets, cameBack], [3, 1], 'hiring twice in one month is not coming back in a later one');
});

test('a month nobody hired in is a row of zeros, up to the month it is now', () => {
  const { months } = report([hire('ann', 'x', '2026-09-02T00:00:00Z'), hire('ann', 'x', '2026-11-02T00:00:00Z')]);
  assert.deepEqual(months.map((m) => [m.month, m.returning + m.first]), [['2026-09', 1], ['2026-10', 0], ['2026-11', 1], ['2026-12', 0]]);
});

test('the months run on past a year’s end', () => {
  const { months } = repeatBuyers([hire('ann', 'x', '2026-12-30T00:00:00Z')], { team: new Set(), now: Date.parse('2027-02-01T00:00:00Z') });
  assert.deepEqual(months.map((m) => m.month), ['2026-12', '2027-01', '2027-02']);
});

test('jobs Pokter’s team paid for, or a wallet paid itself, are left out and said', () => {
  const { months, wallets, leftOut } = report(
    [hire('pokter', 'x', '2026-12-01T00:00:00Z'), hire('x', 'x', '2026-12-02T00:00:00Z'), hire('ann', 'x', '2026-12-03T00:00:00Z')],
    ['pokter'],
  );
  assert.deepEqual([wallets, months[0].jobs, leftOut], [1, 1, { team: 1, self: 1 }]);
});

test('a returning wallet that is also paid as an agent is counted as one', () => {
  const { months } = report([
    hire('ann', 'x', '2026-11-01T00:00:00Z'),
    hire('bob', 'x', '2026-11-01T00:00:00Z'),
    hire('ann', 'x', '2026-12-01T00:00:00Z'),
    hire('bob', 'ann', '2026-12-01T00:00:00Z'),
  ]);
  assert.deepEqual([months[1].returning, months[1].returningSellers], [2, 1]);
});

test('with no hire there is nothing to show', () => {
  assert.deepEqual(report([]), { months: [], wallets: 0, cameBack: 0, leftOut: { team: 0, self: 0 } });
});

test('a month reads as a sentence, whatever its counts', () => {
  const month = { month: '2026-11', returning: 7, first: 4, jobs: 109, returningSellers: 3 };
  assert.equal(monthSentence(month), 'In November 2026, 11 wallets hired an agent, and 7 had hired in an earlier month too. Of those 7, 3 are also paid as an agent.');
  assert.equal(monthSentence({ ...month, returningSellers: 0 }), 'In November 2026, 11 wallets hired an agent, and 7 had hired in an earlier month too.');
  assert.equal(monthSentence({ ...month, returning: 0, first: 1, returningSellers: 0 }), 'In November 2026, 1 wallet hired an agent, and none of them had hired in an earlier month.');
  assert.equal(monthSentence({ ...month, returning: 0, first: 0 }), 'In November 2026, no wallet hired an agent.');
  assert.equal(monthName('2026-09', 'short'), 'Sep 2026');
});
