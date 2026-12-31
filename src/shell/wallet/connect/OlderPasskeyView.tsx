import { NETWORK_LABEL } from '@/lib/network/presentation';
import { PASSKEY_SETUP_CHAINS } from '@/lib/wallet/passkey-networks';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';
import { passkeyMoneyNote } from '../PasskeyMoneyNote';
import type { WalletState } from '../useWalletState';

const NEW_PASSKEY_NOTE = passkeyMoneyNote({ chains: PASSKEY_SETUP_CHAINS });

/** The smart-account passkey wallet, offered where the device wallet is off. */
export function OlderPasskeyView({ w }: { w: WalletState }) {
  const { busy, error } = w.passkey;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-ink-2">
        It is a smart account on {NETWORK_LABEL}, and its address works only on Pokter. If you made one before on any
        device synced to the same passkey account, open that one, or you will have two addresses.
      </p>
      {NEW_PASSKEY_NOTE && <Notice tone="watch" title={NEW_PASSKEY_NOTE.title}>{NEW_PASSKEY_NOTE.body}</Notice>}
      {error && <Notice tone="bad" title="The passkey step did not finish">{error}</Notice>}
      <div className="flex flex-col gap-2">
        <Button size="l" onClick={() => void w.passkey.create()} busy={busy === 'creating'} disabled={busy !== null}>
          Create a passkey wallet
        </Button>
        <Button size="l" intent="secondary" onClick={() => void w.passkey.recover()} busy={busy === 'recovering'} disabled={busy !== null}>
          I already have one
        </Button>
      </div>
      {busy && (
        <p className="text-[13px] text-ink-3" role="status">
          Waiting for your device&rsquo;s passkey prompt…
        </p>
      )}
    </div>
  );
}
