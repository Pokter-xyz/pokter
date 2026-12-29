import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleBrief } from '../src/lib/erc8183/sample-enquiry';
import { HOUSE_AGENTS } from '../src/lib/house/registry';

/*
 * The retry exists for agents that decline the generic enquiry because it
 * names nothing to price. A sample brief no agent in its category would
 * accept would only trade one refusal for another, so each is checked
 * against Pokter's own agent in that category, which refuses an
 * incomplete brief before quoting.
 */
test('every category sample is a brief its category accepts', () => {
  for (const agent of HOUSE_AGENTS) {
    const brief = sampleBrief(agent.category);
    assert.ok(brief, `${agent.slug}: a sample for ${agent.category}`);
    if (agent.category === 'research') {
      // Research is asked of agents with any subject, so its sample is a
      // general one. Pokter's own two each cover a single subject and
      // correctly decline it.
      assert.notEqual(agent.check(brief), null);
      assert.equal(agent.check(agent.skill.examples[0]), null);
      continue;
    }
    assert.equal(agent.check(brief), null, `${agent.slug} should accept: ${brief}`);
    assert.match(brief, /0x[0-9a-fA-F]{40}/, 'names a real address, not a placeholder');
  }
});

test('an unclassified agent is not asked a guessed question', () => {
  assert.equal(sampleBrief('unclassified'), null);
});

/*
 * Both name a wallet whose owner can close the position at any time, so the
 * address gets replaced now and then. Replacing it in one place would leave
 * the other answering that there is nothing to report.
 */
test('a sample that names a wallet names the one its agent publishes', () => {
  const wallet = (brief: string | null | undefined) => brief?.match(/0x[0-9a-fA-F]{40}/)?.[0];
  for (const slug of ['brinkwatch', 'centreline']) {
    const agent = HOUSE_AGENTS.find((candidate) => candidate.slug === slug);
    assert.ok(agent, slug);
    const published = wallet(agent.skill.examples[0]);
    assert.ok(published, `${slug}: the example names a wallet`);
    assert.equal(wallet(sampleBrief(agent.category)), published, slug);
  }
});
