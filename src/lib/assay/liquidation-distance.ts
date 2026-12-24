/**
 * How far prices can fall before a Venus loan can be liquidated, counting
 * an asset that is both collateral and debt on both sides.
 *
 * With W the collateral at its liquidation thresholds and D the debt, a
 * loan is liquidated when W < D. The usual distance, 1 - D / W, holds the
 * debt at its price. That is right for a stablecoin owed against BNB, and
 * wrong for BNB owed against BNB: a fall there lowers both sides.
 *
 * So what can fall is each asset's net: its weighted collateral less what
 * is owed in the same asset. Where more is owed than supplied, the asset
 * keeps its price on both sides, because its fall would help. That keeps a
 * few dollars of USDT collateral from cancelling a large USDT debt.
 *
 *   one asset's fall:                     (W - D) / net_i
 *   every asset held on balance together: (W - D) / sum of max(0, net_i)
 *
 * With nothing shared the second is 1 - D / W again.
 */

export interface LoanSides {
  /** USD value and liquidation threshold per market. */
  collateral: Record<string, { amount: number; liqThreshold: number }>;
  /** USD value per market. */
  debt: Record<string, number>;
}

/** Venus prices wrapped BNB from the same feed as BNB. A staked version has its own price and can lose its peg, so it is not listed. */
const SAME_ASSET: Record<string, string> = { WBNB: 'BNB' };
export const assetOf = (symbol: string): string => SAME_ASSET[symbol.toUpperCase()] ?? symbol;

/** Assets that follow another's price closely without being it. */
const FOLLOWS: Record<string, string> = { SLISBNB: 'BNB', ASBNB: 'BNB', WBETH: 'ETH', BETH: 'ETH', SOLVBTC: 'BTC', XSOLVBTC: 'BTC' };
export const priceFamilyOf = (symbol: string): string => FOLLOWS[symbol.toUpperCase()] ?? assetOf(symbol);

export interface AssetSides {
  /** Collateral at its liquidation threshold, USD. */
  weighted: number;
  owed: number;
}

/** Both sides of the loan by asset, so BNB and WBNB are one line. */
export function sidesByAsset({ collateral, debt }: LoanSides): Map<string, AssetSides> {
  const sides = new Map<string, AssetSides>();
  const line = (symbol: string) => {
    const asset = assetOf(symbol);
    const known = sides.get(asset) ?? { weighted: 0, owed: 0 };
    sides.set(asset, known);
    return known;
  };
  for (const [symbol, leg] of Object.entries(collateral)) line(symbol).weighted += leg.amount * leg.liqThreshold;
  for (const [symbol, usd] of Object.entries(debt)) line(symbol).owed += usd;
  return sides;
}

/** What cancels out: the part of each debt covered by weighted collateral in the same asset. */
export const matchedUsd = ({ weighted, owed }: AssetSides): number => Math.min(weighted, owed);

/** Said wherever `collateralFall` finds no fall that liquidates, so a page, an email and a report agree. */
export const NO_FALL_LIQUIDATES = 'Falling prices alone would not liquidate it: it owes the same assets it supplies, so both sides fall together. Interest on the debt still counts against it.';

/** A fall this close to the whole price prints as 100%, which is no fall that happens. */
const WHOLE = 0.9995;
const fallTo = (cushion: number, exposed: number): number | null => (exposed <= 0 || cushion >= exposed * WHOLE ? null : Math.max(0, cushion / exposed));

/**
 * The fall in collateral prices together that reaches liquidation, as a
 * fraction. Zero when it can be liquidated already; null when no fall gets
 * there. Takes Venus's own health factor, which is exact where the USD rows
 * are rounded to the cent.
 */
export function collateralFall(healthFactor: number, loan: LoanSides): number | null {
  if (healthFactor <= 1) return 0;
  const sides = [...sidesByAsset(loan).values()];
  const owed = sides.reduce((sum, side) => sum + side.owed, 0);
  const matched = sides.reduce((sum, side) => sum + matchedUsd(side), 0);
  if (owed <= 0 || matched <= 0) return 1 - 1 / healthFactor;
  return fallTo(healthFactor * owed - owed, healthFactor * owed - matched);
}

/** The same for one collateral market falling with every other price held. */
export function marketFall(symbol: string, healthFactor: number, loan: LoanSides): number | null {
  if (healthFactor <= 1) return 0;
  const sides = sidesByAsset(loan);
  const all = [...sides.values()];
  const cushion = all.reduce((sum, side) => sum + side.weighted - side.owed, 0);
  const own = sides.get(assetOf(symbol));
  return own ? fallTo(cushion, own.weighted - own.owed) : null;
}
