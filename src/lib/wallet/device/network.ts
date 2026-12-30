import { createPublicClient, decodeFunctionData, fallback, http, type Address, type PublicClient } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { COMMERCE_TOKEN_ABI } from '@/lib/erc8183/hire-calls';
import { PANCAKE_V3_SWAP_ROUTER } from '@/lib/pancakeswap/swap';
import { IDENTITY_REGISTRY, REPUTATION_REGISTRY } from '@/lib/reviews/onchain';
import { browserRpcUrls } from '@/lib/wallet/browser-rpc';

import { askToSign } from './approvals';
import type { BatchCall } from './batch';
import { DEVICE_WALLET_CHAINS } from './chains';
import type { KnownContracts } from './describe';
import { createDeviceProvider, type DeviceProvider } from './provider';
import { readRecord } from './record';
import { spendingLimits } from './spending';

/* What the wallet reads and asks through. Loaded when it is first used, not with the list of wallets. */

const clients = new Map<number, PublicClient>();

/** The reader the wallet prices and sends with, over the same nodes as the rest of the page. */
export function deviceClient(chainId: number): PublicClient {
  const made = clients.get(chainId);
  if (made) return made;
  const chain = chainId === 56 ? bsc : bscTestnet;
  const client = createPublicClient({ chain, transport: fallback(browserRpcUrls(chainId, chain.rpcUrls.default.http[0]).map((url) => http(url))) }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

export function knownContracts(chainId: number): KnownContracts {
  const { commerce, router, policy } = correctedErc8183Addresses(chainId);
  return { commerce, router, policy, registry: IDENTITY_REGISTRY[chainId], reviews: REPUTATION_REGISTRY[chainId], swap: PANCAKE_V3_SWAP_ROUTER };
}

/** A lone payment names a job and an amount but not the token, so the escrow is asked which one. */
async function jobToken(chainId: number, calls: readonly BatchCall[]): Promise<Address | null> {
  const { commerce } = knownContracts(chainId);
  if (calls.length !== 1 || calls[0].to.toLowerCase() !== commerce.toLowerCase()) return null;
  try {
    const { functionName, args } = decodeFunctionData({ abi: COMMERCE_TOKEN_ABI, data: calls[0].data });
    if (functionName !== 'fund' && functionName !== 'setBudget') return null;
    return await deviceClient(chainId).readContract({ address: commerce, abi: COMMERCE_TOKEN_ABI, functionName: 'jobPaymentToken', args: [args[0]] });
  } catch {
    return null;
  }
}

let provider: DeviceProvider | null = null;

export function deviceProvider(): DeviceProvider {
  provider ??= createDeviceProvider({ address: () => readRecord()?.address ?? null, ask: askToSign, client: deviceClient, chains: DEVICE_WALLET_CHAINS, jobToken, contracts: knownContracts, limits: spendingLimits(() => localStorage) });
  return provider;
}
