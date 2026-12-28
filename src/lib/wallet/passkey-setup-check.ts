/*
 * Whether a passkey wallet was set up on a network it may never have used.
 *
 * The chain cannot say: a wallet's setup is only written there with its first
 * transaction. Altana's service for that network holds the setup from the day
 * the wallet was made, and lists its keys on request. The answer counts only
 * when it names this wallet's own passkey as an admin; an error, silence or
 * another key reads as "not set up", because believing in a setup that is not
 * there would invite money nobody can move.
 */

interface SetupNetwork {
  chainId: number;
  relayUrl?: string;
}

const ANSWER_WITHIN_MS = 10_000;

export async function isSetUpOn(
  network: SetupNetwork,
  wallet: { address: string; publicKey: string },
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!network.relayUrl) return false;
  const chain = `0x${network.chainId.toString(16)}`;
  try {
    const response = await fetcher(network.relayUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'wallet_getKeys',
        params: [{ address: wallet.address, chainIds: [chain] }],
      }),
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    const body = (await response.json()) as { result?: Record<string, unknown> };
    const keys = body.result?.[chain];
    return Array.isArray(keys) && keys.some((key) => isOwnPasskey(key, wallet.publicKey));
  } catch {
    return false;
  }
}

function isOwnPasskey(key: unknown, publicKey: string): boolean {
  const { type, role, publicKey: listed } = (key ?? {}) as { type?: unknown; role?: unknown; publicKey?: unknown };
  return type === 'webauthnp256' && role === 'admin' && typeof listed === 'string' && listed.toLowerCase() === publicKey.toLowerCase();
}
