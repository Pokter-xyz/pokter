import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { PANCAKE_V3_SWAP_ROUTER } from '@/lib/pancakeswap/swap';
import { IDENTITY_REGISTRY, REPUTATION_REGISTRY } from '@/lib/reviews/onchain';

import { askToSign } from './approvals';
import { DEVICE_WALLET_CHAINS } from './chains';
import type { KnownContracts } from './describe';
import { createDeviceProvider, type DeviceProvider } from './provider';
import { deviceClient, jobTokenOf } from './reads';
import { readRecord } from './record';
import { signerClient } from './signer/client';
import { withSigner } from './signer/provider';
import { spendingLimits } from './spending';

/* What the wallet asks through. Loaded when it is first used, not with the list of wallets. */

export function knownContracts(chainId: number): KnownContracts {
  const { commerce, router, policy } = correctedErc8183Addresses(chainId);
  return { commerce, router, policy, registry: IDENTITY_REGISTRY[chainId], reviews: REPUTATION_REGISTRY[chainId], swap: PANCAKE_V3_SWAP_ROUTER };
}

let provider: DeviceProvider | null = null;

export function deviceProvider(): DeviceProvider {
  provider ??= withSigner(createDeviceProvider({
    address: () => readRecord()?.address ?? null,
    ask: askToSign,
    client: deviceClient,
    chains: DEVICE_WALLET_CHAINS,
    jobToken: (chainId, calls) => jobTokenOf(chainId, knownContracts(chainId).commerce, calls),
    contracts: knownContracts,
    limits: spendingLimits(() => localStorage),
  }), readRecord, (ask) => signerClient().ask(ask));
  return provider;
}
