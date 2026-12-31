import { Icon } from '@/ui/icons';
import { Choice, SmallPrint } from './parts';

/** For somebody with no wallet yet: where to get one, or the one that needs nothing installed. */
export function NewToWallets({ onPasskey }: { onPasskey: (() => void) | null }) {
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <Choice icon={<Icon.Wallet size={20} />} name="MetaMask" detail="For your browser or your phone." href="https://metamask.com/download" />
        <Choice icon={<Icon.Wallet size={20} />} name="Trust Wallet" detail="For your browser or your phone." href="https://trustwallet.com/download" />
        {onPasskey && <Choice icon={<Icon.Key size={20} />} name="Passkey wallet" detail="Nothing to install. Test tokens only, to try a hire first." onClick={onPasskey} />}
      </div>
      <SmallPrint>Added one to this browser? Reload this page and it shows up here. Nobody from Pokter will ever ask for its secret words.</SmallPrint>
    </>
  );
}
