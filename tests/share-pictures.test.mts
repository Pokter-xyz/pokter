import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';

import { discoverFacts, leaderboardFacts, methodologyFacts, type PictureFacts } from '../src/lib/og/facts';
import { inTime, livePicture } from '../src/lib/og/live-picture';

const values = ({ facts }: PictureFacts) => facts.map((fact) => fact.value);

test('a picture prints the figures it was given', () => {
  assert.deepEqual(values(discoverFacts({ hireable: 79, priced: 87 })), ['79', '87', 'Per job']);
  assert.deepEqual(values(leaderboardFacts({ settled: 3, buyers: 2 })).slice(0, 2), ['3', '2']);
  assert.deepEqual(values(methodologyFacts({ called: 3128, answered: 2969 })), ['3,128', '2,969', '95%']);
  assert.ok(discoverFacts({ hireable: 79, priced: 87 }).figures && leaderboardFacts({ settled: 3, buyers: 2 }).figures && methodologyFacts({ called: 10, answered: 1 }).figures);
});

/*
 * A picture travels without the page around it: "0 settled" or a dash reads
 * as a finding about the chain, when it means Pokter could not read a count.
 */
test('a figure that is missing or nought is never drawn as a dash or a nought', () => {
  for (const missing of [null, undefined, 0, Number.NaN]) {
    for (const picture of [
      discoverFacts({ hireable: missing, priced: missing }),
      discoverFacts({ hireable: 5, priced: missing }),
      leaderboardFacts({ settled: missing, buyers: missing }),
      leaderboardFacts({ settled: 5, buyers: missing }),
      methodologyFacts({ called: missing, answered: missing }),
      methodologyFacts({ called: 5, answered: missing }),
    ]) {
      assert.equal(picture.facts.length, 3);
      for (const value of values(picture)) assert.doesNotMatch(value, /^[—–-]?$|^0%?$|NaN|null|undefined/);
      assert.equal(picture.figures, false, 'a picture missing a figure must not be kept');
    }
  }
});

test('a slow or failed read stops the picture waiting', async () => {
  assert.equal(await inTime(Promise.resolve(7), 50), 7);
  assert.equal(await inTime(Promise.reject(new Error('registry down')), 50), null);
  assert.equal(await inTime(new Promise<number>(() => {}), 10), null);
});

test('a complete picture is drawn once; one without its figures is drawn again next time', async () => {
  let reads = 0;
  const ask = (name: string, figures: boolean) =>
    livePicture(name, async () => { reads++; return { facts: [], figures }; }, () => createElement('div', { style: { display: 'flex' } }, 'x'));

  const first = await ask('kept', true);
  assert.equal(first.headers.get('content-type'), 'image/png');
  assert.deepEqual([...new Uint8Array(await first.arrayBuffer()).slice(1, 4)], [...Buffer.from('PNG')]);
  await ask('kept', true);
  assert.equal(reads, 1);

  reads = 0;
  assert.equal((await ask('missing', false)).status, 200);
  assert.ok((await (await ask('missing', false)).arrayBuffer()).byteLength > 0);
  assert.equal(reads, 2);
});
