'use client';

import { useEffect, useRef, useState } from 'react';

import { saveRecord } from '@/lib/wallet/device/record';
import { signerClient, type SigningStep } from '@/lib/wallet/device/signer/client';
import { SIGNER_NAME } from '@/lib/wallet/device/signer/origin';
import { reportClientError } from '@/lib/ui/report-client-error';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { useWalletState } from './useWalletState';

const WHAT: Record<SigningStep['ask']['kind'], string> = {
  create: 'make your wallet',
  open: 'open your wallet',
  key: 'see your key',
  sign: 'check it and approve with your passkey',
};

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
  const waiting = step.stage === 'open';

  return (
    <Sheet
      open
      onClose={step.cancel}
      title={waiting ? `Continue on ${SIGNER_NAME}` : 'One more tap'}
      icon={<span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-sunken"><Icon.Key size={17} /></span>}
      footer={
        <div className="flex gap-2 pb-4">
          <Button intent="secondary" onClick={step.cancel} className="flex-1">
            Cancel
          </Button>
          <Button onClick={step.show} className="flex-1">
            {waiting ? 'Show the window' : 'Continue'}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-ink-2">
        {waiting ? `A window opened at ${SIGNER_NAME}. Use it to ${WHAT[step.ask.kind]}.` : `Pokter’s signing page, ${SIGNER_NAME}, opens in its own window. Use it to ${WHAT[step.ask.kind]}.`} It closes by itself when you
        are done.
      </p>
      <p className="mt-3 text-sm leading-relaxed text-ink-3">Check that the address says {SIGNER_NAME}. Your passkey works nowhere else.</p>
    </Sheet>
  );
}
