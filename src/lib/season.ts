/**
 * The winter dressing: snow on the landing page and a cap on Scout.
 *
 * One pair of dates decides all of it, so it takes itself down without a
 * release. The end is the start of the day after New Year's Day, UTC.
 */
export const WINTER = { from: Date.UTC(2026, 11, 1), until: Date.UTC(2027, 0, 2) } as const;

export function isWinter(at: number): boolean {
  return at >= WINTER.from && at < WINTER.until;
}
