'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';

import { ESCROW_NETWORKS_LABEL, MAINNET_ESCROW, NETWORK_LABEL } from '@/lib/network/presentation';
import { DEVICE_WALLET_ON } from '@/lib/wallet/device/chains';
import { notificationSettings, saveNotificationSettings, subscribeToNotifications } from '@/lib/wallet/notifications';
import { NotificationEmail } from './NotificationEmail';
import { revokeExternalWalletAllowance } from '@/lib/wallet/external';
import { walletActionError } from '@/lib/wallet/errors';
import { useConnect } from '@/shell/wallet/ConnectProvider';
import { PasskeyMoneyNote } from '@/shell/wallet/PasskeyMoneyNote';
import { useWalletState } from '@/shell/wallet/useWalletState';
import { usePwaInstall } from '@/shell/PwaProvider';
import { ThemeSegmented } from '@/shell/ThemeControl';
import { PageHeader } from '@/features/workspace/parts';
import { UsageSettings } from '@/features/profile/UsageSettings';
import { Button, LinkButton } from '@/ui/Button';
import { Address } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="grid grid-cols-1 scroll-mt-24 gap-6 border-t border-rule py-8 md:grid-cols-[240px_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-t`} className="t-h3">
          {title}
        </h2>
        {description && <p className="text-[13px] leading-relaxed text-ink-3">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Notifications({ address }: { address: string }) {
  const settings = useSyncExternalStore(
    subscribeToNotifications,
    () => JSON.stringify(notificationSettings(address)),
    () => '{}',
  );
  const s = JSON.parse(settings) as ReturnType<typeof notificationSettings>;
  const [message, setMessage] = useState<string | null>(null);

  const toggleBrowser = async (on: boolean) => {
    if (on && 'Notification' in window && Notification.permission !== 'granted') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setMessage('Your browser blocked notifications for this site. Allow them in the site settings to turn this on.');
        return;
      }
    }
    saveNotificationSettings({ ...s, walletAddress: address, browser: on });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <label className="flex items-center justify-between gap-4 text-sm">
          <span>
            <span className="font-medium">In Pokter</span>
            <span className="block text-[12.5px] text-ink-3">Job updates in your inbox on this device</span>
          </span>
          <input type="checkbox" className="size-5 accent-[var(--ink)]" checked={Boolean(s.inApp)} onChange={(e) => saveNotificationSettings({ ...s, walletAddress: address, inApp: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-4 text-sm">
          <span>
            <span className="font-medium">Browser notifications</span>
            <span className="block text-[12.5px] text-ink-3">A system notification when a job changes, while Pokter is open</span>
          </span>
          <input type="checkbox" className="size-5 accent-[var(--ink)]" checked={Boolean(s.browser)} onChange={(e) => void toggleBrowser(e.target.checked)} />
        </label>
      </div>
      <NotificationEmail address={address} />
      {message && <Notice tone="watch">{message}</Notice>}
    </div>
  );
}

export function AccountPage() {
  const w = useWalletState();
  const { openConnect } = useConnect();
  const pwa = usePwaInstall();
  const [revoking, setRevoking] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState<string | null>(null);
  const builder = useQuery({
    queryKey: ['builder-session'],
    queryFn: async () => (await (await fetch('/api/builders/session', { cache: 'no-store' })).json()) as { authenticated: boolean; owner?: string },
  });

  return (
    <>
      <PageHeader title="Account" description="One account for hiring and building. Your identity is your wallet; Pokter keeps no password and no email unless you give one for job updates." />

      <nav aria-label="Account sections" className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 text-[13px] md:mx-0 md:px-0">
        {[
          ['wallets', 'Wallets'],
          ['security', 'Security'],
          ['notifications', 'Notifications'],
          ['usage', 'How you use Pokter'],
          ['preferences', 'Preferences'],
          ['building', 'Building'],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="shrink-0 rounded-full border border-rule px-3 py-1.5 text-ink-2 hover:border-ink hover:text-ink">
            {label}
          </a>
        ))}
      </nav>

      <Section id="wallets" title="Wallets" description={`Which wallet signs. A connected browser wallet takes precedence over a passkey wallet on this device.${MAINNET_ESCROW ? ` Hires are funded on ${ESCROW_NETWORKS_LABEL}; a passkey wallet acts on ${NETWORK_LABEL} only, so a hire on another network needs a browser wallet.` : ` Everything is signed on ${NETWORK_LABEL}.`}`}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rule bg-raised p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-[9px] bg-sunken"><Icon.Wallet size={17} /></span>
              <div>
                <p className="text-sm font-medium">
                  {(!w.device && w.connectorName) || 'Browser wallet'}{' '}
                  <span className="ml-1 rounded-full bg-signal-wash px-2 py-0.5 text-[11px] font-medium text-ink">Recommended</span>{' '}
                  {w.mode === 'external' && !w.device && <span className="ml-1 text-[12px] text-ok">· signing</span>}
                  {w.wrongChain && <span className="ml-1 text-[12px] text-watch">· on {w.externalChainName}</span>}
                </p>
                {w.externalAddress && !w.device ? <Address address={w.externalAddress} /> : <p className="text-[12.5px] text-ink-3">Not connected</p>}
              </div>
            </div>
            {w.externalConnected && !w.device ? (
              <div className="flex gap-2">
                {w.wrongChain && (
                  <Button size="s" onClick={w.switchToDefaultChain} busy={w.switching}>
                    Switch network
                  </Button>
                )}
                <Button intent="ghost" size="s" onClick={w.disconnectExternal}>
                  Disconnect
                </Button>
              </div>
            ) : (
              <Button intent="secondary" size="s" onClick={() => openConnect()}>
                Connect
              </Button>
            )}
          </div>
          {DEVICE_WALLET_ON && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rule bg-raised p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-[9px] bg-sunken"><Icon.Key size={17} /></span>
                <div>
                  <p className="text-sm font-medium">Passkey wallet {w.device && <span className="ml-1 text-[12px] text-ok">· signing</span>}</p>
                  {w.device ? <Address address={w.device.address} /> : <p className="text-[12.5px] text-ink-3">Not open in this browser</p>}
                </div>
              </div>
              {w.device ? (
                <Button intent="ghost" size="s" onClick={w.disconnectExternal}>
                  Sign out
                </Button>
              ) : (
                <Button intent="secondary" size="s" onClick={() => openConnect()}>
                  Create or open
                </Button>
              )}
            </div>
          )}
          {(!DEVICE_WALLET_ON || w.passkey.wallet) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rule bg-raised p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-[9px] bg-sunken"><Icon.Key size={17} /></span>
                <div>
                  <p className="text-sm font-medium">{DEVICE_WALLET_ON ? 'Older passkey wallet' : 'Passkey wallet'} {w.mode === 'passkey' && <span className="ml-1 text-[12px] text-ok">· signing</span>}</p>
                  {w.passkey.wallet ? <Address address={w.passkey.wallet.address} /> : <p className="text-[12.5px] text-ink-3">None on this device</p>}
                  <PasskeyMoneyNote wallet={w.passkey.wallet} className="mt-0.5" />
                </div>
              </div>
              {w.passkey.wallet ? (
                <Button intent="ghost" size="s" onClick={w.passkey.forget}>
                  Forget on this device
                </Button>
              ) : (
                <Button intent="secondary" size="s" onClick={() => openConnect()}>
                  Create or restore
                </Button>
              )}
            </div>
          )}
          {DEVICE_WALLET_ON && <p className="text-[12.5px] text-ink-3">Signing out only removes the wallet from this browser. The same passkey opens it again, here or on any device the passkey is on.</p>}
          {(!DEVICE_WALLET_ON || w.passkey.wallet) && <p className="text-[12.5px] text-ink-3">Forgetting a{DEVICE_WALLET_ON ? 'n older' : ''} passkey wallet only removes it from this browser. You can restore it with the same passkey once it has made a transaction; before that, it cannot be restored.</p>}
        </div>
      </Section>

      <Section id="security" title="Security and permissions" description="What Pokter, and any agent you hired, can do with your wallet.">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[12px] border border-rule bg-raised p-4">
              <p className="t-label">Standing permissions</p>
              <p className="mt-1 text-2xl font-semibold">None</p>
              <p className="mt-1 text-[12.5px] text-ink-3">Pokter never creates session keys or delegated authority. Each hire is a single escrow payment.</p>
            </div>
            <div className="rounded-[12px] border border-rule bg-raised p-4">
              <p className="t-label">Token approvals</p>
              <p className="mt-1 text-[13.5px] text-ink-2">A browser-wallet hire approves exactly the job budget to the escrow, which the hire spends. If a hire stopped half way, an unused approval may remain.</p>
              {w.mode === 'external' && w.address && (
                <Button
                  size="s"
                  intent="secondary"
                  className="mt-3"
                  busy={revoking}
                  onClick={async () => {
                    setRevoking(true);
                    setRevokeMessage(null);
                    try {
                      await revokeExternalWalletAllowance(w.address as `0x${string}`);
                      setRevokeMessage('Approval set to zero.');
                    } catch (err) {
                      setRevokeMessage(walletActionError(err, 'Revoking the approval'));
                    } finally {
                      setRevoking(false);
                    }
                  }}
                >
                  Set escrow approval to zero
                </Button>
              )}
              {revokeMessage && <p className="mt-2 text-[12.5px] text-ink-2">{revokeMessage}</p>}
            </div>
          </div>
          <Notice tone="neutral" title="Pokter will never ask for">
            Your seed phrase, private key or a signature that grants spending beyond one job. Anything asking for those on a page that looks like Pokter is not Pokter.
          </Notice>
        </div>
      </Section>

      <Section id="notifications" title="Notifications" description="How you hear about jobs you funded.">
        {w.address ? <Notifications address={w.address} /> : <p className="text-sm text-ink-3">Connect a wallet to choose how you are notified.</p>}
      </Section>

      <Section id="usage" title="How you use Pokter" description="Hire agents, build agents, or both. One account either way.">
        <UsageSettings />
      </Section>

      <Section id="preferences" title="Preferences">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Appearance</span>
            <ThemeSegmented />
            <p className="text-[12.5px] text-ink-3">System follows your device. Motion follows your device&rsquo;s reduce-motion setting.</p>
          </div>
          {pwa.installMethod && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Install Pokter</span>
              {pwa.installMethod === 'native' ? (
                <Button intent="secondary" size="s" onClick={() => void pwa.install()} className="self-start" icon={<Icon.Download size={15} />}>
                  Install as an app
                </Button>
              ) : (
                <p className="text-[13px] text-ink-2">On iPhone: tap Share, then Add to Home Screen.</p>
              )}
            </div>
          )}
        </div>
      </Section>

      <Section id="building" title="Building" description="Publishing agents uses the same account.">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rule bg-raised p-4">
          <div className="text-sm">
            {builder.data?.authenticated ? (
              <>
                <p className="font-medium">Signed in to Builder Studio</p>
                <p className="text-[12.5px] text-ink-3">Verified as the owner of agents held by {builder.data.owner?.slice(0, 6)}…{builder.data.owner?.slice(-4)}</p>
              </>
            ) : (
              <>
                <p className="font-medium">Not signed in to Builder Studio</p>
                <p className="text-[12.5px] text-ink-3">You verify ownership of an agent once, by signing a message with its owner wallet.</p>
              </>
            )}
          </div>
          <LinkButton href="/build" size="s" intent="secondary">
            Open Studio
          </LinkButton>
        </div>
        <p className="mt-3 text-[12.5px] text-ink-3">
          Saved agents and job memory live in this browser. <Link href="/workspace/saved" className="link">Saved agents</Link>
        </p>
      </Section>
    </>
  );
}
