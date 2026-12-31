'use client';

import { useEffect, useState } from 'react';

import { connectErrorMessage } from '@/lib/wallet/errors';
import { Button } from '@/ui/Button';
import type { WalletState } from '../useWalletState';
import { Status, WalletPicture } from './parts';

const SLOW_MS = 8_000;

/** The wallet pressed is being asked, or said no. */
export function WalletStatus({ w, onBack }: { w: WalletState; onBack: () => void }) {
  const wallet = w.asked!;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!w.connecting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [w.connecting]);
  const other = (
    <Button intent="ghost" onClick={onBack}>
      Choose another way
    </Button>
  );

  if (w.connecting) {
    return (
      <Status busy picture={<WalletPicture src={wallet.icon} size={56} />} title={`Continue in ${wallet.name}`} actions={other}>
        <p>Approve the connection there. It shares your address and moves nothing.</p>
        {slow && <p className="text-ink-3">Nothing opened? Press the wallet’s icon beside your browser’s address bar.</p>}
      </Status>
    );
  }
  return (
    <Status
      picture={<WalletPicture src={wallet.icon} size={56} />}
      title={`${wallet.name} did not connect`}
      actions={
        <>
          <Button onClick={() => w.connectWallet(wallet.id)}>Try again</Button>
          {other}
        </>
      }
    >
      <p>{connectErrorMessage(w.connectError ?? '')}</p>
    </Status>
  );
}
