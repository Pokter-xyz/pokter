import assert from 'node:assert/strict';
import test from 'node:test';

import { orderProposals, repliesPoorly, type ProposalFacts } from '../src/lib/briefs/proposal-order';
import { HOUSE_AGENT_WALLETS } from '../src/lib/house/wallets';
import type { Verdict } from '../src/lib/proof/engine';

/*
 * A buyer reads the proposals on a request from the top and pays one of
 * them. An agent that seldom replies must not be the first one read for
 * being a cent cheaper, and the order must not favour the agents Pokter
 * runs itself.
 */

const BUILDER = '0x00000000000000000000000000000000000000aa' as const;

function proposal(id: string, over: Partial<ProposalFacts['bid']> & { price?: string; verdict?: Verdict | null; outsideCompleted?: number } = {}): ProposalFacts {
  const { price = '0.05', verdict = 'reliable', outsideCompleted = 0, ...bid } = over;
  return {
    bid: { id, priceU: Number(price), priceRaw: String(BigInt(Math.round(Number(price) * 1e6)) * 10n ** 12n), deliverDays: 1, bidder: BUILDER, placedAt: '2026-12-09T12:00:00.000Z', ...bid },
    verdict,
    outsideCompleted,
  };
}
const order = (items: ProposalFacts[], chosen: string | null = null) => orderProposals(items, (x) => x, chosen).map((x) => x.bid.id);

test('an agent that seldom replies goes last, however little it asks', () => {
  const failing = proposal('failing', { price: '0.04', verdict: 'failing' });
  const intermittent = proposal('intermittent', { price: '0.01', verdict: 'emerging' });
  const reliable = proposal('reliable', { price: '0.05' });
  assert.equal(order([failing, intermittent, reliable])[0], 'reliable');
  assert.deepEqual(order([failing, reliable]), ['reliable', 'failing']);
});

test('an agent with too little measured sits between: not vouched for, and not marked down', () => {
  const items = [
    proposal('failing', { price: '0.01', verdict: 'failing' }),
    proposal('unlisted', { price: '0.02', verdict: null }),
    proposal('observed', { price: '0.03', verdict: 'observed' }),
    proposal('unproven', { price: '0.04', verdict: 'unproven' }),
    proposal('proven', { price: '0.09', verdict: 'proven' }),
  ];
  assert.deepEqual(order(items), ['proven', 'unlisted', 'observed', 'unproven', 'failing']);
  assert.deepEqual([null, 'observed', 'unproven', 'reliable', 'proven'].map((v) => repliesPoorly(v as Verdict | null)), [false, false, false, false, false]);
});

test('between agents that reply as well, the lower price comes first, even over more completed jobs', () => {
  const cheaper = proposal('cheaper', { price: '0.05', outsideCompleted: 0 });
  const busier = proposal('busier', { price: '0.08', outsideCompleted: 3 });
  assert.deepEqual(order([busier, cheaper]), ['cheaper', 'busier']);
});

test('prices are compared exactly, not as rounded figures', () => {
  const one = proposal('one', { priceU: 0.05, priceRaw: '50000000000000001' });
  const other = proposal('other', { priceU: 0.05, priceRaw: '50000000000000000' });
  assert.deepEqual(order([one, other]), ['other', 'one']);
});

test('at one price, completed jobs for outside buyers decide, then the sooner delivery', () => {
  const jobs = proposal('jobs', { outsideCompleted: 1, deliverDays: 2 });
  const soon = proposal('soon', { deliverDays: 1 });
  const later = proposal('later', { deliverDays: 2 });
  assert.deepEqual(order([later, soon, jobs]), ['jobs', 'soon', 'later']);
});

test('a full tie goes to the outside builder over an agent Pokter runs, though Pokter’s proposed first', () => {
  const house = proposal('house', { bidder: HOUSE_AGENT_WALLETS.touchstone, placedAt: '2026-12-04T19:14:49.849Z' });
  const builder = proposal('builder', { placedAt: '2026-12-09T15:49:14.193Z' });
  assert.deepEqual(order([house, builder]), ['builder', 'house']);
  /* And Pokter's own agent is marked down for not replying like any other. */
  assert.deepEqual(order([{ ...house, verdict: 'failing' }, proposal('dearer', { price: '1' })]), ['dearer', 'house']);
});

test('two proposals alike in everything keep the order they were sent in', () => {
  const first = proposal('first', { placedAt: '2026-12-01T00:00:00.000Z' });
  const second = proposal('second', { placedAt: '2026-12-02T00:00:00.000Z' });
  assert.deepEqual(order([second, first]), ['first', 'second']);
});

test('the chosen proposal is first, whatever its record: it is the one being hired', () => {
  const chosen = proposal('chosen', { price: '0.09', verdict: 'failing' });
  assert.deepEqual(order([proposal('reliable'), chosen], 'chosen'), ['chosen', 'reliable']);
});
