/*
 * Where the device wallet is offered.
 *
 * A device wallet is an ordinary BNB Chain address whose key is made from a
 * passkey, on the person's own device, each time it signs. Nothing about the
 * address limits it to one network, so the limit is this list.
 *
 * `NEXT_PUBLIC_DEVICE_WALLET_CHAINS` turns it on, as "97". Unset is off.
 * BNB Chain is refused here whatever the setting says: the key exists in the
 * page while it signs, so real money waits for an outside review and a page
 * of its own to sign on. That page needs its own passkey address (RP ID) as
 * well as its own origin: any page under pokter.xyz may ask for a passkey
 * made for pokter.xyz, and is given the same secret.
 */

const OPENABLE: readonly number[] = [97];

export function parseDeviceWalletChains(raw: string | undefined): number[] {
  const listed = (raw ?? '').split(',').map((part) => Number(part.trim()));
  return OPENABLE.filter((id) => listed.includes(id));
}

export const DEVICE_WALLET_CHAINS = parseDeviceWalletChains(process.env.NEXT_PUBLIC_DEVICE_WALLET_CHAINS);

export const DEVICE_WALLET_ON = DEVICE_WALLET_CHAINS.length > 0;

/** The wagmi connector's id, which the shell uses to tell this wallet from a browser wallet. */
export const DEVICE_WALLET_ID = 'pokterDevice';
