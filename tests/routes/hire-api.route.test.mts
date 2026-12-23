import assert from 'node:assert/strict';
import test from 'node:test';

import { announceFromCode, jobForCode, quoteForCode } from '../../src/lib/api/hire';

/*
 * The calls a developer's program makes to hire an agent. Each passes through
 * to the route the hire page uses, stood in for here, so these hold what the
 * public form adds: it refuses to guess which money, never passes on a price
 * for another network or token, and says plainly what was recorded.
 */

const USDT = '0x55d398326f99059fF775485246999027B3197955';
const PROVIDER = '0x071044a5A92F6C90cf9D08D5059921da734D19e7';
const ask = { chainId: 56, tokenId: '374115', escrowChainId: 56, paymentToken: USDT, task: 'Check a token' };
const post = (body: unknown) => new Request('https://pokter.xyz/api/v1/quotes', { method: 'POST', headers: { 'content-type': 'application/json', 'fly-client-ip': '203.0.113.9' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

const anchor = { version: 1, task: 'Check a token', price: '50000000000000000', negotiation_hash: '0xabc', provider_sig: '0xdef' };
const quoted = (over: Record<string, unknown> = {}) => ({
  task: 'Check a token',
  escrowChainId: 56,
  token: { address: USDT, symbol: 'USDT', decimals: 18, chainId: 56, disclosure: null },
  quote: { priceRaw: '50000000000000000', signer: PROVIDER, expiresAt: '2026-12-23T20:43:44.000Z', anchor },
  ...over,
});
const answering = (body: unknown, status = 200) => {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  return { seen, route: async (request: Request) => { seen.push({ url: request.url, headers: request.headers, body: await request.json() }); return Response.json(body, { status }); } };
};

test('a price comes back with the agent’s signed terms whole, asked for as the caller', async () => {
  const { seen, route } = answering(quoted());
  const { status, body } = await quoteForCode(post(ask), route);
  assert.equal(status, 200);
  assert.deepEqual(body.signedQuote, anchor, 'nothing added or dropped: the caller checks its hash');
  assert.equal(body.provider, PROVIDER);
  assert.deepEqual((body.price as { raw: string }).raw, '50000000000000000');
  assert.deepEqual(seen[0]!.body, { chainId: 56, tokenId: '374115', task: 'Check a token', escrowChainId: 56, preferredToken: USDT });
  assert.equal(seen[0]!.headers.get('fly-client-ip'), '203.0.113.9', 'limited as the caller, not as the server');
});

test('real or test money is never a default, and a malformed ask reaches no agent', async () => {
  const { seen, route } = answering(quoted());
  for (const [body, says] of [
    [{ ...ask, escrowChainId: undefined }, /escrowChainId is required/],
    [{ ...ask, escrowChainId: 1 }, /escrowChainId is required/],
    [{ ...ask, tokenId: '1 or 2' }, /name the agent/],
    [{ ...ask, task: ' ' }, /task is required/],
    [{ ...ask, task: 'Check a token\n' }, /must not start or end/],
    [{ ...ask, paymentToken: 'USDT' }, /paymentToken is a token address/],
    ['not json', /Expected a JSON body/],
  ] as const) {
    const { status, body: answer } = await quoteForCode(post(body), route);
    assert.equal(status, 400);
    assert.match(String(answer.error), says);
  }
  assert.equal(seen.length, 0);
});

test('a price for another network or token is refused, not passed on', async () => {
  const wrongChain = await quoteForCode(post(ask), answering(quoted({ escrowChainId: 97 })).route);
  assert.equal(wrongChain.status, 409);
  assert.equal(wrongChain.body.code, 'chain-not-asked-for');
  const wrongToken = await quoteForCode(post(ask), answering(quoted({ token: { address: PROVIDER, symbol: '$U', decimals: 18 } })).route);
  assert.equal(wrongToken.status, 409);
  assert.match(String(wrongToken.body.error), /price in \$U, not the token you asked for/);
  assert.ok(!('signedQuote' in wrongToken.body), 'no terms a careless caller could fund');
});

test('a refusal keeps its reason and whether trying again helps', async () => {
  const { status, body } = await quoteForCode(post(ask), answering({ error: 'The agent did not answer.', code: 'no-reply', layer: 'seller', retryable: true, internal: 'x' }, 502).route);
  assert.equal(status, 502);
  assert.deepEqual(body, { error: 'The agent did not answer.', code: 'no-reply', layer: 'seller', retryable: true });
});

const record = { agentChainId: 56, agentTokenId: '374115', provider: PROVIDER };

test('a funded job is recorded first, then its agent is told', async () => {
  const index = answering({ ok: true });
  const notify = answering({ status: 'accepted' });
  const { status, body } = await announceFromCode(post({ chainId: 56, jobId: '57305' }), { index: index.route, notify: notify.route }, (chainId, jobId) => (chainId === 56 && jobId === '57305' ? record : null));
  assert.equal(status, 200);
  assert.deepEqual(body, { chainId: 56, jobId: '57305', recorded: true, agentTold: true, agent: { chainId: 56, tokenId: '374115' } });
  assert.deepEqual(index.seen[0]!.body, { chainId: 56, jobId: '57305' });
  assert.deepEqual(notify.seen[0]!.body, { agentChainId: 56, tokenId: '374115', jobId: '57305', provider: PROVIDER, escrowChainId: 56 }, 'who to tell comes from the record, never from the caller');
});

test('a job the escrow does not show as funded tells no agent, and a failed notice is not a failed job', async () => {
  const notify = answering({});
  const unfunded = await announceFromCode(post({ chainId: 56, jobId: '1' }), { index: answering({ error: 'The job exists but is not funded.' }, 409).route, notify: notify.route }, () => record);
  assert.equal(unfunded.status, 409);
  assert.equal(unfunded.body.error, 'The job exists but is not funded.');
  assert.equal(notify.seen.length, 0);

  const untold = await announceFromCode(post({ chainId: 56, jobId: '1' }), { index: answering({ ok: true }).route, notify: answering({ error: 'x' }, 502).route }, () => record);
  assert.equal(untold.status, 200);
  assert.equal(untold.body.recorded, true);
  assert.equal(untold.body.agentTold, false);

  for (const body of [{ chainId: 1, jobId: '1' }, { chainId: 56, jobId: 'x' }, { chainId: 56 }]) {
    assert.equal((await announceFromCode(post(body), { index: answering({}).route, notify: notify.route }, () => record)).status, 400);
  }
});

test('a job is read back with its status and where its answer is', async () => {
  const seen: string[] = [];
  const route = async (request: Request) => {
    seen.push(request.url);
    return Response.json({ client: PROVIDER, amount: '0.05 USDT', job: { status: 'SUBMITTED', agentChainId: 56, agentTokenId: '374115', provider: PROVIDER, budgetRaw: '50000000000000000', paymentToken: USDT, expiredAt: 'x', deliverableUrl: 'https://a.example/1', task: 'private words' } });
  };
  const { status, body } = await jobForCode(new Request('https://pokter.xyz/api/v1/jobs/56/57305'), '56', '57305', route);
  assert.equal(status, 200);
  assert.equal(seen[0], 'https://pokter.xyz/api/jobs/57305?chain=56');
  assert.equal(body.status, 'SUBMITTED');
  assert.equal(body.deliverableUrl, 'https://a.example/1');
  assert.deepEqual(body.amount, { raw: '50000000000000000', label: '0.05 USDT', token: USDT });
  assert.doesNotMatch(JSON.stringify(body), /private words/, 'the brief is not part of it');
  assert.equal((await jobForCode(new Request('https://pokter.xyz/x'), '1', '1', route)).status, 404);
  assert.equal((await jobForCode(new Request('https://pokter.xyz/x'), '56', '../1', route)).status, 404);
});
