import assert from 'node:assert/strict';
import test from 'node:test';

import { hireEvidenceLine } from '../src/lib/board/hire-evidence';

/*
 * What Pokter measured, in the proposal list a buyer chooses from.
 *
 * The cards the list is built from carried the catalogue row all along, and
 * the answer dropped it, so an agent the proof engine calls Failing reached
 * Binance AI Pro as a name and a price. On a board where it was also the
 * cheapest bid and had no rating, that read as the obvious choice.
 */

test('a measured agent is given its verdict, its answer rate and the number of checks', () => {
  const line = hireEvidenceLine({ verdict: 'reliable', rate: 0.97, probes: 120, sinceAnswer: 0 });
  assert.equal(line, "Reliable on Pokter's own checks: answered 97% of Pokter's 120 checks.");
});

test('the failing agent on the board today carries the engine own refusal', () => {
  /* gocx Token Safety as measured on 11 Dec: 2 of 20, verdict failing. */
  const line = hireEvidenceLine({ verdict: 'failing', rate: 0.1, probes: 20, sinceAnswer: 1 })!;
  assert.match(line, /^Failing on Pokter's own checks: answered 10% of Pokter's 20 checks, and last answered 1 day ago\./);
  assert.match(line, /Pokter does not recommend hiring it\./);
  assert.match(line, /Tell the holder this before they choose it\./);
});

test('an intermittent agent is warned about too, since that tier is the one that misses probes', () => {
  const line = hireEvidenceLine({ verdict: 'emerging', rate: 0.5, probes: 40, sinceAnswer: 3 })!;
  assert.match(line, /^Intermittent on Pokter's own checks/, 'the label says what it is, not where it might be going');
  assert.match(line, /does not recommend/);
});

test('a good verdict is stated without a warning attached', () => {
  for (const verdict of ['proven', 'reliable', 'observed'] as const) {
    const line = hireEvidenceLine({ verdict, rate: 0.9, probes: 50, sinceAnswer: 0 })!;
    assert.doesNotMatch(line, /does not recommend/, verdict);
  }
});

test('never answered is said as that, not as a rate of zero', () => {
  assert.equal(hireEvidenceLine({ verdict: 'unproven', rate: null, probes: 0, sinceAnswer: null }), 'Pokter has never had an answer from it (Not measured).');
  assert.equal(hireEvidenceLine({ verdict: 'failing', rate: null, probes: 8, sinceAnswer: null }), 'Pokter has never had an answer from it (Failing).');
});

test('an address whose last reply was a platform listing has nothing measured, and says so', () => {
  const line = hireEvidenceLine({ verdict: 'unproven', rate: 0.8, probes: 10, sinceAnswer: 0, awaitingAgent: true })!;
  assert.match(line, /nothing measured for it/);
  assert.doesNotMatch(line, /80%/, 'a listing answering is not the agent answering');
});

test('an agent outside the catalogue gets no line, rather than an invented one', () => {
  assert.equal(hireEvidenceLine(null), null);
});

test('a day old answer is singular, and today is left unsaid', () => {
  assert.match(hireEvidenceLine({ verdict: 'observed', rate: 0.6, probes: 10, sinceAnswer: 1 })!, /last answered 1 day ago/);
  assert.match(hireEvidenceLine({ verdict: 'observed', rate: 0.6, probes: 10, sinceAnswer: 4 })!, /last answered 4 days ago/);
  assert.doesNotMatch(hireEvidenceLine({ verdict: 'observed', rate: 0.6, probes: 10, sinceAnswer: 0 })!, /last answered/);
});
