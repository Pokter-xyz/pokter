import {
  decodeFunctionData,
  encodeFunctionData,
  getAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';

/**
 * Acquire the token a hire is paid in with something the buyer already holds:
 * BNB, or another dollar stablecoin.
 *
 * The seller signs its price in one token and is paid in that token. Without
 * this, somebody holding USDT is asked to go and buy $U elsewhere and come
 * back, which most people will not finish. The payment rail is unchanged —
 * this only removes the errand.
 *
 * Audit findings POK-017 to POK-022 cover this path.
 */

/**
 * Verified on chain rather than taken from documentation: both hold bytecode
 * on BSC mainnet, and the router's parameter shape was determined by
 * simulating against it. A wrong address here is the defect that broke every
 * testnet hire once already (altana-sdk#84).
 */
export const PANCAKE_V3_SWAP_ROUTER: Address = getAddress(
  '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
);
export const PANCAKE_V3_QUOTER_V2: Address = getAddress(
  '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
);
/**
 * Wrapped BNB, which is not the same address on both chains.
 *
 * This was one constant holding the mainnet address, so every swap quote
 * on the escrow chain asked for a route out of a token that does not
 * exist there — mainnet's WBNB has no `symbol()` at chain 97. All four
 * fee tiers reverted, `quoteBnbForPaymentToken` returned null, and the
 * hire reported that PancakeSwap had no route to $U. It looked like
 * missing liquidity for as long as nobody checked the token.
 *
 * Both values are what the deployed SwapRouter returns from `WETH9()` on
 * its own chain, read rather than copied from documentation — the same
 * standard the router and quoter above are held to, and the check that
 * would have caught this.
 */
const WRAPPED_NATIVE: Record<number, Address> = {
  56: getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c'),
  97: getAddress('0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd'),
};

export function wrappedNative(chainId: number): Address {
  const address = WRAPPED_NATIVE[chainId];
  if (!address) {
    throw new Error(`No wrapped native token registered for chain ${chainId}.`);
  }
  return address;
}

/** Only the 0.05% tier currently routes WBNB→U; the rest are quoted anyway. */
const FEE_TIERS = [100, 500, 2500, 10000] as const;

/**
 * How far the input may exceed the quote before the swap reverts.
 *
 * POK-017. One percent, not the 1.5% that is conventional. A hire-sized swap
 * against a multi-million-dollar pool moves the price by nothing measurable,
 * so the tolerance is not absorbing price impact — it exists only to survive
 * BNB moving between the quote and the signature. A wider band would not make
 * the swap more likely to land; it would only raise the ceiling on what a bad
 * fill is allowed to cost.
 */
export const SLIPPAGE_BPS = 100n;

/**
 * The same margin when one dollar stablecoin buys another. The two are worth
 * the same, so there is no price to move between the quote and the signature
 * and a full percent would only be room for a bad fill.
 */
export const STABLE_SLIPPAGE_BPS = 30n;

/**
 * The most a dollar stablecoin may cost over the dollars it buys, before the
 * route is refused rather than offered.
 *
 * A thin pool still quotes: the 0.25% USDC/USDT pool asked 14,277 USDC for 50
 * USDT when this was written. The cheapest tier hides that while it answers,
 * so the limit is what holds on the day it does not.
 */
export const STABLE_PREMIUM_LIMIT_BPS = 100n;

/** Where dollar stablecoins trade against each other; the wider tiers hold no depth. */
const STABLE_FEE_TIERS = [100, 500] as const;

/** POK-019. Long enough for a biometric prompt, short enough to bound staleness. */
export const DEADLINE_SECONDS = 300;

const quoterAbi = [
  {
    name: 'quoteExactOutputSingle',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      {
        type: 'tuple',
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'amount', type: 'uint256' },
          { name: 'fee', type: 'uint24' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      },
    ],
    outputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'sqrtPriceX96After', type: 'uint160' },
      { name: 'initializedTicksCrossed', type: 'uint32' },
      { name: 'gasEstimate', type: 'uint256' },
    ],
  },
] as const;

/** Determined by simulation: this router requires `deadline` inside the tuple. */
const routerAbi = [
  {
    name: 'exactOutputSingle',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      {
        type: 'tuple',
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'recipient', type: 'address' },
          { name: 'deadline', type: 'uint256' },
          { name: 'amountOut', type: 'uint256' },
          { name: 'amountInMaximum', type: 'uint256' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      },
    ],
    outputs: [{ type: 'uint256' }],
  },
  {
    name: 'refundETH',
    type: 'function',
    stateMutability: 'payable',
    inputs: [],
    outputs: [],
  },
  {
    name: 'multicall',
    type: 'function',
    stateMutability: 'payable',
    inputs: [{ name: 'data', type: 'bytes[]' }],
    outputs: [{ type: 'bytes[]' }],
  },
] as const;

