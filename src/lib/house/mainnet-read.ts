import 'server-only';

import { createPublicClient, type Address } from 'viem';
import { bsc } from 'viem/chains';

import { readTransport } from '@/lib/chain/rpc';
import { publicReadUrls } from '@/lib/chain/transport';

import { readTokenContract, type TokenContractRead } from './token-contract';

/* Mainnet, as the board and the agentic hire read it: public nodes first, NodeReal behind them when its key is set. */
function makeClient() {
  return createPublicClient({ chain: bsc, transport: readTransport(56, publicReadUrls(56, process.env.BSC_MAINNET_RPC_URL)) });
}
let mainnet: ReturnType<typeof makeClient> | null = null;

/**
 * Whether an address on BNB Chain mainnet is an ERC-20 token, for the house
 * agents deciding whether a request names something they can check: the
 * proposals (`proposals-server.ts`) and the free checks
 * (`free-checks-server.ts`) read it the same way. Throws when the chain
 * could not be read.
 */
export function readMainnetToken(address: Address): Promise<TokenContractRead> {
  return readTokenContract((mainnet ??= makeClient()), address);
}
