/** The browser lock a tab holds for a whole funding attempt, from before the first wallet prompt until it ends (`funding-journal.ts`). */
const PREFIX = 'pokter:funding-lock:';

export const fundingLockName = (wallet: string, chainId: number) => `${PREFIX}${chainId}:${wallet.toLowerCase()}`;

/** Whether any tab of this browser is paying for a hire. A browser that cannot say counts as paying. */
export async function fundingUnderway(locks: Pick<LockManager, 'query'> | undefined = globalThis.navigator?.locks): Promise<boolean> {
  try {
    const { held } = await locks!.query();
    return held!.some((lock) => lock.name?.startsWith(PREFIX));
  } catch {
    return true;
  }
}
