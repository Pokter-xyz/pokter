'use client';

import { useState } from 'react';

import { createDeviceWallet, NoDeviceKey, OlderPasskey, openDeviceWallet } from '@/lib/wallet/device/ceremony';
import { Refused, WindowClosed } from '@/lib/wallet/device/errors';
import { saveRecord } from '@/lib/wallet/device/record';
import { signerClient } from '@/lib/wallet/device/signer/client';
import { SIGNER_ORIGIN } from '@/lib/wallet/device/signer/origin';
import { readOpened } from '@/lib/wallet/device/signer/protocol';
import { reportClientError } from '@/lib/ui/report-client-error';
import { devicePasskeyError } from '@/lib/wallet/passkey-errors';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';
import { DEVICE_MONEY_NOTE } from './PasskeyMoneyNote';
import type { WalletState } from './useWalletState';

/** Has the signing page make or open the wallet. It keeps the passkey's id; this page keeps the address. */
async function onSigningPage(kind: 'create' | 'open') {
  const { address, synced } = readOpened(await signerClient().ask({ kind }));
  saveRecord({ credentialId: null, address, synced });
}

/** Making a passkey wallet, or opening one made before, on this device or another the passkey reached. */
export function DeviceWalletView({ w }: { w: WalletState }) {
  const [busy, setBusy] = useState<'creating' | 'opening' | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [unanswered, setUnanswered] = useState(() => SIGNER_ORIGIN !== null && signerClient().unanswered());

  async function run(kind: 'creating' | 'opening', act: () => Promise<unknown>) {
    setBusy(kind);
    setFailure(null);
    setUnanswered(false);
    try {
      await act();
      w.connectDevice();
    } catch (cause) {
      if (cause instanceof WindowClosed) {
        setUnanswered(true);
        reportClientError({ message: `The signing window closed without an answer (${kind})` });
      }
      /* Cancelled on the signing page, which already said so. */
      else if (!(cause instanceof Refused)) setFailure(cause);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <p className="text-sm leading-relaxed text-ink-2">
        Your Face ID, fingerprint or device PIN is the key. There is no app to install and no words to write down, and
        Pokter never sees or keeps the key. It is an ordinary wallet address, so you can take the key and use it in any
        wallet app.
      </p>
      <Notice tone="watch" title={DEVICE_MONEY_NOTE.title}>{DEVICE_MONEY_NOTE.body}</Notice>
      {unanswered && (
        <Notice tone="watch" title="Pokter did not hear back from the signing page">
          If you made a wallet there, press I already have one to open it. Making another gives you a second address.
        </Notice>
      )}
      {failure instanceof OlderPasskey ? (
        <Notice
          tone="neutral"
          title="That is your older test wallet"
          action={
            <Button size="s" intent="secondary" onClick={() => void w.passkey.recover()} busy={w.passkey.busy === 'recovering'}>
              Open the older wallet
            </Button>
          }
        >
          Its passkey is named “Pokter”. A new wallet’s is named “Pokter wallet” with the day you made it, so choose that
          one. If you have not made one yet, press Create a passkey wallet.
        </Notice>
      ) : failure ? (
        <Notice tone="bad" title={failure instanceof NoDeviceKey ? 'This device cannot hold the wallet' : 'The passkey step did not finish'}>{devicePasskeyError(failure)}</Notice>
      ) : null}
      {w.passkey.error && <Notice tone="bad">{w.passkey.error}</Notice>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={() => void run('creating', SIGNER_ORIGIN ? () => onSigningPage('create') : createDeviceWallet)} busy={busy === 'creating'} disabled={busy !== null} className="sm:flex-1">
          Create a passkey wallet
        </Button>
        <Button intent="secondary" onClick={() => void run('opening', SIGNER_ORIGIN ? () => onSigningPage('open') : openDeviceWallet)} busy={busy === 'opening'} disabled={busy !== null} className="sm:flex-1">
          I already have one
        </Button>
      </div>
      {SIGNER_ORIGIN && (
        <button type="button" onClick={() => void run('opening', openDeviceWallet)} disabled={busy !== null} className="link self-start text-[13px] text-ink-3">
          Open a test wallet made before the signing page
        </button>
      )}
      {busy && !SIGNER_ORIGIN && (
        <p className="text-[13px] text-ink-3" role="status">
          {busy === 'creating' ? 'Your device may ask twice: once to make the passkey, once to open the wallet.' : 'Waiting for your device’s passkey prompt…'}
        </p>
      )}
    </>
  );
}
