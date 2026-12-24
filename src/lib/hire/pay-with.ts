import { erc20Abi, type Address, type PublicClient } from 'viem';

import { displaySymbol, offeredTokens, tokenName, type HireTokenSet, type PaymentToken } from '@/lib/network/tokens';
import { quoteBnbForPaymentToken, quoteStableForPaymentToken, type SwapQuote } from '@/lib/pancakeswap/swap';
import { PASSKEY_MINIMUM, readNetworkFeeMinimum } from '@/lib/wallet/network-fee';

/**
 * What a wallet that is short of the agent's token can pay with instead.
 *
 * An agent signs its price in one token and the escrow holds that token, so
 * a buyer holding another used to be sent away to swap it. Pokter now offers
 * what the wallet already holds, with the most each would cost, and swaps
 * only the missing amount once the buyer has chosen. The agent is still paid
 * in the token it signed for.
 *
 * Read-only: no prompt, nothing signed. The swap itself is
 * `wallet/acquire-token`, held to the ceiling shown here.
 */

/** BNB, or a stablecoin by its contract address. */
export type PaySourceId = 'native' | Address;

export interface PayOption {
  source: PaySourceId;
  /** As the buyer chooses it: "Binance-Peg USDT", "$U", "BNB". */
  name: string;
  /** For amounts beside the name: "USDT", "$U", "BNB". */
  symbol: string;
  decimals: number;
  heldRaw: bigint;
  /** The most this can cost: what the buyer agrees to, and the ceiling the swap is held to. */
  maxIn: bigint;
  /** Whether the wallet holds that much; for BNB, with enough left for the network fees. */
  affordable: boolean;
}

export interface PayWithPlan {
  /** How much of the agent's token is missing. */
  shortfallRaw: bigint;
  options: PayOption[];
}

type Reader = Pick<PublicClient, 'readContract' | 'getBalance' | 'getGasPrice' | 'simulateContract' | 'chain'>;

/**
 * The stablecoins that may be swapped into `payToken`: those Pokter already
 * offers for hiring on this chain, and only between tokens held 1:1 to the
 * dollar, because that is what lets an overpriced route be recognised. Test
 * tokens have no price, so on testnet there are none.
 */
export function stableSources(payToken: PaymentToken, enabled?: HireTokenSet): PaymentToken[] {
  if (payToken.pegged !== 'USD') return [];
  return offeredTokens(payToken.chainId, enabled).filter((t) => t.address !== payToken.address && t.pegged === 'USD');
}

/** The route from one source to an exact amount of the agent's token, or null when there is none at a fair price. */
export function quoteSource(client: Pick<PublicClient, 'simulateContract' | 'chain'>, source: PaySourceId, payToken: PaymentToken, amountOut: bigint, enabled?: HireTokenSet): Promise<SwapQuote | null> {
  if (source === 'native') return quoteBnbForPaymentToken(client as PublicClient, payToken.address, amountOut);
  const token = stableSources(payToken, enabled).find((t) => t.address === source);
  if (!token) return Promise.resolve(null);
  return quoteStableForPaymentToken(client as PublicClient, token, payToken, amountOut);
}

/**
 * What this wallet could pay with, or null when it already holds the price.
 *
 * A source is listed only when it has a route. One that could not be asked
 * is left out while others answered; when nothing answered, this throws,
 * because "nothing here can pay" would be a claim nobody checked.
 */
export async function planPayWith(input: {
  read: Reader;
  account: Address;
  payToken: PaymentToken;
  requiredRaw: bigint;
  nativeSymbol: string;
  /** A passkey wallet: it can swap only BNB, and its relay sets the fee. */
  passkey?: boolean;
  tokens?: HireTokenSet;
}): Promise<PayWithPlan | null> {
  const { read, account, payToken, requiredRaw } = input;
  const balanceOf = (token: Address) => read.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [account] });

  const held = await balanceOf(payToken.address);
  if (held >= requiredRaw) return null;
  const shortfallRaw = requiredRaw - held;

  const sources: Array<{ source: PaySourceId; name: string; symbol: string; decimals: number; balance: () => Promise<bigint> }> = [
    ...(input.passkey ? [] : stableSources(payToken, input.tokens)).map((t) => ({ source: t.address, name: tokenName(t), symbol: displaySymbol(t), decimals: t.decimals, balance: () => balanceOf(t.address) })),
    { source: 'native' as const, name: input.nativeSymbol, symbol: input.nativeSymbol, decimals: 18, balance: () => read.getBalance({ address: account }) },
  ];

  const asked = await Promise.allSettled(sources.map(async ({ balance, ...source }): Promise<PayOption | null> => {
    const heldRaw = await balance();
    if (heldRaw === 0n) return null;
    const quote = await quoteSource(read, source.source, payToken, shortfallRaw, input.tokens);
    if (!quote) return null;
    /* Paid in BNB, the swap may not eat the fees of the hire that follows it. */
    const needed = source.source === 'native' ? quote.amountInMaximum + (input.passkey ? PASSKEY_MINIMUM : await readNetworkFeeMinimum(read)) : quote.amountInMaximum;
    return { ...source, heldRaw, maxIn: quote.amountInMaximum, affordable: heldRaw >= needed };
  }));

  const options = asked.flatMap((a) => (a.status === 'fulfilled' && a.value ? [a.value] : []));
  const failed = asked.find((a) => a.status === 'rejected');
  if (options.length === 0 && failed) throw failed.reason;
  return { shortfallRaw, options };
}

/**
 * The option selected until the buyer picks another: the cheapest stablecoin
 * that covers it, then BNB, which is better kept for network fees.
 */
export function defaultPayOption(options: readonly PayOption[]): PayOption | null {
  const covering = options.filter((o) => o.affordable);
  const dollars = (o: PayOption) => o.maxIn * 10n ** BigInt(36 - o.decimals);
  const stable = covering
    .filter((o) => o.source !== 'native')
    .reduce<PayOption | null>((best, o) => (best === null || dollars(o) < dollars(best) ? o : best), null);
  return stable ?? covering.find((o) => o.source === 'native') ?? null;
}

/** The option in use: the buyer's choice while it still covers the price, otherwise the default. */
export function chosenPayOption(options: readonly PayOption[], choice: PaySourceId | null): PayOption | null {
  return options.find((o) => o.source === choice && o.affordable) ?? defaultPayOption(options);
}

const POWER = (n: number) => 10n ** BigInt(n);

/** A cost to be agreed to: rounded up, so the figure shown is never below the most that can be taken. */
export function costLabel(raw: bigint, option: Pick<PayOption, 'decimals' | 'source'>): string {
  const places = option.source === 'native' ? 6 : 4;
  const unit = POWER(option.decimals - places);
  return trimmed((raw + unit - 1n) / unit, places);
}

/** A balance: rounded down, so the wallet is never said to hold more than it does. */
export function heldLabel(option: Pick<PayOption, 'heldRaw' | 'decimals' | 'source'>): string {
  const places = option.source === 'native' ? 4 : 2;
  return trimmed(option.heldRaw / POWER(option.decimals - places), places);
}

function trimmed(units: bigint, places: number): string {
  const digits = units.toString().padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return fraction ? `${digits.slice(0, -places)}.${fraction}` : digits.slice(0, -places);
}
