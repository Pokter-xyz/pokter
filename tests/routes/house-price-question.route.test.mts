import assert from 'node:assert/strict';
import test from 'node:test';

/*
 * Which briefs each of Pokter's agents will price, before anyone pays. The
 * handler behind their address signs exactly when this returns null.
 */

const { HOUSE_AGENTS } = await import('../../src/lib/house/registry');
const { refusalToPrice } = await import('../../src/lib/house/rpc-enquiry');

test('every agent prices a plain question about its price, and its own first example', () => {
  for (const agent of HOUSE_AGENTS)
    for (const brief of ['Quote your standard deliverable so a buyer can see the price before hiring.', 'How much do you charge?', agent.skill.examples[0]!])
      assert.equal(refusalToPrice(agent, brief), null, `${agent.slug}: ${brief}`);
});

test('no agent prices a job it cannot do, however the brief begins', () => {
  for (const agent of HOUSE_AGENTS)
    for (const brief of ['How much would it take to paint my fence?', 'Price a holiday in Lagos for two', 'Quote me a poem about rain']) {
      const refusal = refusalToPrice(agent, brief);
      assert.ok(refusal?.error && refusal.need, `${agent.slug}: ${brief}`);
    }
});
