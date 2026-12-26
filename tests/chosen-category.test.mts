import assert from 'node:assert/strict';
import test from 'node:test';

import { CATEGORIES, categorySignalSource, chosenCategory, classify, scoreCategories, type ClassifiableAgent } from '../src/lib/agents/categories';

const agent = (over: Record<string, unknown>) =>
  ({ chain_id: 56, token_id: '1', name: 'Acme', description: 'Does useful work.', ...over }) as unknown as ClassifiableAgent;

test('every category the listing form offers is where the agent is listed', () => {
  for (const { id, label } of CATEGORIES) {
    /* What the form writes: the same one id in both fields. */
    const listed = agent({ tags: [id], categories: [id] });
    assert.equal(classify(listed), id);
    assert.equal(categorySignalSource(listed, id), 'declared');
    assert.equal(classify(agent({ categories: [id] })), id, `${id} in categories alone`);
    assert.equal(classify(agent({ tags: [id] })), id, `${id} in tags alone`);
    assert.equal(classify(agent({ categories: [label] })), id, `written as "${label}"`);
  }
});

test('the choice wins over what else the description covers', () => {
  const lending = agent({ description: 'Research on liquidation risk and collateral ratios across lending markets.', categories: ['research'] });
  assert.equal(classify({ ...lending, categories: [] } as ClassifiableAgent), 'health-factor');
  assert.equal(classify(lending), 'research');
});

test('a choice the text never mentions gives way to the work the text names', () => {
  /* 97/2605 on 26 December: registered as grid trading, and it plans rebalancing. */
  const honeyglass = agent({
    name: 'Honeyglass',
    description: "A drift-threshold rebalancing plan for a BNB/USDT portfolio. It reports each asset's current vs. target weight and the drift.",
    tags: ['grid-trading'],
    categories: ['grid-trading'],
  });
  assert.equal(chosenCategory(honeyglass), null);
  assert.equal(classify(honeyglass), 'rebalancing');
});

test('a name written another way is still the same choice', () => {
  assert.equal(chosenCategory(agent({ categories: ['health_factor', 'Health Factor'] })), 'health-factor');
});

test('one name among other labels, or a malformed field, is not a choice', () => {
  assert.equal(chosenCategory(agent({ categories: ['yield', 'trading'] })), null);
  assert.equal(chosenCategory(agent({ categories: ['defi', 'research'] })), null);
  assert.equal(chosenCategory(agent({ tags: ['risk-report', 'research'] })), null);
  assert.equal(chosenCategory(agent({ categories: 'yield', tags: [7, null] })), null);
  assert.equal(chosenCategory(agent({ categories: [{ id: 'yield' }] })), null);
  assert.equal(chosenCategory(agent({})), null);
});

test('choosing a category does not raise the score an agent is ranked by', () => {
  const plain = agent({ description: 'Compares places to put idle stablecoins.' });
  const chose = { ...plain, categories: ['yield'] } as ClassifiableAgent;
  assert.deepEqual(scoreCategories(chose), scoreCategories(plain));
});