export interface SwapQuote {
  /** Exactly what the swap will deliver, in the token being bought. */
  amountOut: bigint;
  /** What the pool wants right now, in the token being spent. */
  amountIn: bigint;
  /** The most that can be taken, after slippage. */
  amountInMaximum: bigint;
  /**
   * Whether the input is paid as native BNB, sent with the call and wrapped
   * by the router. Otherwise the router pulls `tokenIn` from the buyer, who
   * has to have approved it for `amountInMaximum`.
   */
  native: boolean;
  /**
   * The token this quote was priced against; the wrapped native token when
   * BNB is spent.
   *
   * Carried rather than re-derived when the swap is built, so the
   * transaction can only execute against the token that was quoted.
   * Deriving it independently in two places is what allowed a mainnet
   * address to be used on the escrow chain.
   */
  tokenIn: Address;
  fee: number;
  quotedAt: number;
}

/**
 * Whether a quote failed because the pool said no, rather than because nobody
 * could be asked. Only the first means there is no route: a rate-limited node
 * used to reach the buyer as "there is no pool", a false statement about the
 * chain. Read by name rather than by class: the client can come from another
 * copy of viem, and then `instanceof` is false for every error.
 */
function poolRefused(error: unknown): boolean {
  for (let at = error; at instanceof Error; at = at.cause) {
    if (at.name === 'ContractFunctionRevertedError' || at.name === 'ContractFunctionZeroDataError') return true;
  }
  return false;
}

/** The cheapest fee tier that sells exactly `amountOut`, or null when no pool does. Throws when none could be asked. */
async function cheapestTier(
  client: PublicClient,
  tokenIn: Address,
  tokenOut: Address,
  amountOut: bigint,
  tiers: readonly number[],
): Promise<{ amountIn: bigint; fee: number } | null> {
  let best: { amountIn: bigint; fee: number } | null = null;
  let unanswered = false;

  for (const fee of tiers) {
    try {
      const { result } = await client.simulateContract({
        address: PANCAKE_V3_QUOTER_V2,
        abi: quoterAbi,
        functionName: 'quoteExactOutputSingle',
        args: [{ tokenIn, tokenOut, amount: amountOut, fee, sqrtPriceLimitX96: 0n }],
      });
      const amountIn = result[0] as bigint;
      if (amountIn > 0n && (!best || amountIn < best.amountIn)) best = { amountIn, fee };
    } catch (error) {
      // No pool at this tier, or no route through it. Try the next.
      if (!poolRefused(error)) unanswered = true;
    }
  }

  if (!best && unanswered) throw new Error('SWAP_QUOTE_UNAVAILABLE');
  return best;
}

/**
 * The cheapest route from BNB to an exact amount of the payment token.
 *
 * POK-020: exact-output. The user needs a specific budget, so the amount
 * bought is fixed and the BNB cost is what varies. An exact-input swap would
 * leave them holding dust and might still fall short of the budget.
 */
export async function quoteBnbForPaymentToken(
  client: PublicClient,
  paymentToken: Address,
  amountOut: bigint,
): Promise<SwapQuote | null> {
  /*
   * Resolved from the client's own chain, so a quote cannot be taken
   * against another network's token. The throw is deliberate: an
   * unregistered chain is a deployment mistake, and returning null would
   * disguise it as "no route available" — which is exactly how the
   * mainnet address hid here.
   */
  const tokenIn = wrappedNative(client.chain?.id ?? 0);
  const best = await cheapestTier(client, tokenIn, paymentToken, amountOut, FEE_TIERS);
  if (!best) return null;

  return {
    native: true,
    tokenIn,
    amountOut,
    amountIn: best.amountIn,
    amountInMaximum: withMargin(best.amountIn, SLIPPAGE_BPS),
    fee: best.fee,
    quotedAt: Date.now(),
  };
}

/** A dollar stablecoin on one side of a swap. */
export interface StableSide {
  address: Address;
  decimals: number;
}

/**
 * The cheapest route from one dollar stablecoin to an exact amount of
 * another, or null when there is none at a fair price.
 *
 * Only for two tokens held 1:1 to the dollar, which is what makes "fair" a
 * number: the route may not cost more than `STABLE_PREMIUM_LIMIT_BPS` over
 * the dollars it buys. One direct pool, never a path through a third token.
 */
