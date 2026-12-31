'use client';

import { enabledEscrowChains } from '@/lib/network/escrow';
import { IS_TESTNET, MAINNET_ESCROW, chainLabel } from '@/lib/network/presentation';
import { DEVICE_WALLET_CHAINS, DEVICE_WALLET_ID, DEVICE_WALLET_ON } from '@/lib/wallet/device/chains';
import { useDeviceSupport } from '@/lib/wallet/device/use-support';
import { connectErrorMessage } from '@/lib/wallet/errors';
import { WALLET_NETWORK } from '@/lib/wallet/passkey';
import { useGasSponsorship } from '@/lib/wallet/sponsor-client';
import { Notice } from '@/ui/Feedback';
import { Icon } from '@/ui/icons';
import type { WalletState } from '../useWalletState';
import { Choice, SmallPrint, WalletPicture } from './parts';

/*
 * A passkey wallet acts on one network. Where hires are also funded on
 * another, that is said before anyone makes a passkey wallet for a hire it
 * cannot pay for.
 */
const OTHER_CHAIN = enabledEscrowChains().find((chainId) => chainId !== WALLET_NETWORK.chainId);
const PASSKEY_NETWORK_ONLY = OTHER_CHAIN !== undefined;
const LAST_USED = { says: 'Last used', signal: true };

/** The ways in, the ones already in this browser first. */
export function WalletChoices({ w, open, lastUsed, passkeyUnavailable, onPhone, onPasskey, onNew }: { w: WalletState; open: boolean; lastUsed: string | null; passkeyUnavailable: string | null; onPhone: () => void; onPasskey: () => void; onNew: () => void }) {
  const sponsored = useGasSponsorship();
  const canHold = useDeviceSupport(open);
  const passkeyOnly = DEVICE_WALLET_ON ? `${DEVICE_WALLET_CHAINS.map(chainLabel).join(' and ')} only` : PASSKEY_NETWORK_ONLY ? `${chainLabel(WALLET_NETWORK.chainId)} only` : null;
  const noPasskey = passkeyUnavailable ?? ((w.ready && !w.passkey.supported) || (DEVICE_WALLET_ON && !canHold) ? 'This browser cannot create passkeys.' : null);

  return (
    <>
      <div className="flex flex-col gap-2.5">
        {w.browserWallets.map((wallet) => (
          <Choice
            key={wallet.id}
            icon={<WalletPicture src={wallet.icon} />}
            name={wallet.name}
            detail={wallet.icon ? undefined : 'The wallet in this browser.'}
            tag={wallet.id === lastUsed ? LAST_USED : { says: 'Installed' }}
            onClick={() => w.connectWallet(wallet.id)}
          />
        ))}
        {w.walletConnectAvailable && (
          <Choice
            icon={<Icon.Phone size={20} />}
            name="Phone wallet"
            detail="Trust Wallet, MetaMask or any WalletConnect app."
            tag={lastUsed === 'walletConnect' ? LAST_USED : undefined}
            onClick={onPhone}
          />
        )}
        <Choice
          icon={<Icon.Key size={20} />}
          name="Passkey wallet"
          detail={noPasskey ?? (DEVICE_WALLET_ON ? 'Face ID, fingerprint or device PIN. Nothing to install.' : `Face ID, fingerprint or device PIN. It funds ${IS_TESTNET ? 'test ' : ''}hires in $U${sponsored ? ', and Pokter tops up its network fee when it runs short' : ''}.`)}
          tag={passkeyOnly ? { says: passkeyOnly } : lastUsed === DEVICE_WALLET_ID ? LAST_USED : undefined}
          onClick={onPasskey}
          disabled={noPasskey !== null}
        />
      </div>
      {w.connectError && (
        <Notice tone="bad" title="The wallet did not connect" className="mt-3">
          {connectErrorMessage(w.connectError)}
        </Notice>
      )}
      <button type="button" onClick={onNew} className="link mt-4 self-start text-[13.5px] font-medium text-ink-2">
        I don’t have a wallet
      </button>
      <SmallPrint>
        {IS_TESTNET && MAINNET_ESCROW && OTHER_CHAIN !== undefined && `Hires on ${chainLabel(OTHER_CHAIN)} use real funds and need a browser or phone wallet. `}
        {IS_TESTNET && !MAINNET_ESCROW && 'Pokter runs on BNB Testnet, where tokens have no value. '}
        Signing in shares your address and moves nothing.
      </SmallPrint>
    </>
  );
}
