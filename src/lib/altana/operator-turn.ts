const turns = new Map<number, Promise<unknown>>();

/**
 * Run one send from the operator wallet after the one before it has ended.
 *
 * Several parts of Pokter send from this wallet. Two at once would take the
 * same nonce, and a node keeps only one waiting transaction from a wallet
 * that carries delegated code, as this one does on testnet.
 */
export function inOperatorTurn<T>(chainId: number, send: () => Promise<T>): Promise<T> {
  const mine = (turns.get(chainId) ?? Promise.resolve()).then(send);
  turns.set(chainId, mine.catch(() => {}));
  return mine;
}
