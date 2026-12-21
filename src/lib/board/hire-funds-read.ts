import 'server-only';

import { createPublicClient, erc20Abi, type Address } from 'viem';
import { bsc } from 'viem/chains';

import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';
import { displaySymbol, offeredTokens, type PaymentToken } from '@/lib/network/tokens';
import { BOARD_CHAIN_ID } from './contract';

import type { FundsHeld } from './hire-funds';

/**
 * What a wallet holds, for the check in `hire-funds.ts`.
 *
 * Kept apart from that file so the wording a holder reads stays testable
 * without a chain, and apart from `hire-server.ts` so the step machine
 * takes this as a dependency rather than reaching for a node itself.
 *
 * Its own client, rather than the board's: that one is narrowed to
 * `readContract` and `simulateContract` on purpose, and a native balance
 * and the gas price are not contract reads. Same chain and the same
 * transport, so the same fallbacks apply.
 */
let client: ReturnType<typeof makeClient> | null = null;
function makeClient() {
  return createPublicClient({
    chain: bsc,
    transport: readTransport(BOARD_CHAIN_ID, publicReadUrls(BOARD_CHAIN_ID, process.env.BSC_MAINNET_RPC_URL)),
    batch: { multicall: true },
  });
}

/**
 * The three reads go out together: the token balance batches through
 * multicall and the other two are their own calls, so the check costs one
 * round trip rather than three.
 */
export async function readHireFunds(wallet: Address, token: Address): Promise<FundsHeld> {
  const read = (client ??= makeClient());
  const others = offeredTokens(BOARD_CHAIN_ID).filter((t) => t.address.toLowerCase() !== token.toLowerCase());
  const [balance, bnb, gasPrice, held] = await Promise.all([
    read.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [wallet] }),
    read.getBalance({ address: wallet }),
    read.getGasPrice(),
    /* The other dollar tokens are a suggestion, not the check: if they cannot be read, the check still stands. */
    balancesOf(wallet, others).catch(() => []),
  ]);
  return { token: balance, bnb, gasPrice, stables: held.map(({ token: t, balance: b }) => ({ symbol: displaySymbol(t), balance: b, decimals: t.decimals })) };
}

/**
 * What a wallet holds of every dollar token the escrow on BNB Chain takes,
 * for pricing a request in one the poster can pay (`draftTokenFor`). One
 * multicall round trip.
 */
export async function readStableBalances(wallet: Address): Promise<Array<{ token: PaymentToken; balance: bigint }>> {
  return balancesOf(wallet, offeredTokens(BOARD_CHAIN_ID));
}

async function balancesOf(wallet: Address, tokens: readonly PaymentToken[]): Promise<Array<{ token: PaymentToken; balance: bigint }>> {
  if (tokens.length === 0) return [];
  const read = (client ??= makeClient());
  const balances = await Promise.all(tokens.map((t) => read.readContract({ address: t.address, abi: erc20Abi, functionName: 'balanceOf', args: [wallet] })));
  return tokens.map((t, i) => ({ token: t, balance: balances[i] }));
}
