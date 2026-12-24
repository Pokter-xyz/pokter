import { erc20Abi, type Address, type PublicClient } from 'viem';

import { displaySymbol, formatAmount, isDefaultHireToken, tokenName, type PaymentToken } from '@/lib/network/tokens';
import { costLabel, heldLabel, type PayOption, type PaySourceId } from './pay-with';

/**
 * The one question about money on the checkout: what do you want to pay with?
 *
 * It used to be asked twice. Before the price, "Ask the agent to price in";
 * after it, "Pay with", and only for a wallet that was short. A buyer who
 * holds USDT means one thing by both. So the choice is what leaves the
 * wallet: the agent is asked to price in it, and if the agent signs in
 * another token, Pokter swaps for that one, or says why it cannot.
 */

/**
 * - `ready`: can be chosen.
 * - `short`: the wallet does not hold enough of it.
 * - `fees`: BNB, kept for the network fee because the wallet already holds the agent's token.
 * - `declined`: the agent's price is in another token, which the wallet already holds.
 */
export type PayChoiceState = 'ready' | 'short' | 'fees' | 'declined';

export interface PayChoice {
  source: PaySourceId;
  /** As the buyer knows it: "USDT", "$U", "BNB". */
  symbol: string;
  /** In full: "Binance-Peg USDT". */
  name: string;
  /** What the wallet holds, or null while there is no wallet or it has not been read. */
  held: string | null;
  state: PayChoiceState;
}

export type HeldBalances = ReadonlyMap<PaySourceId, bigint>;

const same = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/** The two amounts compared as money, whatever each token's decimals. */
const covers = (heldRaw: bigint, heldDecimals: number, neededRaw: bigint, neededDecimals: number) => heldRaw * 10n ** BigInt(neededDecimals) >= neededRaw * 10n ** BigInt(heldDecimals);

export function payChoices(input: {
  /** The tokens Pokter offers on this network, in the order to show them. */
  offered: readonly PaymentToken[];
  /** The token the agent signed its price in, or is expected to before it has. */
  payable: PaymentToken;
  /** The signed price, or null before there is one. */
  priceRaw: bigint | null;
  /** Whether the agent can still be asked for another token: it signs its own price, and no proposal has fixed it. */
  askable: boolean;
  /** Whether Pokter can swap one token for another here. Test tokens have no price, so not on testnet. */
  swaps: boolean;
  /** The token last asked for, when there was one. */
  asked: string | null;
  /** A passkey wallet that can fund $U alone. */
  dollarUOnly: boolean;
  /** Null while there is no wallet, or its balances have not been read. */
  held: HeldBalances | null;
  /** Whether the wallet is known to be short of the signed price. */
  short: boolean;
  /** What Pokter found a short wallet can pay with instead (`planPayWith`). */
  options: readonly PayOption[];
  nativeSymbol: string;
}): PayChoice[] {
  const { payable, priceRaw, held, short, options } = input;
  const swappable = (source: PaySourceId) => options.some((o) => same(o.source, source) && o.affordable);
  const label = (source: PaySourceId, decimals: number) => {
    const raw = held?.get(source);
    return raw === undefined ? null : heldLabel({ source, heldRaw: raw, decimals });
  };

  /* In the order given, whatever is chosen: a list that moves under the pointer is how the wrong money gets picked. */
  const kept = input.offered.filter((t) => {
    if (same(t.address, payable.address)) return true;
    if (input.dollarUOnly) return swappable(t.address) || (input.askable && isDefaultHireToken(t));
    return input.swaps || input.askable;
  });
  const tokens = kept.some((t) => same(t.address, payable.address)) ? kept : [payable, ...kept];

  const tokenState = (t: PaymentToken): PayChoiceState => {
    if (held === null || priceRaw === null) return 'ready';
    if (same(t.address, payable.address)) return short ? 'short' : 'ready';
    if (short && swappable(t.address)) return 'ready';
    /* Asked already, and the agent answered in the token the wallet holds: asking again changes nothing. */
    if (!short && same(t.address, input.asked)) return 'declined';
    if (!input.askable) return short ? 'short' : 'declined';
    /* A balance that could not be read is not a zero: the buyer may still ask for it. */
    const raw = held.get(t.address);
    return raw === undefined || covers(raw, t.decimals, priceRaw, payable.decimals) ? 'ready' : 'short';
  };

  const choices: PayChoice[] = tokens.map((t) => ({ source: t.address, symbol: displaySymbol(t), name: tokenName(t), held: label(t.address, t.decimals), state: tokenState(t) }));

  if (input.swaps || swappable('native')) {
    const state: PayChoiceState = held === null || priceRaw === null ? 'ready' : !short ? 'fees' : swappable('native') ? 'ready' : 'short';
    choices.push({ source: 'native', symbol: input.nativeSymbol, name: input.nativeSymbol, held: label('native', 18), state });
  }
  return choices;
}

