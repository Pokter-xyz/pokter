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
}

export function keep<T>(maxEntries: number, now: () => number = Date.now) {
  const held = new Map<string, Kept<T>>();

  return function remember(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
    const found = held.get(key);
    if (found && found.until > now()) return found.value;

    const value = make();
    held.delete(key);
    held.set(key, { value, until: now() + ttlMs });
    /* A failure is not kept: the next caller should try again, not be handed the same error for the rest of the window. */
    value.catch(() => {
      if (held.get(key)?.value === value) held.delete(key);
    });
    /* Oldest out first; a Map remembers the order things were put in. */
    while (held.size > maxEntries) held.delete(held.keys().next().value!);
    return value;
  };
}
