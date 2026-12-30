'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

import { WalletProviders } from '@/lib/wallet/Providers';
import { DEVICE_WALLET_ON } from '@/lib/wallet/device/chains';
import { SIGNER_ORIGIN } from '@/lib/wallet/device/signer/origin';
import { ConnectProvider } from './ConnectProvider';

const DeviceApproval = dynamic(() => import('./DeviceApproval').then((module) => module.DeviceApproval), { ssr: false });

const SigningWindow = dynamic(() => import('./SigningWindow').then((module) => module.SigningWindow), { ssr: false });

/**
 * Wallet context (wagmi, react-query, passkey) plus the connect sheet.
 * Mounted by the layouts that act on a wallet (app, hire flow) and by the
 * public header's lazily loaded account island, so public pages do not
 * ship the wallet libraries in their first load.
 */
export function WalletRoot({ children }: { children: ReactNode }) {
  return (
    <WalletProviders>
      <ConnectProvider>{children}</ConnectProvider>
      {DEVICE_WALLET_ON && <DeviceApproval />}
      {DEVICE_WALLET_ON && SIGNER_ORIGIN && <SigningWindow />}
    </WalletProviders>
  );
}
