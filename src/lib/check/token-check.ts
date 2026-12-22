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

/* What a token check is asked in, and what a request about a position or a pool is asked in instead. */
const SAFETY_WORDS = /\b(?:safe|safety|honeypot|rug|rugpull|scam|legit|tax|taxes)\b/i;
const NOT_A_TOKEN_CHECK = /\b(?:liquidat\w*|health factor|position|positions|pool|pools|lp|grid|yield|apy|apr|rebalanc\w*|loan|borrow\w*|lend\w*)\b/i;
const ADDRESS = /0x[0-9a-fA-F]{40}/;
/* The same, but not the start of something longer: a transaction hash is not a token. */
const WHOLE_ADDRESS = /(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/;

/**
 * Whether a request being written is a token check Touchstone does in one
 * step, and the token it names, so the poster can be offered `/check`
 * rather than a request and a wait for proposals. Null when it is not one.
 *
 * Narrow on purpose: a hint on a yield or loan request is noise. The
 * category says so outright; otherwise the text must name an address and
 * ask whether it is safe, and not be about a position, a pool or a loan.
 */
export function tokenCheckHint(input: { title: string; brief: string; category: string | null }): { token: string | null } | null {
  const text = `${input.title}\n${input.brief}`;
  const token = text.match(ADDRESS)?.[0] ?? null;
  if (input.category === 'token-safety') return { token };
  if (token && SAFETY_WORDS.test(text) && !NOT_A_TOKEN_CHECK.test(text)) return { token };
  return null;
}

/** The `/check` page for a token, or for none yet. */
export function tokenCheckPath(token: string | null): string {
  return token ? `/check?token=${token}` : '/check';
}

/**
 * The token somebody typed into a search box to have checked, or null when
 * they typed a task. An address alone is a token to check; so is a link to
 * one on an explorer or an exchange, and a question that names an address
 * and asks whether it is safe. An address inside any other sentence, a
 * loan or a wallet to review, is left to the search.
 */
export function tokenToCheck(text: string): string | null {
  const address = text.match(WHOLE_ADDRESS)?.[0];
  if (!address) return null;
  const rest = text.replace(address, '').trim();
  if (!rest || /^(?:check|token|check (?:this )?token)[\s:]*$/i.test(rest)) return address;
  if (/^https?:\/\/\S+$/i.test(text.trim())) return /\/token\/0x|outputCurrency=0x/i.test(text) ? address : null;
  return tokenCheckHint({ title: '', brief: text, category: null }) ? address : null;
}
