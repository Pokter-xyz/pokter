import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';

import { erc8183Addresses } from '@altananetwork/sdk';
import { keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import * as example from '../public/examples/hire-from-code.mjs';
import { canonicalJson, negotiationContent, negotiationTermsBound } from '../src/lib/erc8183/negotiation';
import { POLICY_OVERRIDES } from '../src/lib/erc8183/policy-override';
import { HIRE_FROM_CODE } from '../src/lib/guides/hire-from-code';
import { HOUSE_MAINNET_AGENT_IDS, HOUSE_TESTNET_AGENT_IDS } from '../src/lib/house/wallets';
import { knownTokens } from '../src/lib/network/tokens';
import { IDENTITY_REGISTRY } from '../src/lib/reviews/onchain';

/*
 * The example a developer downloads and gives a wallet to. It stands alone,
 * so it carries its own copies of addresses and of the signing rules; these
 * hold those copies to the ones the marketplace runs on, and hold it to
 * refusing every price it should not pay.
 */

const { NETWORKS, checkSignedPrice, openAnswer } = example;
const agent = privateKeyToAccount(`0x${'41'.repeat(32)}`);
const network = NETWORKS.testnet;
const NOW = Date.UTC(2026, 11, 23, 12);
const task = 'Check the token [CAKE] before a buy — is it safe?';

/** A reply signed the way BNB's agent SDK signs one: the hash of the canonical terms, as text. */
async function signed(over: Record<string, unknown> = {}, form: 'text' | 'raw' = 'text', by = agent) {
  const content = negotiationContent({
    request: { task_description: task },
    response: { accepted: true, terms: { deliverables: 'A JSON answer', quality_standards: 'Read-only', price: '50000000000000000', currency: network.token.address } },
    negotiated_at: Math.floor(NOW / 1000),
    quote_expires_at: Math.floor(NOW / 1000) + 900,
    chain_id: network.chain.id,
    verifying_contract: network.escrow,
  })!;
  const terms = { ...content, ...over };
  const hash = keccak256(toBytes(canonicalJson(terms)));
  const signature = await by.signMessage({ message: form === 'text' ? hash : { raw: hash } });
  return { ...terms, negotiation_hash: hash, provider_sig: signature };
}
const check = (signedQuote: unknown, over: Record<string, unknown> = {}) => checkSignedPrice({ signedQuote, task, provider: agent.address, network, maxPrice: 0.05, now: NOW, ...over } as never);

test('a price the agent signed for this task, inside the limit, is accepted in either signing form', async () => {
  assert.equal(await check(await signed()), 50_000_000_000_000_000n, 'exactly at the limit');
  assert.equal(await check(await signed({}, 'raw')), 50_000_000_000_000_000n);
});

test('everything it should not pay is refused before a transaction exists', async () => {
  const other = privateKeyToAccount(`0x${'42'.repeat(32)}`);
  const quote = await signed();
  await assert.rejects(check(quote, { maxPrice: 0.049 }), /asks 0\.05 .* your limit is 0\.049\. Nothing was paid/);
  await assert.rejects(check({ ...quote, price: '1' }), /does not match its own terms/, 'a price changed after signing');
  await assert.rejects(check(await signed({}, 'text', other)), /not signed by/, 'signed by some other wallet');
  await assert.rejects(check(quote, { provider: other.address }), /not signed by/);
  await assert.rejects(check(await signed({ task: 'Something else' })), /different task/);
  await assert.rejects(check(await signed({ chain_id: 56 })), /another network or escrow/);
  await assert.rejects(check(await signed({ verifying_contract: NETWORKS.mainnet.escrow })), /another network or escrow/);
  await assert.rejects(check(await signed({ chain_id: undefined })), /another network or escrow/, 'a price bound to no network could be replayed on another');
  await assert.rejects(check(await signed({ currency: NETWORKS.mainnet.token.address })), /another token/);
  await assert.rejects(check(await signed({ quote_expires_at: Math.floor(NOW / 1000) + 60 })), /expired, or is about to/);
  await assert.rejects(check(await signed({ quote_expires_at: undefined })), /expired/);
  await assert.rejects(check(await signed({ price: '0' })), /Nothing was paid/);
  await assert.rejects(check(null), /does not sign its price in the standard/);
});

test('its signing rules are the marketplace’s, character for character', async () => {
  const awkward = { b: 'é — “quoted” 🟢', a: [{ z: 1, y: null }], n: 1.5 };
  assert.equal(example.canonicalJson(awkward), canonicalJson(awkward));
  const { negotiation_hash: hash } = await signed();
  assert.ok(negotiationTermsBound({ negotiation_hash: hash, request: { task_description: task }, response: { accepted: true, terms: { deliverables: 'A JSON answer', quality_standards: 'Read-only', price: '50000000000000000', currency: network.token.address } }, negotiated_at: Math.floor(NOW / 1000), quote_expires_at: Math.floor(NOW / 1000) + 900, chain_id: 97, verifying_contract: network.escrow }));
});

test('an answer counts only when it is the one committed on chain', () => {
  const delivery = { version: 1, response: { content: '{"verdict":"Caution"}', content_type: 'application/json' } };
  const text = JSON.stringify(delivery, null, 2);
  const canonical = keccak256(toBytes(canonicalJson(delivery)));
  assert.deepEqual(openAnswer(text, canonical), { answer: { verdict: 'Caution' } }, 'hashed as BNB’s SDK hashes it');
  assert.deepEqual(openAnswer(text, keccak256(toBytes(text))), { answer: { verdict: 'Caution' } }, 'or as the bytes served');
  assert.throws(() => openAnswer(text.replace('Caution', 'Safe'), canonical), /does not match the hash/);
  const words = { response: { content: 'Plain words' } };
  assert.deepEqual(openAnswer(JSON.stringify(words), keccak256(toBytes(JSON.stringify(words)))), { answer: 'Plain words' });
});

test('its addresses are the ones the marketplace uses, and it starts on testnet', () => {
  for (const [name, chainId] of [['testnet', 97], ['mainnet', 56]] as const) {
    const mine = NETWORKS[name];
    const ours = { ...erc8183Addresses(chainId), ...(POLICY_OVERRIDES[chainId] ? { policy: POLICY_OVERRIDES[chainId] } : {}) };
    assert.equal(mine.chain.id, chainId);
    assert.equal(mine.escrow.toLowerCase(), ours.commerce.toLowerCase(), `${name} escrow`);
    assert.equal(mine.router.toLowerCase(), ours.router.toLowerCase(), `${name} router`);
    assert.equal(mine.policy.toLowerCase(), ours.policy.toLowerCase(), `${name} policy`);
    assert.equal(mine.registry.toLowerCase(), IDENTITY_REGISTRY[chainId]!.toLowerCase(), `${name} registry`);
    const token = knownTokens(chainId).find((t) => t.address.toLowerCase() === mine.token.address.toLowerCase());
    assert.equal(token?.decimals, mine.token.decimals, `${name} token is one the escrow takes`);
  }
  assert.equal(NETWORKS.mainnet.agentId, HOUSE_MAINNET_AGENT_IDS.touchstone);
  assert.equal(NETWORKS.testnet.agentId, HOUSE_TESTNET_AGENT_IDS.touchstone);
});

test('the guide shows code the example really has', () => {
  assert.ok(existsSync(new URL(`../public${HIRE_FROM_CODE.file}`, import.meta.url)), 'the file it tells people to download');
  const named = /import \{ ([^}]+) \} from '\.\/hire-from-code\.mjs'/.exec(HIRE_FROM_CODE.inYourAgent)![1]!.split(', ');
  assert.deepEqual(named, ['hire', 'readAnswer', 'NETWORKS']);
  for (const name of named) assert.ok(name in example, name);
  assert.match(HIRE_FROM_CODE.inYourAgent, /NETWORKS\.testnet;/, 'copied as it is, it spends test tokens');
  assert.doesNotMatch(HIRE_FROM_CODE.env, /NETWORK=mainnet/);
  assert.doesNotMatch(HIRE_FROM_CODE.env, /0x[0-9a-fA-F]/, 'no key, not even an example one');
});
