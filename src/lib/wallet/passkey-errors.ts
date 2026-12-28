/*
 * What a person reads when making or restoring a passkey wallet fails. The
 * SDK's own text for these is written for a developer.
 */

const said = (caught: unknown) => (caught as { message?: string } | null)?.message ?? '';
const dismissed = (caught: unknown) => /NotAllowed|abort/i.test(said(caught));

/** Altana refused, or its service for one of the networks could not be reached. */
const fromAltana = (caught: unknown) =>
  (caught as { name?: string } | null)?.name === 'AltanaError' || /HTTP request failed|Failed to fetch|request (?:timed out|took too long)|relay/i.test(said(caught));

/**
 * The device's passkey is made before Altana sets the wallet up, so a failure
 * after that leaves a passkey on the device that opens nothing.
 */
export function createPasskeyError(caught: unknown): string {
  if (dismissed(caught)) return 'Passkey prompt was dismissed. Nothing was created.';
  if (fromAltana(caught)) {
    return 'The wallet was not created: Altana, the service that sets passkey wallets up, did not finish. Try again in a moment. If your device saved a Pokter passkey just now, you can delete it: it opens no wallet.';
  }
  return said(caught) || 'Passkey creation failed.';
}

/** Recovery found the passkey, but the chain has no record of its wallet yet. */
export const hasNoKeyOnChain = (caught: unknown) => /no keys registered/i.test(said(caught));

export function recoverPasskeyError(caught: unknown): string {
  if (dismissed(caught)) return 'No passkey was selected for Pokter.';
  if (hasNoKeyOnChain(caught)) {
    return 'That passkey’s wallet has never made a transaction, so it cannot be restored. If your device lists another Pokter passkey, choose that one.';
  }
  return said(caught) || 'Recovery failed.';
}

/** Making, opening or using the passkey wallet whose key the device makes (`device/ceremony.ts`). */
export function devicePasskeyError(caught: unknown): string {
  if (dismissed(caught) || (caught as { name?: string } | null)?.name === 'NotAllowedError') return 'The passkey prompt was closed, or no passkey was chosen. Nothing was signed.';
  return said(caught) || 'The passkey did not answer. Try again.';
}
