/*
 * The signing page: a small page at an address of its own that makes the
 * passkey, shows each payment and signs it (`/signer`).
 *
 * `NEXT_PUBLIC_SIGNER_ORIGIN` turns it on, as "https://sign.pokter.xyz".
 * Unset, the wallet signs on this page as before.
 */

/** An https origin, or a local one for development. Anything else is no signing page. */
export function parseSignerOrigin(raw: string | undefined): string | null {
  try {
    const url = new URL((raw ?? '').trim());
    const local = url.hostname === 'localhost' || url.hostname.endsWith('.localhost');
    return url.protocol === 'https:' || (local && url.protocol === 'http:') ? url.origin : null;
  } catch {
    return null;
  }
}

export const SIGNER_ORIGIN = parseSignerOrigin(process.env.NEXT_PUBLIC_SIGNER_ORIGIN);

/** Its address as a person reads it: "sign.pokter.xyz". */
export const SIGNER_NAME = SIGNER_ORIGIN ? new URL(SIGNER_ORIGIN).host : '';
