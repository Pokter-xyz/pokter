import type { CreateClientOptions } from '@altananetwork/sdk';

/**
 * What every Altana client Pokter makes is told, in the browser and on the
 * server. The SDK has both of these on by default, and both would send
 * something the person was not shown:
 *
 * - `agentIdentity`: after a wallet's first action, registers it as an
 *   ERC-8004 agent in a second transaction. Pokter lists agents people
 *   publish on purpose; a buyer's wallet is not one.
 * - `attribution`: adds a tag to the end of one of the calls.
 */
export const ALTANA_CLIENT_OPTIONS = {
  agentIdentity: false,
  attribution: false,
} as const satisfies Partial<CreateClientOptions>;
