import assert from 'node:assert/strict';
import test from 'node:test';

import { exampleLabels, withWalletPlaceholder } from '../src/lib/hire/example-chips';
import { checkExampleWallets, placeholderIssue } from '../src/lib/hire/example-wallet';
import { templatesFromSkills } from '../src/lib/hire/taskTemplates';
import { brinkwatch } from '../src/lib/house/agents/brinkwatch';
import { centreline } from '../src/lib/house/agents/centreline';
import { touchstone } from '../src/lib/house/agents/touchstone';

/*
 * An example's token is not an example's wallet. Touchstone's card names
 * CAKE, and asking about CAKE offered to replace it with the buyer's own
 * wallet. The same check must go on stopping a report about a stranger's
 * position, which is what it is for (tests/example-wallet.test.mts).
 */
const CAKE = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
const TOKEN_CARD = touchstone.skill.examples;
const LOAN_CARD = brinkwatch.skill.examples;
const LOAN_WALLET = LOAN_CARD[0].match(/0x[0-9a-fA-F]{40}/)![0];
const flagged = (task: string, examples: readonly string[]) => checkExampleWallets(task, examples).exampleWallets;

test('asking a token checker about the token in its example is not a brief about somebody’s wallet', () => {
  for (const brief of [
    `Is ${CAKE} safe to buy?`,
    `is ${CAKE.toLowerCase()} a honeypot`,
    `Buy tax and sell tax of ${CAKE}`,
    `Check token address ${CAKE}`,
    `What about ${CAKE}?`,
    CAKE,
    TOKEN_CARD[0],
  ]) assert.deepEqual(flagged(brief, TOKEN_CARD), [], brief);
});

test('a loan or position agent’s example wallet is still caught, however the brief is worded', () => {
  for (const brief of [
    LOAN_CARD[0],
    `What about ${LOAN_WALLET}?`,
    LOAN_WALLET,
    `Venus health factor for ${LOAN_WALLET}, and is it safe to buy more?`,
    `Check the token balances of wallet ${LOAN_WALLET}`,
  ]) assert.deepEqual(flagged(brief, LOAN_CARD), [LOAN_WALLET.toLowerCase()], brief);
  const position = centreline.skill.examples[0];
  assert.deepEqual(flagged(position, centreline.skill.examples), [position.match(/0x[0-9a-fA-F]{40}/)![0].toLowerCase()]);
});

test('the brief’s own words outrank the card’s', () => {
  assert.deepEqual(flagged(`Which tokens in my wallet ${CAKE} are risky?`, TOKEN_CARD), [CAKE.toLowerCase()], 'called a wallet here');
  const mixed = [`Check token ${CAKE}`, `Portfolio of ${CAKE}`];
  assert.deepEqual(flagged(`Look at ${CAKE}`, mixed), [CAKE.toLowerCase()], 'a card that uses it both ways settles nothing');
});

test('a token question in one sentence does not excuse a wallet in another', () => {
  const brief = `Report on ${LOAN_WALLET}. Is ${CAKE} a honeypot?`;
  assert.deepEqual(flagged(brief, [...LOAN_CARD, `Report on ${LOAN_WALLET}`]), [LOAN_WALLET.toLowerCase()]);
});

test('a blank token is asked for as a token, and a blank wallet as a wallet', () => {
  assert.deepEqual(TOKEN_CARD.map(withWalletPlaceholder), [
    TOKEN_CARD[0],
    'Is [token address] a honeypot? What are its taxes?',
    'Token safety check for [token address]',
  ]);
  assert.equal(placeholderIssue('Token safety check for [token address]'), 'replace [token address] with the token to check');
  assert.equal(placeholderIssue('Is 0x… a honeypot?'), 'replace “0x…” with the token to check');
  assert.equal(placeholderIssue(withWalletPlaceholder(LOAN_CARD[0])), 'replace [wallet address] with the wallet to check');
  assert.equal(placeholderIssue('How close is 0x… to liquidation?'), 'replace “0x…” with the wallet to check');
  assert.equal(placeholderIssue(TOKEN_CARD[0]), null);
  assert.equal(checkExampleWallets('Token safety check for [token address]', TOKEN_CARD).placeholder, true, 'and it holds the request back until filled');
});

test('Touchstone’s three examples each have a name that reads as a whole', () => {
  const templates = templatesFromSkills([{ name: touchstone.skill.name, kind: 'paid', examples: TOKEN_CARD }]);
  assert.deepEqual(exampleLabels(templates.map((t) => t.task)), ['Safe to buy', 'Honeypot check', 'Token safety']);
});

test('a label taken from an example’s own words shows the gap instead of closing over it', () => {
  assert.deepEqual(exampleLabels(['Report on 0x…']), ['Report on …']);
  assert.deepEqual(exampleLabels(['Is 0x… listed anywhere? Which exchanges?']), ['Is … listed anywhere?…']);
  assert.ok(exampleLabels(['Tell me everything about 0x… today and tomorrow']).every((l) => !/…\s*…/.test(l)));
});
