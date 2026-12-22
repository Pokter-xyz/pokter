import assert from 'node:assert/strict';
import test from 'node:test';

import { getAddress } from 'viem';

import { aiProCheckPrompt, tokenCheckUrl } from '../src/lib/board/ai-pro-message';
import { hireCallReply, hireShortReply, hireStoppedReply, hireWaitingReply } from '../src/lib/board/hire-reply';
import { tokenCheckBrief, tokenCheckHint, tokenCheckKey, tokenCheckPath, tokenLabel, tokenToCheck } from '../src/lib/check/token-check';
import { touchstone } from '../src/lib/house/agents/touchstone';
import { readTouchstoneBrief } from '../src/lib/house/agents/touchstone-math';

/*
 * A token check in one step: the brief Touchstone is hired with, the key
 * a wallet's check is kept under, the one prompt for Binance AI Pro, and
 * the replies that send AI Pro back to /check.txt rather than to a board
 * hire.
 */

const CAKE = getAddress('0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82');
const WALLET = '0x564cbb1c360Af36681591F47AF469913B6364431';
const ESCROW = '0xEa4DAa3100A767e86FDed867729ae7446476EBA6';
const ROUTER = '0x51895229E12F9876011789B04f8698af06cCD6DA';

test('the brief names the one token by its address, and Touchstone accepts it and reads that token', () => {
  const brief = tokenCheckBrief(CAKE, 'Cake');
  assert.equal(touchstone.check(brief), null);
  assert.equal(getAddress(readTouchstoneBrief(brief).token!), CAKE);
  assert.equal(brief.match(/0x[0-9a-fA-F]{40}/g)?.length, 1);
  assert.match(brief, /^Is Cake on BNB Chain safe to buy\?/);
});

test('a symbol that is not plain text is never repeated', () => {
  assert.equal(tokenLabel(CAKE, 'Cake'), `Cake (${CAKE})`);
  assert.equal(tokenLabel(CAKE, '<b>FREE</b> visit x.com'), CAKE);
  assert.match(tokenCheckBrief(CAKE, 'visit evil.example now'), /^Is this token on BNB Chain safe to buy\?/);
});

test('a wallet keeps one check of a token a day, in any address case', () => {
  const morning = Date.parse('2026-12-21T08:00:00Z');
  assert.equal(tokenCheckKey(CAKE, morning), tokenCheckKey(CAKE.toLowerCase(), Date.parse('2026-12-21T23:59:00Z')));
  assert.notEqual(tokenCheckKey(CAKE, morning), tokenCheckKey(CAKE, Date.parse('2026-12-22T00:01:00Z')));
});

test('the one prompt names the token, the check link, the escrow and a value of 0, and asks for the token when it has none', () => {
  const prompt = aiProCheckPrompt({ origin: 'https://pokter.xyz', commerce: ESCROW, router: ROUTER, token: CAKE });
  assert.doesNotMatch(prompt, /\n/);
  assert.ok(prompt.startsWith(`Check the BNB Chain token ${CAKE} with Pokter before I buy it.`));
  assert.ok(prompt.includes(`open https://pokter.xyz/check.txt?wallet=<that address>&token=${CAKE} and read it.`));
  assert.ok(prompt.includes(`the ERC-8183 escrow ${ESCROW}, the escrow's dispute router ${ROUTER}`));
  assert.match(prompt, /always with a value of 0, and an approval is for exactly the price\.$/);
  const open = aiProCheckPrompt({ origin: 'https://pokter.xyz', commerce: ESCROW, router: ROUTER });
  assert.match(open, /Ask me for the token’s contract address/);
  assert.ok(open.includes('token=<the token address>'));
});

