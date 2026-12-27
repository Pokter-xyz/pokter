import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { encodePokterJobEnvelope } from '../src/lib/erc8183/job-envelope';
import { jobPaymentProblem, type FundedJob, type JobEscrow } from '../src/lib/erc8183/job-payment';
import { negotiationContent } from '../src/lib/erc8183/negotiation';
import { signHouseQuote } from '../src/lib/house/quote';
import type { HouseAgentDefinition } from '../src/lib/house/types';
import paid from './fixtures/paid-agent-jobs.json' with { type: 'json' };

const agent = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const stranger = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const U = '0xcE24439F2D9C6a2289F741120FE202248B666666';
const USDT = '0x55d398326f99059fF775485246999027B3197955';
const ROUTER = '0x51895229E12F9876011789B04f8698af06cCD6DA' as Address;
const escrow: JobEscrow = { chainId: 56, commerce: '0xEa4DAa3100A767e86FDEd867729aE7446476EBA6', router: ROUTER, paymentToken: U };
const PRICE = 50_000_000_000_000_000n;
const TASK = 'Where should 1000 USDT earn the most?';

const definition = { slug: 'test-agent', name: 'Test Agent', priceU: 0.05, deliverables: 'An answer.', qualityStandards: 'Sourced.' } as HouseAgentDefinition;

/** The description a hire writes: the agent's signed quote, or Pokter's envelope when there is none. */
async function description({ signer = agent, chainId = 56 as 56 | 97, token = U, quoted = true, priceU = 0.05, now = Date.now() } = {}): Promise<string> {
  const base = { identityChainId: 56, agentTokenId: '1', category: 'yield', provider: agent.address, task: TASK };
  if (!quoted) return encodePokterJobEnvelope(base);
  const quote = await signHouseQuote({ definition: { ...definition, priceU }, account: signer, chainId, paymentToken: token, verifyingContract: escrow.commerce, task: TASK, now });
  const content = negotiationContent(quote as unknown as Record<string, unknown>, TASK)!;
  const anchor = { ...content, negotiation_hash: quote.negotiation_hash, provider_sig: quote.provider_sig };
  return encodePokterJobEnvelope({ ...base, quote: { negotiationHash: quote.negotiation_hash, providerSignature: quote.provider_sig, anchor } });
}

const job = (text: string, over: Partial<FundedJob> = {}): FundedJob => ({ description: text, budget: PRICE, provider: agent.address, evaluator: ROUTER, hook: ROUTER, ...over });

test('real jobs these agents were hired for and paid are all accepted', async () => {
  assert.equal(paid.length, 6);
  for (const { jobId, listPrice, job: real, ...on } of paid) assert.equal(await jobPaymentProblem({ ...(real as unknown as FundedJob), budget: BigInt(real.budget) }, on, listPrice), null, `${on.chainId}/${jobId}`);
});

test('a signed price is owed in full, and paying more is fine', async () => {
  const signed = await description();
  assert.equal(await jobPaymentProblem(job(signed), escrow, 0.05), null);
  assert.equal(await jobPaymentProblem(job(signed, { budget: PRICE * 2n }), escrow, 0.05), null);
  assert.equal(await jobPaymentProblem(job(signed, { budget: PRICE / 5n }), escrow, 0.05), 'This job pays 0.01 $U and the price is 0.05 $U.');
  assert.match((await jobPaymentProblem(job(signed, { budget: PRICE - 1n }), escrow, 0.05))!, /^This job pays /);
});

test('a price the agent signed still stands after the quote expires and the list price rises', async () => {
  const old = await description({ now: Date.now() - 86_400_000 });
  assert.equal(await jobPaymentProblem(job(old), escrow, 0.2), null);
});

test('a job with no signed quote owes the list price, whatever price it claims', async () => {
  const plain = await description({ quoted: false });
  assert.equal(await jobPaymentProblem(job(plain), escrow, 0.05), null);
  const claimed = JSON.stringify({ ...JSON.parse(plain), quote: { negotiationHash: `0x${'1'.repeat(64)}`, providerSignature: `0x${'2'.repeat(130)}`, priceRaw: '1' } });
  for (const text of [plain, claimed]) assert.equal(await jobPaymentProblem(job(text, { budget: 1n }), escrow, 0.05), 'This job pays 0.000000000000000001 $U and the price is 0.05 $U.');
});

test('a token the agent does not take pays nothing', async () => {
  const worthless = { ...escrow, paymentToken: stranger.address };
  assert.match((await jobPaymentProblem(job(await description({ quoted: false })), worthless, 0.05))!, /token this agent does not take/);
  assert.match((await jobPaymentProblem(job(await description()), worthless, 0.05))!, /different token/);
  assert.equal(await jobPaymentProblem(job(await description({ token: USDT })), { ...escrow, paymentToken: USDT }, 0.05), null);
});

test('a quote someone else signed, changed afterwards, or for another chain is refused', async () => {
  assert.match((await jobPaymentProblem(job(await description({ signer: stranger })), escrow, 0.05))!, /signature does not recover/);
  const cheaper = JSON.stringify({ ...JSON.parse(await description()), price: '1' });
  assert.match((await jobPaymentProblem(job(cheaper, { budget: 1n }), escrow, 0.05))!, /hash does not cover/);
  const testnet = await description({ chainId: 97, token: '0xc70B8741B8B07A6d61E54fd4B20f22Fa648E5565' });
  assert.match((await jobPaymentProblem(job(testnet), escrow, 0.05))!, /signed for chain 97/);
});

test('a buyer who names their own evaluator or hook is refused, however much they pay', async () => {
  const signed = await description();
  for (const over of [{ evaluator: stranger.address }, { hook: stranger.address }])
    assert.match((await jobPaymentProblem(job(signed, { ...over, budget: PRICE * 10n }), escrow, 0.05))!, /not settled by the escrow’s own router/);
});
