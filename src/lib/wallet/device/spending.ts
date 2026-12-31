import { decodeFunctionData, erc20Abi, formatUnits, parseAbi, parseUnits, type Address } from 'viem';

import { nativeSymbolFor } from '@/lib/network/presentation';
import { paymentTokenAt } from '@/lib/network/tokens';
import { readSwap } from '@/lib/pancakeswap/swap';

import type { BatchCall } from './batch';
import { describeCalls, describeTypedData, type KnownContracts } from './describe';
import { DeviceWalletError } from './errors';

/*
 * How much a device wallet may let out in a day.
 *
 * Every payment is measured before it is shown and again as it is signed.
 * One that cannot be measured is refused, since a limit with a way round it
 * is no limit. It holds against a page that asks for too much. It does not
 * hold against code running where the key is made, which could sign without
 * asking here.
 */

export interface Spend {
  /** Dollar coins, in 18 decimals whatever the coin's own. */
  dollars: bigint;
  /** The network's own coin, fees included. Kept apart from dollars, so no price has to be trusted. */
  native: bigint;
}

/** Networks with real money. A network not named here has no limit. */
export const DAILY_LIMITS: Readonly<Record<number, Spend>> = {
  56: { dollars: parseUnits('50', 18), native: parseUnits('0.05', 18) },
};

const DAY = 24 * 60 * 60_000;
const FUND = parseAbi(['function fund(uint256 jobId, uint256 budget, bytes data)']);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every coin a job can be paid in is a dollar coin. */
function dollars(chainId: number, token: string, raw: bigint): bigint {
  const known = paymentTokenAt(chainId, token);
  return known ? raw * 10n ** BigInt(18 - known.decimals) : 0n;
}

export interface CallsToMeasure {
  calls: readonly BatchCall[];
  chainId: number;
  at: KnownContracts;
  jobToken: Address | null;
  wallet: Address;
  feeWei: bigint;
}

/**
 * The most a set of calls can take from the wallet; null when that is not
 * known. Leave to take a coin counts as the coin taken. A payment into the
 * escrow and the leave given for it are one payment, and coins a swap brings
 * back pay for what follows it.
 */
export function spendOfCalls({ calls, chainId, at, jobToken, wallet, feeWei }: CallsToMeasure): Spend | null {
  if (!describeCalls(calls, chainId, at, jobToken, wallet).known) return null;
  let native = feeWei;
  let [sent, allowedEscrow, funded, bought] = [0n, 0n, 0n, 0n];
  let payToken: string | null = jobToken;
  for (const { to, data, value } of calls) {
    native += value;
    if (data === '0x') continue;
    if (paymentTokenAt(chainId, to)) {
      const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data });
      if (functionName !== 'transfer' && functionName !== 'approve') return null;
      const amount = dollars(chainId, to, args[1]);
      if (functionName === 'approve' && same(args[0], at.commerce)) {
        allowedEscrow += amount;
        payToken = to;
      } else sent += amount;
    } else if (same(to, at.swap)) {
      const buys = readSwap(data)?.buys;
      if (buys) bought += dollars(chainId, buys.tokenOut, buys.amountOut);
    }
  }
  for (const { to, data } of calls) {
    if (!same(to, at.commerce)) continue;
    const budget = fundedBudget(data);
    if (budget === null) continue;
    if (!payToken) return null;
    funded += dollars(chainId, payToken, budget);
  }
  const out = sent + (allowedEscrow > funded ? allowedEscrow : funded) - bought;
  return { dollars: out > 0n ? out : 0n, native };
}

function fundedBudget(data: BatchCall['data']): bigint | null {
  try {
    return decodeFunctionData({ abi: FUND, data }).args[1];
  } catch {
    return null;
  }
}

type TypedData = Parameters<typeof describeTypedData>[0];

/** What a typed-data signature can take from the wallet; null when that is not known. */
export function spendOfTyped(typed: TypedData, chainId: number): Spend | null {
  if (!describeTypedData(typed, chainId).known) return null;
  if (!/^(?:Transfer|Receive)WithAuthorization$/.test(typed.primaryType ?? '')) return { dollars: 0n, native: 0n };
  return { dollars: dollars(chainId, String(typed.domain?.verifyingContract), BigInt(String(typed.message?.value ?? 0))), native: 0n };
}

interface Entry { wallet: string; chainId: number; at: number; dollars: string; native: string }

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'pokter.device-spending.v1';

export interface SpendingLimits {
  /** The limit on a network and what is left of it now. Null where there is none. */
  standing(wallet: Address, chainId: number): { of: Spend; left: Spend } | null;
  /** Throws when a payment is over the limit, or cannot be measured on a network that has one. */
  check(wallet: Address, chainId: number, spend: Spend | null): void;
  /** Checks again and writes the payment down. Called before the signature is made, so a signature is never uncounted. */
  count(wallet: Address, chainId: number, spend: Spend | null): void;
}

export function spendingLimits(store: () => Store, limits = DAILY_LIMITS, now: () => number = Date.now): SpendingLimits {
  function lastDay(): Entry[] {
    try {
      const kept = JSON.parse(store().getItem(KEY) ?? '[]') as Entry[];
      return kept.filter((entry) => now() - entry.at < DAY && BigInt(entry.dollars) >= 0n && BigInt(entry.native) >= 0n);
    } catch {
      return [];
    }
  }

  function standing(wallet: Address, chainId: number) {
    const of = limits[chainId];
    if (!of) return null;
    const before = lastDay().filter((entry) => entry.chainId === chainId && same(entry.wallet, wallet));
    const left = (coin: keyof Spend) => {
      const rest = of[coin] - before.reduce((sum, entry) => sum + BigInt(entry[coin]), 0n);
      return rest > 0n ? rest : 0n;
    };
    return { of, left: { dollars: left('dollars'), native: left('native') } };
  }

  function check(wallet: Address, chainId: number, spend: Spend | null): void {
    const now = standing(wallet, chainId);
    if (!now) return;
    if (!spend) throw new DeviceWalletError('Your passkey wallet could not tell how much that would spend, so it did not sign it. Nothing moved.');
    for (const [coin, words] of [['dollars', (raw: bigint) => `$${formatUnits(raw, 18)}`], ['native', (raw: bigint) => `${formatUnits(raw, 18)} ${nativeSymbolFor(chainId)}`]] as const) {
      if (spend[coin] <= now.left[coin]) continue;
      throw new DeviceWalletError(`That is over this wallet’s limit of ${words(now.of[coin])} in 24 hours. It can spend ${words(now.left[coin])} more right now. Nothing moved.`);
    }
  }

  return {
    standing,
    check,
    count(wallet, chainId, spend) {
      check(wallet, chainId, spend);
      if (!limits[chainId] || !spend) return;
      const entry: Entry = { wallet, chainId, at: now(), dollars: String(spend.dollars), native: String(spend.native) };
      try {
        store().setItem(KEY, JSON.stringify([...lastDay(), entry]));
      } catch {
        throw new DeviceWalletError('This browser will not let your passkey wallet keep count of what it spends, so it did not sign. Nothing moved. Leave private browsing and try again.');
      }
    },
  };
}
