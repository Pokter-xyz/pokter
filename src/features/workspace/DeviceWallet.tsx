'use client';

import { useState } from 'react';

import { DEVICE_MONEY_NOTE } from '@/shell/wallet/PasskeyMoneyNote';
import { revealKey } from '@/lib/wallet/device/ceremony';
import type { DeviceWalletRecord } from '@/lib/wallet/device/record';
import { signerClient } from '@/lib/wallet/device/signer/client';
import { devicePasskeyError } from '@/lib/wallet/passkey-errors';
import { Button } from '@/ui/Button';
import { CodeBlock } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';

/** What the owner of a passkey wallet needs to know about keeping it, above their balances. */
export function DeviceWalletNote({ record }: { record: DeviceWalletRecord }) {
  return (
    <Notice tone="watch" className="mb-6" title={DEVICE_MONEY_NOTE.title}>
      {DEVICE_MONEY_NOTE.body}
      {record.synced === false && ' This passkey is on this device only. If you lose the device, only a saved key brings the wallet back.'}
    </Notice>
  );
}

/** The private key, shown to its owner after a fresh passkey prompt and gone when the sheet closes. A wallet of the signing page has it shown there. */
export function SaveKeyButton({ record }: { record: DeviceWalletRecord }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    try {
      setKey(await revealKey(record));
    } catch (cause) {
      setError(devicePasskeyError(cause));
    } finally {
      setBusy(false);
    }
  }
  function close() {
    setOpen(false);
    setKey(null);
    setError(null);
  }

  return (
    <>
      <Button intent="secondary" size="s" onClick={() => (record.credentialId === null ? void signerClient().ask({ kind: 'key', wallet: record.address }).catch(() => undefined) : setOpen(true))} icon={<Icon.Key size={14} />}>
        Save the key
      </Button>
      <Sheet open={open} onClose={close} title="Save the key">
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-ink-2">
            With this key you can open the wallet in MetaMask or any other wallet app, even without the passkey. Keep it in a
            password manager or on paper.
          </p>
          <Notice tone="watch">Anyone who has the key can take everything in this wallet. Never send it to anybody, and Pokter will never ask for it.</Notice>
          {error && <Notice tone="bad">{error}</Notice>}
          {key ? (
            <CodeBlock wrap label="Copy the key">{key}</CodeBlock>
          ) : (
            <Button onClick={() => void show()} busy={busy} className="self-start">
              Show the key
            </Button>
          )}
        </div>
      </Sheet>
    </>
  );
}
