/**
 * The heap of snow that gathers on the pointer: a row of columns, and grains
 * that slide until they rest.
 *
 * A grain landing beside a column two lower than its own rolls down to it,
 * which is all it takes for a heap to find its own slope. One that rolls off
 * either end is lost, so a full heap spills by itself.
 */
export const PILE_COLUMNS = 11;

export type Pile = number[];

export const emptyPile = (): Pile => new Array<number>(PILE_COLUMNS).fill(0);

export const pileSize = (pile: Pile): number => pile.reduce((sum, n) => sum + n, 0);

/** Drops one grain on column `at`. True if it stayed on the heap, false if it rolled off an end. */
export function drop(pile: Pile, at: number, coin: () => number = Math.random): boolean {
  let here = Math.max(0, Math.min(pile.length - 1, Math.round(at)));
  for (;;) {
    const top = pile[here]!;
    /* Off either end there is only air, one lower than the ground. */
    const left = here === 0 ? -1 : pile[here - 1]!;
    const right = here === pile.length - 1 ? -1 : pile[here + 1]!;
    const lower = Math.min(left, right);
    if (top - lower < 2) {
      pile[here] = top + 1;
      return true;
    }
    const goLeft = left === right ? coin() < 0.5 : left < right;
    here += goLeft ? -1 : 1;
    if (here < 0 || here >= pile.length) return false;
  }
}

/** Takes up to `count` grains off the top, tallest columns first, and says which columns they left. */
export function shed(pile: Pile, count: number): number[] {
  const from: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const tallest = pile.indexOf(Math.max(...pile));
    if (pile[tallest] === 0) break;
    pile[tallest]! -= 1;
    from.push(tallest);
  }
  return from;
}
