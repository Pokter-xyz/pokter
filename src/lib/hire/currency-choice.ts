import { formatQuotedRaw } from '@/lib/erc8183/pricing';
import { formatAmount, paymentTokenAt, tokenName } from '@/lib/network/tokens';

/**
 * The buyer asked for one currency and the agent signed in another.
 *
 * Null when nothing was asked (the agent's default) or the agent signed in
 * what was asked. Never a conversion: the quoted amount is shown in its own
 * money, exactly as signed, and that is what would be funded.
 */
export function currencyMismatch(
  chainId: number,
  requested: string | null,
  quote: { currency: string; amountRaw: string } | null,
): { requested: string; quoted: string } | null {
  if (!requested || !quote) return null;
  if (requested.toLowerCase() === quote.currency.toLowerCase()) return null;
  const asked = paymentTokenAt(chainId, requested);
  const signed = paymentTokenAt(chainId, quote.currency);
  const f = signed ? formatAmount(chainId, signed.address, quote.amountRaw) : null;
  return {
    requested: asked ? tokenName(asked) : requested,
    quoted: f && signed ? `${f.amount} ${tokenName(signed)}` : formatQuotedRaw(quote.currency, quote.amountRaw),
  };
}
