/**
 * Run tasks with a ceiling on how many are in flight at once.
 *
 * Discovery fans out to roughly sixteen registry queries per page load, which
 * trips 8004scan's 30 req/min anonymous limit and stalls the render. Capping
 * in-flight requests keeps us inside the budget; a Pro key raises the limit but
 * should not be a prerequisite for the page working.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * `Array.map` for work that is all CPU, without holding the event loop for
 * the whole of it.
 *
 * The server has one thread. A loop that takes a second answers nothing for
 * that second: not a page, not a health check, not a webhook with a deadline.
 * This runs the same loop in slices of about `sliceMs` and lets whatever is
 * waiting run between them, so the work costs the same and delays nobody by
 * more than a slice.
 */
export async function mapYielding<T, R>(
  items: readonly T[],
  task: (item: T, index: number) => R,
  { sliceMs = 12, now = () => performance.now() }: { sliceMs?: number; now?: () => number } = {},
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let sliceStarted = now();
  for (let index = 0; index < items.length; index += 1) {
    results[index] = task(items[index], index);
    if (index < items.length - 1 && now() - sliceStarted >= sliceMs) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      sliceStarted = now();
    }
  }
  return results;
}
