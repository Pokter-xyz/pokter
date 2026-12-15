/**
 * A small keep for what is expensive to make and the same for everyone.
 *
 * A year's figures are read with synchronous queries over the whole probe
 * record and a card is drawn on the one CPU that also answers every other
 * page, so making either once per view stalls the site. Each is kept for a
 * while and handed to whoever asks next; callers asking for the same thing
 * at the same moment wait on one making of it, not one each.
 */

interface Kept<T> {
  value: Promise<T>;
  until: number;
  refreshing: boolean;
}

/**
 * With `stale`, a value past its window is still handed over at once while
 * a new one is made behind it. Nobody waits on a remake: a link crawler
 * gives up on an image after a few seconds and remembers that it did.
 */
export function keep<T>(maxEntries: number, { stale = false, now = Date.now }: { stale?: boolean; now?: () => number } = {}) {
  const held = new Map<string, Kept<T>>();

  const put = (key: string, value: Promise<T>, ttlMs: number) => {
    held.delete(key);
    held.set(key, { value, until: now() + ttlMs, refreshing: false });
    /* Oldest out first; a Map remembers the order things were put in. */
    while (held.size > maxEntries) held.delete(held.keys().next().value!);
  };

  return function remember(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
    const found = held.get(key);
    if (found && found.until > now()) return found.value;

    if (found && stale) {
      if (!found.refreshing) {
        found.refreshing = true;
        make().then(
          (value) => put(key, Promise.resolve(value), ttlMs),
          /* A failed remake leaves the old value in place, to be tried again on the next ask. */
          () => {
            found.refreshing = false;
          },
        );
      }
      return found.value;
    }

    const value = make();
    put(key, value, ttlMs);
    /* A failure is not kept: the next caller should try again, not be handed the same error for the rest of the window. */
    value.catch(() => {
      if (held.get(key)?.value === value) held.delete(key);
    });
    return value;
  };
}
