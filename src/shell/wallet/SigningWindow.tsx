'use client';

import { useEffect, useRef, useState } from 'react';

import { saveRecord } from '@/lib/wallet/device/record';
import { signerClient, type SigningStep } from '@/lib/wallet/device/signer/client';
import { reportClientError } from '@/lib/ui/report-client-error';
import { Sheet } from '@/ui/Sheet';
import { SigningStatus } from './connect/SigningStatus';
import { useWalletState } from './useWalletState';

const TITLE_ID = 'signing-window-title';

/**
 * Says where the person's attention should be while the signing page is up,
 * and gives the browser the tap it wants when it would not open the window by
 * itself.
 */
export function SigningWindow() {
  const [step, setStep] = useState<SigningStep | null>(null);
  useEffect(() => signerClient().watch(setStep), []);
  const { connectDevice } = useWalletState();
  const connect = useRef(connectDevice);
  useEffect(() => {
    connect.current = connectDevice;
  });
  useEffect(
    () =>
      signerClient().late(({ address, synced }) => {
        saveRecord({ credentialId: null, address, synced });
        connect.current();
        reportClientError({ message: 'A wallet from the signing page arrived after this page stopped waiting' });
      }),
    [],
  );
  if (!step) return null;
  return (
    <Sheet open onClose={step.cancel} labelledBy={TITLE_ID} className="sm:max-w-[440px]">
      <SigningStatus step={step} titleId={TITLE_ID} />
    </Sheet>
  );
}
