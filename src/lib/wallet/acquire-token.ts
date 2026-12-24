import { encodeFunctionData, erc20Abi, type Address, type Hex, type PublicClient } from 'viem';

import { quoteSource, type PaySourceId } from '@/lib/hire/pay-with';
import type { HireTokenSet, PaymentToken } from '@/lib/network/tokens';
import { buildSwapTransaction, PANCAKE_V3_SWAP_ROUTER, type SwapQuote } from '@/lib/pancakeswap/swap';

import { failureOf, gasLimitFor } from './gas';
import { readNetworkFeeMinimum } from './network-fee';
import { raceWithChain, type StepLanded } from './step-watch';

/** What the buyer agreed to spend: which token, and the most of it. */
export interface AgreedPayment {
  source: PaySourceId;
  maxIn: bigint;
}

type Reader = Pick<PublicClient, 'readContract' | 'getBalance' | 'getGasPrice' | 'simulateContract' | 'chain' | 'estimateGas' | 'getTransactionCount' | 'waitForTransactionReceipt' | 'getTransaction'>;

/** Reads after a mined transaction, before a node that has not caught up is believed. */
const SETTLE_READS = 6;

/**
 * Buy the part of the price this wallet is missing, with what the buyer chose.
 *
 * Runs before any job exists, so nothing here touches the escrow: a swap
 * that lands while the hire then stops leaves the buyer holding the token
 * they came for. BNB is one prompt. A stablecoin is two, because the router
 * has to be allowed to take it, and it is allowed the ceiling the buyer was
 * shown and no more.
 *
 * The price is asked for again here. It may have moved since the screen was
 * drawn, and a buyer who agreed to a most is never charged past it: the hire
 * stops and shows the new cost instead.
 *
 * Returns how much was bought.
 */
export async function acquirePaymentToken(input: {
  read: Reader;
  /** Hands one transaction to the wallet and returns its hash. */
  send: (transaction: { to: Address; data: Hex; value: bigint; gas?: bigint }) => Promise<Hex>;
  account: Address;
  payToken: PaymentToken;
  requiredRaw: bigint;
  agreed: AgreedPayment;
  /** Called before each prompt; throws when this tab no longer owns the hire. */
  beforePrompt: () => void;
  /** Throws when the wallet has left the hire's network or account. */
  stillThere: () => Promise<void>;
  pollMs: number;
  tokens?: HireTokenSet;
}): Promise<bigint> {
  const { read, account, payToken, requiredRaw, agreed, pollMs } = input;
  const balanceOf = (token: Address) => read.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [account] });

  const held = await balanceOf(payToken.address);
  if (held >= requiredRaw) return 0n;
  const shortfall = requiredRaw - held;

  const withinAgreed = async (): Promise<SwapQuote> => {
    const quote = await quoteSource(read, agreed.source, payToken, shortfall, input.tokens);
    if (!quote) throw new Error('NO_SWAP_ROUTE');
    if (quote.amountIn > agreed.maxIn) throw new Error('SWAP_PRICE_MOVED');
    return quote.amountInMaximum > agreed.maxIn ? { ...quote, amountInMaximum: agreed.maxIn } : quote;
  };

  /** One prompt, settled by the wallet's receipt or by its effect on chain, whichever comes first. */
  const step = async (name: string, transaction: { to: Address; data: Hex; value: bigint }, landed: () => Promise<boolean>) => {
    await input.stillThere();
    const gas = await gasLimitFor(read, { account, ...transaction });
    const nonce = () => read.getTransactionCount({ address: account, blockTag: 'latest' });
    const watch = { nonceBefore: await nonce().catch(() => null), nonceNow: nonce, landed: async (): Promise<StepLanded | null> => ((await landed()) ? {} : null), pollMs };
    input.beforePrompt();
    const answered = await raceWithChain(input.send({ ...transaction, ...gas }), watch);
    if (answered.kind === 'chain') return true;
    const confirmed = await raceWithChain(read.waitForTransactionReceipt({ hash: answered.value }), watch);
    if (confirmed.kind === 'chain') return true;
    const receipt = confirmed.value;
    if (receipt.status !== 'success') throw new Error(await failureOf(read, name, receipt.transactionHash, receipt.gasUsed));
    /* Mined. The effect is read back, a few times: the node asked may be a block behind the one that had the receipt. */
    for (let i = 0; i < SETTLE_READS; i += 1) {
      if (await landed().catch(() => false)) return true;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    return false;
  };

  let quote = await withinAgreed();

  if (agreed.source === 'native') {
    const [balance, fee] = await Promise.all([read.getBalance({ address: account }), readNetworkFeeMinimum(read)]);
    if (balance < quote.amountInMaximum + fee) throw new Error('INSUFFICIENT_NATIVE_FOR_SWAP');
  } else {
    const source = agreed.source;
    if ((await balanceOf(source)) < quote.amountInMaximum) throw new Error('INSUFFICIENT_SWAP_TOKEN');
    const allowance = () => read.readContract({ address: source, abi: erc20Abi, functionName: 'allowance', args: [account, PANCAKE_V3_SWAP_ROUTER] });
    const allowed = quote.amountInMaximum;
    if ((await allowance()) < allowed) {
      const approve = { to: source, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PANCAKE_V3_SWAP_ROUTER, allowed] }) };
      /* Some wallets let the amount be edited on the way through; a lower one cannot pay for the swap. */
      if (!(await step('swapapproval', approve, async () => (await allowance()) >= allowed))) throw new Error('SWAP_APPROVAL_TOO_LOW');
      /* The approval can sit in the wallet for minutes, so the price is asked for once more, inside what was allowed. */
      quote = await withinAgreed();
      if (quote.amountIn > allowed) throw new Error('SWAP_PRICE_MOVED');
      if (quote.amountInMaximum > allowed) quote = { ...quote, amountInMaximum: allowed };
    }
  }

  /*
   * Trust the chain, not the quote. `exactOutputSingle` guarantees its
   * output, but a route that paid out less would otherwise be discovered
   * two prompts later, inside the escrow call, with money already spent.
   */
  if (!(await step('swap', buildSwapTransaction(quote, payToken.address, account), async () => (await balanceOf(payToken.address)) >= requiredRaw))) {
    throw new Error('INSUFFICIENT_PAYMENT_TOKEN');
  }
  return shortfall;
}
