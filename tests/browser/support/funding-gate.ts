import { randomUUID } from 'node:crypto';

import { expect, type Locator, type Page } from '@playwright/test';
import { parseUnits } from 'viem';

import { alignBrowserClock, chainNowSeconds } from './clock';
import { mockChain, type MockChainState } from './mock-chain';
import { installMockWallet, type MockWallet } from './mock-wallet';
import { TEST_AGENT } from './test-agent.mjs';

/*
 * The checkout walked to the point where the buyer can pay into the escrow.
 *
 * Every part runs for real against the test server: the brief is compiled
 * by /api/hire/compile, and the price is the one /api/hire/quote returns
 * after it has asked the agent and checked the signature against the
 * agent's registered wallet. The agent is Brinkwatch's testnet registration
 * answering with the test key (support/test-agent.mjs); the server's network
 * is its fixtures (support/server-network.mjs). Only the browser's side is
 * stood in for: a wallet that refuses to sign (support/mock-wallet.ts), a
 * chain that answers balance and escrow reads (support/mock-chain.ts), and
 * nothing else outside this machine reachable at all.
 */

/** The ERC-8183 deployment on BNB testnet, as `correctedErc8183Addresses(97)` names it. */
export const TESTNET_ESCROW = {
  commerce: '0xa206c0517B6371C6638CD9e4a42Cc9f02A33B0DE',
  policy: '0xd6a4217588F6B1F5657a92A3e94E6422aD771cEA',
  paymentToken: '0xc70B8741B8B07A6d61E54fd4B20f22Fa648E5565',
} as const;

/** A buyer with no key behind it: the mock wallet answers with this address and signs nothing. */
export const BUYER = '0x89D29fbf9F3B6E727530231438f80d556ff2d905' as const;

export interface HireOptions {
  /** The brief written on the page. Default: a Venus health check of the buyer's own wallet, which Brinkwatch accepts. */
  brief?: string;
  /** Over the default wallet: the buyer, on testnet. */
  wallet?: Partial<MockWallet>;
  /** Connects another wallet before the checkout opens, in place of the default one, which is then not installed. It may leave none connected. */
  connect?: (page: Page, chainOn: (page: Page) => Promise<void>) => Promise<void>;
  /** Over the default chain: a buyer holding 100 $U and 1 tBNB, gas at 0.1 gwei, a 15-minute dispute window. */
  chain?: Partial<MockChainState>;
  /** Tick "I understand, and want to hire anyway" when the page shows Pokter's warnings about the agent. Default true. */
  acceptWarnings?: boolean;
  /** Tick that the brief and the amount are right. Default true. */
  confirm?: boolean;
  /** Whether the wallet can cover the price, so there is an amount to agree to. Default true. */
  payable?: boolean;
}

export interface SignedPrice {
  /** The receipt: the agent, the network, the price and the total. */
  receipt: Locator;
  /** The brief the price was signed for. */
  brief: string;
  /** Every JSON-RPC method the page asked the chain, in order. */
  chainAsked: () => string[];
  /** Hosts outside this machine the browser tried to reach, and was stopped from. */
  blockedHosts: () => string[];
}

export interface FundingGate extends SignedPrice {
  /** "The brief says exactly what I want done." */
  briefTick: Locator;
  /** "I’m paying 0.1 $U to hire …" */
  amountTick: Locator;
  /** The "Pay …" button, not pressed. */
  pay: Locator;
}

/**
 * Open the checkout for the test agent, write the brief and ask for the
 * price. Stops once the agent's signed price is on the receipt.
 */
export async function reachPrice(page: Page, options: HireOptions = {}): Promise<SignedPrice> {
  const brief = options.brief ?? `Venus health factor for ${BUYER} and the repay that restores 1.5`;

  /*
   * The browser reaches nothing but the test server. Registered first, so
   * the chain below, registered later, answers the nodes it models.
   */
  const blocked = new Set<string>();
  await page.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
    (route) => {
      blocked.add(new URL(route.request().url()).host);
      return route.abort('blockedbyclient');
    },
  );
  // Prices are limited per visitor, by the address the host passes on. Each test is its own visitor, as each buyer is.
  await page.setExtraHTTPHeaders({ 'fly-client-ip': randomUUID() });
  // The browser and the chain on the server's clock: the quote it signs is checked against the browser's.
  await alignBrowserClock(page);
  if (!options.connect) await installMockWallet(page, { address: BUYER, chainId: TEST_AGENT.chainId, ...options.wallet });
  const chain = await mockChain(page, {
    chainId: TEST_AGENT.chainId,
    now: chainNowSeconds(),
    native: parseUnits('1', 18),
    gasPrice: 100_000_000n,
    tokens: { [TESTNET_ESCROW.paymentToken]: { balance: parseUnits('100', 18), decimals: 18, symbol: 'U' } },
    jobCounter: 1000n,
    disputeWindow: 15 * 60,
    ...options.chain,
  });

  await options.connect?.(page, async (other) => void (await chain.answerOn(other)));
  await page.goto(`/hire/${TEST_AGENT.chainId}/${TEST_AGENT.tokenId}`);
  await expect(page.getByRole('heading', { name: `Hire ${TEST_AGENT.name}` })).toBeVisible();
  await page.getByRole('textbox', { name: 'What do you need?' }).fill(brief);
  await page.getByRole('button', { name: 'Get the price' }).click();

  // The price the agent signed for this exact brief.
  const receipt = page.getByRole('complementary', { name: 'Receipt' });
  await expect(receipt.getByText(/^Signed by .+ for this brief\./)).toBeVisible();
  /* Pokter's warnings about the agent, when it has any, are read and accepted as a buyer would. */
  const acceptRisk = page.getByRole('checkbox', { name: 'I understand, and want to hire anyway' });
  if (options.acceptWarnings !== false && (await acceptRisk.count()) > 0) await acceptRisk.check();

  return { receipt, brief, chainAsked: chain.asked, blockedHosts: () => [...blocked].sort() };
}

/**
 * Walk the checkout for the test agent to a price, tick that the brief and
 * the amount are right, and return the pay button without pressing it.
 *
 * It asserts only what standing there needs: a signed price, and the pay
 * button on the page. Whether the button is enabled is the caller's to
 * assert, so a test of a blocked gate uses this as it is; there the amount
 * may not be tickable at all, and is left alone.
 */
export async function reachFundingGate(page: Page, options: HireOptions = {}): Promise<FundingGate> {
  const price = await reachPrice(page, options);
  const briefTick = page.getByRole('checkbox', { name: 'The brief says exactly what I want done.' });
  const amountTick = page.getByRole('checkbox', { name: /^I’m paying / });
  const pay = page.getByRole('button', { name: /^Pay \d/ });
  await expect(pay).toBeVisible();
  if (options.confirm !== false) {
    await briefTick.check();
    if (options.payable !== false) await amountTick.check();
  }
  return { ...price, briefTick, amountTick, pay };
}
