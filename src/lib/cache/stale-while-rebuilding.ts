/**
 * A value that is slow to build, served from its last build while the next
 * one runs.
 *
 * Only the first read of a key, or a read of one too old to show, waits for
 * a build. Every other read returns at once: the current value when it is
 * fresh, the last one when it is not, with a rebuild started behind it.
 *
 * Rebuilds run one at a time across every key. They share one CPU with the
 * requests being served, and several at once is the load this exists to
 * remove.
 */

export type RebuildingCacheOptions<A, T> = {
  build: (args: A) => Promise<T>;
  /** How long a build is served without starting another. */
  freshMs: number;
  /** Past this age a value is not shown: the read waits for a new build. */
  maxStaleMs: number;
  /** How long after a failed rebuild before the next is tried. */
  retryMs: number;
  /** Changes when something the value is built from has changed; a read that sees a new number rebuilds. */
  version?: () => number;
  now?: () => number;
};

type Entry<T> = { at: number; version: number; value: Promise<T>; rebuilding: boolean; retryAt: number };

export type RebuildingCache<A, T> = {
  get(key: string, args: A): Promise<T>;
  /** Resolves when no rebuild is queued or running. */
  settled(): Promise<void>;
  clear(): void;
};

export function rebuildingCache<A, T>({ build, freshMs, maxStaleMs, retryMs, version = () => 0, now = Date.now }: RebuildingCacheOptions<A, T>): RebuildingCache<A, T> {
  const entries = new Map<string, Entry<T>>();
  let queue: Promise<void> = Promise.resolve();

  /* A build the caller waits for. One that fails is not kept, so the next read tries again. */
  const buildNow = (key: string, args: A): Promise<T> => {
    const value = build(args);
    const entry: Entry<T> = { at: now(), version: version(), value, rebuilding: false, retryAt: 0 };
    entries.set(key, entry);
    value.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return value;
  };

  const rebuildBehind = (key: string, args: A, stale: Entry<T>): void => {
    stale.rebuilding = true;
    queue = queue.then(async () => {
      /* Read when the build starts, so a change that lands while it runs is seen by the next read. */
      const at = now();
      const builtFrom = version();
      try {
        const value = await build(args);
        if (entries.get(key) === stale) entries.set(key, { at, version: builtFrom, value: Promise.resolve(value), rebuilding: false, retryAt: 0 });
      } catch {
        stale.rebuilding = false;
        stale.retryAt = now() + retryMs;
      }
    });
  };

  return {
    get(key, args) {
      const hit = entries.get(key);
      const at = now();
      if (!hit || at - hit.at > maxStaleMs) return buildNow(key, args);
      if (at - hit.at < freshMs && hit.version === version()) return hit.value;
      if (!hit.rebuilding && at >= hit.retryAt) rebuildBehind(key, args, hit);
      return hit.value;
    },
    settled: () => queue,
    clear: () => entries.clear(),
  };
}