export async function quoteStableForPaymentToken(
  client: PublicClient,
  from: StableSide,
  to: StableSide,
  amountOut: bigint,
): Promise<SwapQuote | null> {
  const best = await cheapestTier(client, from.address, to.address, amountOut, STABLE_FEE_TIERS);
  if (!best) return null;

  /* The two sides at one scale: a token's decimals are its own, never assumed to match. */
  const spent = best.amountIn * 10n ** BigInt(to.decimals);
  const bought = amountOut * 10n ** BigInt(from.decimals);
  if (spent * 10_000n > bought * (10_000n + STABLE_PREMIUM_LIMIT_BPS)) return null;

  return {
    native: false,
    tokenIn: from.address,
    amountOut,
    amountIn: best.amountIn,
    amountInMaximum: withMargin(best.amountIn, STABLE_SLIPPAGE_BPS),
    fee: best.fee,
    quotedAt: Date.now(),
  };
}

function withMargin(amountIn: bigint, bps: bigint): bigint {
  return (amountIn * (10_000n + bps)) / 10_000n;
}

export interface SwapCall {
  to: Address;
  data: Hex;
  value: bigint;
}

/**
 * The calls that perform the swap.
 *
 * Two when BNB is spent, and the second matters: `exactOutputSingle` is paid
 * the *maximum*, and the router keeps whatever it did not spend unless told
 * otherwise. `refundETH` returns the difference in the same transaction, so
 * the user is charged the real price rather than the worst-case one.
 *
 * One when a token is spent: the router pulls only what the pool took, so
 * there is nothing to send back.
 */
export function buildSwapCalls(
  quote: SwapQuote,
  paymentToken: Address,
  recipient: Address,
): SwapCall[] {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS);

  const swap: SwapCall[] = [
    {
      to: PANCAKE_V3_SWAP_ROUTER,
      value: quote.native ? quote.amountInMaximum : 0n,
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: 'exactOutputSingle',
        args: [
          {
            tokenIn: quote.tokenIn,
            tokenOut: paymentToken,
            fee: quote.fee,
            recipient,
            deadline,
            amountOut: quote.amountOut,
            amountInMaximum: quote.amountInMaximum,
            sqrtPriceLimitX96: 0n,
          },
        ],
      }),
    },
  ];
  if (!quote.native) return swap;
  return [
    ...swap,
    {
      to: PANCAKE_V3_SWAP_ROUTER,
      value: 0n,
      data: encodeFunctionData({ abi: routerAbi, functionName: 'refundETH' }),
    },
  ];
}

/**
 * The same swap as one transaction, for wallets that cannot batch.
 *
 * `buildSwapCalls` is only correct as a pair: `exactOutputSingle` is paid
 * the maximum and `refundETH` returns what it did not spend. The passkey
 * path sends both in one SDK batch, so that holds there.
 *
 * An injected wallet has no batch, and sending the two as separate
 * transactions does not merely cost a second prompt — it breaks the pair.
 * The router keeps the unspent margin as wrapped BNB, and a `refundETH` in
 * a later transaction sweeps a native balance that is no longer there, so
 * the buyer quietly loses the slippage margin on every swap. The router's
 * own `multicall` puts both back in one transaction, which is also one
 * prompt. A swap that spends a token is one call already and is sent as it is.
 */
export function buildSwapTransaction(
  quote: SwapQuote,
  paymentToken: Address,
  recipient: Address,
): { to: Address; data: Hex; value: bigint } {
  const calls = buildSwapCalls(quote, paymentToken, recipient);
  if (calls.length === 1) return calls[0];
  return {
    to: PANCAKE_V3_SWAP_ROUTER,
    value: calls.reduce((total, call) => total + (call.value ?? 0n), 0n),
    data: encodeFunctionData({
      abi: routerAbi,
      functionName: 'multicall',
      args: [calls.map((call) => call.data)],
    }),
  };
}

/** What a router call buys, and for whom. `buys` is null when it only returns unspent BNB to its caller. */
export interface SwapRead {
  buys: { recipient: Address; tokenOut: Address; amountOut: bigint } | null;
}

/** Reads a router call back, or null when it is not one `buildSwapCalls` or `buildSwapTransaction` could have made. */
export function readSwap(data: Hex): SwapRead | null {
  try {
    const { functionName, args } = decodeFunctionData({ abi: routerAbi, data });
    if (functionName === 'refundETH') return { buys: null };
    if (functionName === 'exactOutputSingle') {
      const { recipient, tokenOut, amountOut } = args[0];
      return { buys: { recipient, tokenOut, amountOut } };
    }
    const parts = args[0].map(readSwap);
    return parts.length === 2 && parts[0]?.buys && parts[1] && !parts[1].buys ? parts[0] : null;
  } catch {
    return null;
  }
}
