import 'server-only';

import { createPublicClient, erc20Abi, type Address } from 'viem';
import { bsc } from 'viem/chains';

import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';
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
  const [balance, bnb, gasPrice] = await Promise.all([
    read.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [wallet] }),
    read.getBalance({ address: wallet }),
    read.getGasPrice(),
  ]);
  return { token: balance, bnb, gasPrice };
}
