import { createConfig, fallback, http } from 'wagmi';
import { bsc, bscTestnet } from 'wagmi/chains';
import { injected } from 'wagmi/connectors/injected';
import { walletConnect } from 'wagmi/connectors/walletConnect';

import { DEVICE_WALLET_ON } from './device/chains';
import { deviceWallet } from './device/connector';

/**
 * Wallet configuration.
 *
 * Injected for desktop extensions — MetaMask, Rabby, anything exposing
 * EIP-1193 on `window` — and WalletConnect for everything else.
 *
 * This was injected-only, on the reasoning that WalletConnect needed a
 * project id and a relay "for a flow that never leaves the user's own
 * browser". That held while a passkey was the answer on a phone. It stopped
 * holding the moment the browser wallet became the default way in and the
 * campaign guidance started telling people to use one: a phone has no
 * injected provider, so the recommended path offered nothing, and the only
 * remaining option was the passkey the campaign guidance warns against.
 * Mobile had no working route at all.
 *
 * The project id is read from the environment and the connector is omitted
 * when it is missing, so a deployment without one degrades to what this file
 * did before rather than failing to build. `PROJECT_ID` is public by design
 * — it identifies the relay app, it is not a secret.
 *
 * Both chains are configured because the marketplace indexes mainnet agents
 * while the escrow with funds runs on testnet, and the UI has to be able to
 * name which chain a user is actually on.
 */
/**
 * Pulled out so the rule is testable without reloading this module, which
 * builds a live wagmi config at import and cannot be re-evaluated per case.
 * A blank or whitespace value is absent: an empty string reaching the relay
 * is a runtime error at connect time rather than a missing feature at build
 * time, which is the worse of the two.
 */
export function walletConnectProjectId(
  raw: string | undefined = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID,
): string | null {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

const WALLETCONNECT_PROJECT_ID = walletConnectProjectId();

export const walletConnectConfigured = WALLETCONNECT_PROJECT_ID !== null;

/**
 * What the WalletConnect connector is built with, pulled out for the same
 * reason as the project id.
 *
 * `telemetryEnabled: false` because the WalletConnect core reports usage
 * events to WalletConnect's own servers unless told not to, and Pokter's
 * privacy notice says it runs no third-party analytics. The relay that
 * carries the connection is unaffected: that is the service the person
 * asked for when they chose to connect this way.
 */
export function walletConnectParameters(projectId: string, appUrl: string = process.env.NEXT_PUBLIC_APP_URL ?? 'https://pokter.xyz') {
  return {
    projectId,
    showQrModal: true,
    telemetryEnabled: false,
    metadata: {
      name: 'Pokter',
      description: 'Find, compare and hire AI agents on BNB Chain.',
      url: appUrl,
      icons: [`${appUrl}/brand/pokter-app-icon-192.png`],
    },
  } satisfies Parameters<typeof walletConnect>[0];
}

export const wagmiConfig = createConfig({
  chains: [bscTestnet, bsc],
  connectors: [
    injected(),
    // Browser only: its storage layer needs indexedDB, which the server lacks.
    ...(WALLETCONNECT_PROJECT_ID && typeof window !== 'undefined' ? [walletConnect(walletConnectParameters(WALLETCONNECT_PROJECT_ID))] : []),
    ...(DEVICE_WALLET_ON ? [deviceWallet()] : []),
  ],
  /*
   * Two nodes per chain. The public node sometimes refuses a receipt seconds
   * old as "archive" data ("Invalid parameters were provided to the RPC
   * method"), which failed a buyer's review publish after the transaction
   * had already gone through; BNB Chain's own node answers receipts.
   */
  transports: {
    [bscTestnet.id]: fallback([http('https://bsc-testnet-rpc.publicnode.com'), http('https://data-seed-prebsc-1-s1.bnbchain.org:8545')]),
    [bsc.id]: fallback([http('https://bsc-rpc.publicnode.com'), http('https://bsc-dataseed.bnbchain.org')]),
  },
  ssr: true,
});

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig;
  }
}

/*
 * The chain the wallet is connected and switched to. It follows the same
 * variable as WALLET_NETWORK and NETWORK_LABEL, so the "Switch to …" button
 * cannot name one chain and move the wallet to the other.
 */
export const ESCROW_CHAIN = process.env.NEXT_PUBLIC_ALTANA_NETWORK === 'bnb' ? bsc : bscTestnet;
