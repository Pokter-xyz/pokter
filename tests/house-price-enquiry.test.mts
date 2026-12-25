import assert from 'node:assert/strict';
import test from 'node:test';

import { isPriceEnquiry } from '../src/lib/house/rpc-enquiry';

test("Pokter's own price check, and other marketplaces', are price enquiries", () => {
  // The exact question Pokter's sweep, catalogue and listing diagnostic send.
  assert.equal(isPriceEnquiry('Quote your standard deliverable so a buyer can see the price before hiring.'), true);
  assert.equal(isPriceEnquiry(''), true);
  assert.equal(isPriceEnquiry('Quote a price for this agent'), true);
  assert.equal(isPriceEnquiry("What's your price?"), true);
  assert.equal(isPriceEnquiry('How much for a report?'), true);
  for (const question of ['Price?', 'What’s your price?', 'What do you charge?', 'How much does it cost?', 'How much do you  charge ?', 'Give me a quote please.', 'Please quote me a price'])
    assert.equal(isPriceEnquiry(question), true, question);
});

test('a job brief is not a price enquiry, so it is still checked before quoting', () => {
  assert.equal(isPriceEnquiry('How close is my Venus position to liquidation?'), false);
  assert.equal(isPriceEnquiry('Venus health factor for 0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90'), false);
  // A quote request that names the subject is a real brief.
  assert.equal(isPriceEnquiry('Quote a check of 0x54c06cC2623aAA2Dcc38B17fA07aD2e99b363C90'), false);
});

test('a job that only begins like a price question is a job', () => {
  for (const job of [
    'How much would I lose swapping my slisBNB?',
    'How much does it cost to move 100 USDT to Venus?',
    'How much can CAKE fall before my loan is liquidated?',
    'How much for a report on the token CAKE',
    'Quote me the best yield for my USDT.',
    'Price of CAKE next week',
    'Price a swap of 100 CAKE',
  ])
    assert.equal(isPriceEnquiry(job), false, job);
});
