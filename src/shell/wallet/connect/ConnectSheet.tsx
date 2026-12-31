'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useConfig } from 'wagmi';

import { cn } from '@/lib/ui/cn';
import { DEVICE_WALLET_ON } from '@/lib/wallet/device/chains';
import type { SigningStep } from '@/lib/wallet/device/signer/client';
import { Mark } from '@/shell/Logo';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { DeviceWalletView } from '../DeviceWalletView';
import { useWalletState } from '../useWalletState';
import { ConnectAside } from './ConnectAside';
import { NewToWallets } from './NewToWallets';
import { OlderPasskeyView } from './OlderPasskeyView';
import { SwitchNetwork } from './SwitchNetwork';
import { WalletChoices } from './WalletChoices';
import { WalletStatus } from './WalletStatus';

type View = 'choose' | 'passkey' | 'new';

/** Signing in: a split window on wider screens, one column on phones. */
export function ConnectSheet({ open, reason, passkeyUnavailable, onClose, onReopen }: { open: boolean; reason: string | null; passkeyUnavailable: string | null; onClose: () => void; onReopen: () => void }) {
  const w = useWalletState();
  const headingId = useId();
  const [view, setView] = useState<View>('choose');
  const [step, setStep] = useState<SigningStep | null>(null);
  const lastUsed = useLastUsed(open);

  /*
   * WalletConnect draws its own window as an ordinary page element, which can
   * never cover a native <dialog>. So this sheet steps aside for it, and comes
   * back with the error if the connection fails or is closed.
   */
  const handedOff = useRef(false);
  const connectWalletConnect = () => {
    handedOff.current = true;
    onClose();
    w.connectWalletConnect();
  };
  useEffect(() => {
    if (!handedOff.current || open) return;
    // Back with the error, or to switch a wallet that connected on another network.
    if (w.connectError || (w.address && w.wrongChain)) {
      handedOff.current = false;
      onReopen();
    } else if (w.address) {
      handedOff.current = false;
    }
  }, [open, w.connectError, w.address, w.wrongChain, onReopen]);

  // Close once something can sign. A browser wallet on the wrong network is
  // not "connected" for our purposes; the sheet stays open to switch it.
  const signedIn = Boolean(w.address) && !w.wrongChain;
  useEffect(() => {
    if (open && signedIn) onClose();
  }, [open, signedIn, onClose]);

  const wrongNetwork = w.wrongChain && w.externalConnected;
  const asking = !wrongNetwork && w.asked !== null && (w.connecting || w.connectError !== null);
  const back = wrongNetwork || step ? null : asking ? w.resetConnect : view !== 'choose' ? () => setView('choose') : null;

  /* The button that was pressed leaves with its screen, and would take the keyboard's place in the window with it. */
  const column = useRef<HTMLDivElement>(null);
  const screen = wrongNetwork ? 'network' : asking ? 'asking' : step ? 'step' : view;
  useEffect(() => {
    if (open && document.activeElement === document.body) column.current?.focus();
  }, [open, screen]);

  const close = () => {
    step?.cancel();
    w.resetConnect();
    onClose();
  };

  const body = () => {
    if (wrongNetwork) return <SwitchNetwork w={w} />;
    if (asking) return <WalletStatus w={w} onBack={w.resetConnect} />;
    if (view === 'passkey') return DEVICE_WALLET_ON ? <DeviceWalletView w={w} step={step} onStep={setStep} /> : <OlderPasskeyView w={w} />;
    if (view === 'new') return <NewToWallets onPasskey={passkeyUnavailable ? null : () => setView('passkey')} />;
    return <WalletChoices w={w} open={open} lastUsed={lastUsed} passkeyUnavailable={passkeyUnavailable} onPhone={connectWalletConnect} onPasskey={() => setView('passkey')} onNew={() => setView('new')} />;
  };

  return (
    <Sheet
      open={open}
      bare
      labelledBy={headingId}
      className="md:max-w-[880px]"
      onClose={close}
    >
      {/* A page holds two wallet areas, so two of these. Only the one that is open is drawn. */}
      {open && (
        <div className="grid md:h-[min(640px,92dvh-2px)] md:grid-cols-[minmax(0,0.82fr)_minmax(0,1fr)]">
          <ConnectAside about={view === 'passkey' ? 'passkey' : 'choose'} />
          <div ref={column} tabIndex={-1} className="flex min-w-0 flex-col overflow-y-auto outline-none overscroll-contain px-5 pb-5 pt-4 sm:px-8 sm:pb-7 sm:pt-5">
            <div className="-mx-2 flex h-9 shrink-0 items-center justify-between">
              {back ? <Corner label={view === 'choose' ? 'Back' : 'Other ways to sign in'} onClick={back} icon={<Icon.ChevronLeft size={18} />} /> : <Mark size={24} className="ml-2 md:invisible" />}
              <Corner label="Close" onClick={close} icon={<Icon.Close size={18} />} />
            </div>
            <Heading id={headingId} quiet={asking || step !== null} {...heading(wrongNetwork ? 'network' : view, reason)} />
            {body()}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function heading(view: View | 'network', reason: string | null): { title: string; says?: string } {
  if (view === 'network') return { title: 'Switch network' };
  if (view === 'passkey') return { title: 'Passkey wallet', says: 'Your Face ID, fingerprint or device PIN is the key. Pokter never sees it or keeps it.' };
  if (view === 'new') return { title: 'Get a wallet', says: 'A wallet is an app that holds your money and asks you before every payment. Any of these works on Pokter.' };
  return { title: 'Sign in to Pokter', says: reason ? `You need a wallet ${reason}.` : 'Choose a wallet to hire, review or publish.' };
}

/** `quiet`: one thing is on screen and says its own name, so this is left for screen readers. */
function Heading({ id, title, says, quiet }: { id: string; title: string; says?: string; quiet: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1.5 pb-5 pt-4 md:pt-6', quiet && 'sr-only')}>
      <h2 id={id} className="t-h2">
        {title}
      </h2>
      {says && <p className="text-sm leading-relaxed text-ink-2">{says}</p>}
    </div>
  );
}

function Corner({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="grid size-9 shrink-0 place-items-center rounded-[9px] text-ink-3 transition-colors hover:bg-sunken hover:text-ink">
      {icon}
    </button>
  );
}

/** The wallet this browser signed in with last time, so it can be pointed out. */
function useLastUsed(open: boolean): string | null {
  const { storage } = useConfig();
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let gone = false;
    void Promise.resolve(storage?.getItem('recentConnectorId')).then((kept) => {
      if (!gone) setId(kept ?? null);
    });
    return () => {
      gone = true;
    };
  }, [open, storage]);
  return id;
}