test('every reply of a check sends AI Pro back to /check.txt, not to a board hire', () => {
  const link = tokenCheckUrl('https://pokter.xyz', WALLET, CAKE);
  const choice = { bidId: 'token-check:x', agentName: 'Touchstone by Pokter', requestTitle: 'a safety check of Cake', price: '0.05 USDT' };
  const call = hireCallReply({
    origin: 'https://pokter.xyz',
    wallet: WALLET,
    choice,
    step: { number: 1, of: 5, name: 'approve' },
    call: { to: '0x55d398326f99059fF775485246999027B3197955', data: '0x095ea7b3' },
    expect: 'Approves exactly 0.05 USDT.',
    link,
  });
  assert.ok(call.endsWith(link));
  assert.doesNotMatch(call, /board\/hire\.txt/);
  assert.ok(hireWaitingReply('https://pokter.xyz', WALLET, choice.bidId, '2026-12-21T12:00:00Z', link).endsWith(link));
  assert.ok(hireStoppedReply({ origin: 'https://pokter.xyz', wallet: WALLET, bidId: choice.bidId, reason: 'The price lapsed.', lapsed: true, link }).endsWith(`${link}&again=1`));
  const short = hireShortReply({ origin: 'https://pokter.xyz', wallet: WALLET, choice, verdict: { gasBudget: '0.00015', token: { short: '0.05', held: '0', price: '0.05', symbol: 'USDT' } }, link, priced: 'asks' });
  assert.ok(short.endsWith(link));
  /* Nothing is signed before the funds check, so a direct check names the price Touchstone asks. */
  assert.match(short, /Touchstone by Pokter asks 0\.05 USDT and the wallet holds 0 USDT/);
  /* A board hire, given no link, still points at its own proposal. */
  assert.match(hireWaitingReply('https://pokter.xyz', WALLET, 'bid-1', '2026-12-21T12:00:00Z'), /board\/hire\.txt\?wallet=.*&proposal=bid-1$/);
});

test('a request that is a token check is offered the one-step check, with its token', () => {
  const asked = tokenCheckHint({ title: 'Is this token safe?', brief: `Check ${CAKE} for a honeypot before I buy.`, category: null });
  assert.deepEqual(asked, { token: CAKE });
  assert.equal(tokenCheckPath(asked!.token), `/check?token=${CAKE}`);
  /* The category says so outright, address or not. */
  assert.deepEqual(tokenCheckHint({ title: 'Token check', brief: 'Tell me if a new meme coin is a rug.', category: 'token-safety' }), { token: null });
  assert.equal(tokenCheckPath(null), '/check');
});

test('a request about a position, a pool or a loan, or with no token named, is not offered it', () => {
  assert.equal(tokenCheckHint({ title: 'Is my loan safe?', brief: `Is my Venus position at ${CAKE} safe from liquidation?`, category: null }), null);
  assert.equal(tokenCheckHint({ title: 'Grid plan', brief: `Is a grid on the pool ${CAKE} safe this week?`, category: null }), null);
  assert.equal(tokenCheckHint({ title: 'Yield', brief: `Compare the APY of ${CAKE} vaults.`, category: 'yield' }), null);
  assert.equal(tokenCheckHint({ title: 'Is this safe?', brief: 'Is it safe to bridge to BNB Chain?', category: null }), null, 'no token named');
});

test('a token address typed into a search box is a token to check', () => {
  const cake = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
  for (const typed of [cake, ` ${cake} `, `check ${cake}`, `Is ${cake} safe to buy?`, `https://bscscan.com/token/${cake}`, `https://pancakeswap.finance/swap?outputCurrency=${cake}`]) {
    assert.equal(tokenToCheck(typed), cake, typed);
  }
});

test('an address inside any other task, a hash and plain words are left to the search', () => {
  const address = '0x071044a5a92f6c90cf9d08d5059921da734d19e7';
  for (const typed of ['', 'Compare DeFi yields', `Check the liquidation risk of my position at ${address}`, `Report what ${address} holds`, `https://bscscan.com/address/${address}`, `0x${'a'.repeat(64)}`]) {
    assert.equal(tokenToCheck(typed), null, typed);
  }
});