/**
 * Which choice is the one being paid with.
 *
 * The buyer's pick stands until the wallet and the price say otherwise. Then
 * it is whatever will actually leave the wallet: the agent's own token when
 * the wallet holds it, and otherwise the swap the payment is built from.
 * Showing the pick while paying with something else would be the one thing
 * this list must never do.
 */
export function payingSource(input: {
  pick: PaySourceId | null;
  payable: Pick<PaymentToken, 'address'>;
  /** A signed price and a wallet whose balance of it has been read. */
  settled: boolean;
  short: boolean;
  /** The swap the payment is built from, when it needs one. */
  chosen: Pick<PayOption, 'source'> | null;
}): PaySourceId {
  if (!input.settled) return input.pick ?? input.payable.address;
  return input.short && input.chosen ? input.chosen.source : input.payable.address;
}

/** What the wallet holds of each token offered, and of BNB. One that could not be read is left out, never called zero. */
export async function readHeld(read: Pick<PublicClient, 'readContract' | 'getBalance'>, account: Address, tokens: readonly PaymentToken[]): Promise<HeldBalances> {
  const sources: Array<[PaySourceId, () => Promise<bigint>]> = [
    ...tokens.map((t): [PaySourceId, () => Promise<bigint>] => [t.address, () => read.readContract({ address: t.address, abi: erc20Abi, functionName: 'balanceOf', args: [account] })]),
    ['native', () => read.getBalance({ address: account })],
  ];
  const answers = await Promise.allSettled(sources.map(([, balance]) => balance()));
  return new Map(answers.flatMap((a, i) => (a.status === 'fulfilled' ? [[sources[i][0], a.value] as const] : [])));
}

/** The most the buyer agreed to spend, and the price it was for. */
export interface AgreedSpend {
  source: PaySourceId;
  maxIn: bigint;
  requiredRaw: bigint;
}

/**
 * Whether a swap can still be made for the amount the buyer agreed to.
 *
 * BNB's price moves by the second, so the cost worked out again is rarely
 * the one that was ticked. While the swap still fits under the agreed
 * ceiling, that ceiling stands and the tick stays; once it does not, the
 * new amount has to be agreed to. The ceiling is 1% above the quote, so the
 * swap fits for as long as the new ceiling is within that 1%.
 */
export function agreementHolds(agreed: AgreedSpend | null, now: Pick<PayOption, 'source' | 'maxIn'> | null, requiredRaw: bigint): boolean {
  if (!agreed || !now) return false;
  return agreed.source === now.source && agreed.requiredRaw === requiredRaw && now.maxIn * 100n <= agreed.maxIn * 101n;
}

/**
 * What leaves the wallet, in words.
 *
 * A wallet that holds part of the price spends that part and swaps only for
 * the rest, so the total is both: "0.03 $U + 0.0201 USDT".
 */
export function paymentWords(input: { payable: PaymentToken; requiredRaw: bigint; swap: (Pick<PayOption, 'source' | 'decimals' | 'symbol' | 'maxIn'> & { missingRaw: bigint }) | null }): { total: string; atMost: boolean } {
  const { payable, requiredRaw, swap } = input;
  const symbol = displaySymbol(payable);
  if (!swap) return { total: `${formatAmount(payable.chainId, payable.address, requiredRaw)?.amount ?? requiredRaw} ${symbol}`, atMost: false };
  const cost = `${costLabel(swap.maxIn, swap)} ${swap.symbol}`;
  const fromWallet = requiredRaw - swap.missingRaw;
  return { total: fromWallet > 0n ? `${costLabel(fromWallet, { source: payable.address, decimals: payable.decimals })} ${symbol} + ${cost}` : cost, atMost: true };
}
