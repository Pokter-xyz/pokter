import type { Address } from 'viem';

/**
 * A token check in one step: a holder names a BNB Chain token, and
 * Touchstone, Pokter's token-check agent, is hired for it directly. No
 * request to post on PokterBoard and no proposal to wait for: the price
 * is Touchstone's own, signed fresh when the hire is prepared.
 *
 * Nothing here reads the chain, so the wording and the key are tested
 * without one.
 */

/* A symbol is the token deployer's text. Only a plain one is repeated in a brief or a reply. */
const PLAIN_SYMBOL = /^[A-Za-z0-9$._-]{1,16}$/;

/** The token's symbol when it is plain text, else null. */
export function plainSymbol(symbol: string): string | null {
  return PLAIN_SYMBOL.test(symbol) ? symbol : null;
}

/** How a token is named to the holder: "SHIB (0x2859…)", or the address alone when its symbol is not plain text. */
export function tokenLabel(address: Address, symbol: string): string {
  const plain = plainSymbol(symbol);
  return plain ? `${plain} (${address})` : address;
}

/**
 * The brief Touchstone is hired with: one token, named once by its
 * address, which is the one Touchstone checks.
 */
export function tokenCheckBrief(address: Address, symbol: string): string {
  const name = plainSymbol(symbol) ?? 'this token';
  return `Is ${name} on BNB Chain safe to buy? Check the token at ${address}: whether it can be sold after a buy, the real buy and sell tax, what its owner can still change, and how deep its liquidity is.`;
}

/**
 * Where a wallet's check of one token is kept, one a day: asked again the
 * same day, the wallet gets the same hire and the same job rather than a
 * second payment; the next day, a fresh check at a fresh price.
 */
export function tokenCheckKey(address: string, at: number): string {
  return `token-check:${address.toLowerCase()}:${new Date(at).toISOString().slice(0, 10)}`;
}
