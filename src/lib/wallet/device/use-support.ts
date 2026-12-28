'use client';

import { useEffect, useState } from 'react';

import { canHoldDeviceWallet } from './ceremony';
import { DEVICE_WALLET_ON } from './chains';

/** Whether this browser can hold a device wallet. Assumed so until it says otherwise, and asked only once `needed`. */
export function useDeviceSupport(needed: boolean): boolean {
  const [can, setCan] = useState(true);
  useEffect(() => {
    if (!needed || !DEVICE_WALLET_ON) return;
    let gone = false;
    void canHoldDeviceWallet().then((answer) => {
      if (!gone) setCan(answer);
    });
    return () => {
      gone = true;
    };
  }, [needed]);
  return can;
}
