import assert from 'node:assert/strict';
import test from 'node:test';

/*
 * A mainnet hire page offers testnet by handing over to the agent's own
 * testnet registration. Pokter's own agents are known without 8004scan, so
 * their pages keep testnet while its agent list is down: here it cannot be
 * reached at all.
 */
process.env.SCAN_BASE_URL = 'http://127.0.0.1:9/api/v1';

const { ownRegistration } = await import('../../src/lib/agents/own-registration');
const { HOUSE_AGENT_WALLETS, HOUSE_MAINNET_AGENT_IDS, HOUSE_TESTNET_AGENT_IDS, houseRegistrationOn } = await import('../../src/lib/house/wallets');

test('each of Pokter’s agents finds its own registration on the other chain without 8004scan', async () => {
  for (const [slug, mainnet] of Object.entries(HOUSE_MAINNET_AGENT_IDS)) {
    const owner = HOUSE_AGENT_WALLETS[slug];
    const testnet = HOUSE_TESTNET_AGENT_IDS[slug];
    assert.ok(testnet, `${slug} has a testnet registration`);
    assert.deepEqual(await ownRegistration(97, owner, `${slug} by Pokter`, 56, mainnet), { chainId: 97, tokenId: testnet });
    assert.deepEqual(await ownRegistration(56, owner.toLowerCase(), `${slug} by Pokter`, 97, testnet), { chainId: 56, tokenId: mainnet }, 'and back, whatever the address case');
  }
});

test('an agent that is not one of Pokter’s own is still looked up, and an unreachable index finds nothing', async () => {
  const outsider = '0x1111111111111111111111111111111111111111';
  assert.equal(await ownRegistration(97, outsider, 'Some agent', 56, '12345'), null);
  /* Another agent a house wallet happens to own is not taken for the house agent's twin. */
  assert.equal(await ownRegistration(97, HOUSE_AGENT_WALLETS.brinkwatch, 'Something else', 56, '999999'), null);
  assert.equal(houseRegistrationOn(97, outsider), null);
  assert.equal(houseRegistrationOn(1, HOUSE_AGENT_WALLETS.brinkwatch), null, 'only BNB Chain and its testnet');
});
