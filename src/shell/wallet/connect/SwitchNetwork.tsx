import { chainLabel } from '@/lib/network/presentation';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Feedback';
import type { WalletState } from '../useWalletState';

/** A wallet connected, but on a network Pokter does not use. */
export function SwitchNetwork({ w }: { w: WalletState }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2 text-sm leading-relaxed text-ink-2">
        <p>
          {w.connectorName ?? 'Your wallet'} is on {w.externalChainName ?? 'another network'}. Hires on Pokter are funded on {chainLabel(w.defaultChain)}
          {w.escrowChains.includes(97) && w.defaultChain !== 97 ? ', or on BNB Testnet with test tokens' : ''}.
        </p>
        <p>Switching only changes the network your wallet points at. It moves no funds.</p>
      </div>
      {w.switchError && <Notice tone="bad" title="The switch was not completed">{w.switchError}</Notice>}
      <div className="flex flex-col gap-2">
        <Button size="l" onClick={w.switchToDefaultChain} busy={w.switching}>
          Switch to {chainLabel(w.defaultChain)}
        </Button>
        {w.escrowChains
          .filter((chainId) => chainId !== w.defaultChain)
          .map((chainId) => (
            <Button key={chainId} size="l" intent="secondary" onClick={() => w.switchToChain(chainId)} disabled={w.switching}>
              Use {chainLabel(chainId)}
            </Button>
          ))}
        <Button intent="ghost" onClick={w.disconnectExternal}>
          Disconnect
        </Button>
      </div>
    </div>
  );
}
