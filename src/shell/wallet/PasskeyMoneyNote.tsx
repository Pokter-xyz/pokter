import { cn } from '@/lib/ui/cn';
import { passkeyRealMoney, type PasskeyRealMoney } from '@/lib/wallet/passkey-networks';

/*
 * A passkey wallet's address is a valid address on BNB Chain too, so anything
 * can send real money to it, including to a wallet that cannot move it there.
 * Said wherever the address is shown to be copied.
 */
export const PASSKEY_MONEY_NOTE: Record<Exclude<PasskeyRealMoney, 'open'>, { title: string; body: string }> = {
  never: {
    title: 'Never send real money to this wallet',
    body: 'This wallet holds test tokens only. Pokter cannot move real money out of it.',
  },
  'not-yet': {
    title: 'Don’t send real money to this wallet yet',
    body: 'This wallet holds test tokens for now. Pokter cannot move real money out of it until passkey wallets open on BNB Chain.',
  },
};

/** The wallet whose key the device makes: money sent to it is never stuck, but Pokter only works with test tokens in it. */
export const DEVICE_MONEY_NOTE = {
  title: 'Test tokens only for now',
  body: 'This wallet works on BNB Testnet while we test it, and pays its own network fee in free tBNB. Don’t keep real money in it yet.',
};

export function passkeyMoneyNote(wallet: { chains: readonly number[] } | null | undefined) {
  if (!wallet) return null;
  const state = passkeyRealMoney(wallet);
  return state === 'open' ? null : PASSKEY_MONEY_NOTE[state];
}

/** The note in one line, for beside an address. Nothing once the wallet can hold real money. */
export function PasskeyMoneyNote({ wallet, className }: { wallet: { chains: readonly number[] } | null | undefined; className?: string }) {
  const note = passkeyMoneyNote(wallet);
  if (!note) return null;
  return <p className={cn('text-[12px] leading-snug text-watch', className)}>{note.title}.</p>;
}
