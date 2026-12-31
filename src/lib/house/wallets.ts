/**
 * The wallets Pokter's house agents sign, deliver and are paid from.
 *
 * Public on purpose: each owns its agent's registry entry, so anyone can
 * check which agents are Pokter's. Kept apart from the team wallets, which
 * mark Pokter as a buyer or an operator delivering on an agent's behalf; a
 * house agent delivering its own job is the agent's work and is credited
 * as such.
 */
export const HOUSE_AGENT_WALLETS: Readonly<Record<string, `0x${string}`>> = {
  brinkwatch: '0xB72335e083A7eed9731D24C48dbf07c4Ef1f051a',
  cresthold: '0xf22217AaaC007Bf8d076cd3f0819E53e2bAF8bFF',
  centreline: '0x459C19060418e5FA1Afe3Ca093a644d8d72acD33',
  gridloom: '0x8272Ac23f4c14F578b0dd06E6754B0bc84D99c49',
  touchstone: '0x071044a5A92F6C90cf9D08D5059921da734D19e7',
  'vice-watch': '0xAF70435642B34FC94600902Af78eCAC7602a908F',
  backstory: '0xed6977Ac55814c39FF3079245556E11BFaD6b54F',
};

/**
 * House agents' ERC-8004 registrations on BNB Chain mainnet, each owned by
 * its wallet above.
 *
 * The job store records the id when Pokter registers an agent
 * (`recordedRegistration`), but only on the store that ran the
 * registration: a store rebuilt or restored without that cursor has no id,
 * and an agent that cannot name its registration cannot propose. These are
 * Pokter's own registrations and do not change; each was read back from the
 * registry (`ownerOf`) before it was written here.
 */
export const HOUSE_MAINNET_AGENT_IDS: Readonly<Record<string, string>> = {
  brinkwatch: '374107',
  cresthold: '374112',
  centreline: '374113',
  gridloom: '374114',
  touchstone: '374115',
};

/**
 * House agents' registrations on BNB Testnet, each owned by the same
 * wallet, read back from the testnet registry (`ownerOf`) before they were
 * written here.
 *
 * A mainnet hire page offers testnet by handing over to the agent's own
 * testnet registration, found by owner through 8004scan
 * (`ownRegistration`). When 8004scan's agent list failed, Pokter's own
 * agents lost their testnet option, which their own registrations here
 * never needed it for.
 */
export const HOUSE_TESTNET_AGENT_IDS: Readonly<Record<string, string>> = {
  brinkwatch: '2618',
  cresthold: '2619',
  centreline: '2620',
  gridloom: '2621',
  touchstone: '2622',
  backstory: '3525',
};

/** A house agent's own registration on a chain, by the wallet that owns it; null for any other wallet or chain. */
export function houseRegistrationOn(chainId: number, owner: string): { chainId: number; tokenId: string } | null {
  const slug = Object.entries(HOUSE_AGENT_WALLETS).find(([, wallet]) => wallet.toLowerCase() === owner.toLowerCase())?.[0];
  if (!slug) return null;
  const tokenId = chainId === 56 ? HOUSE_MAINNET_AGENT_IDS[slug] : chainId === 97 ? HOUSE_TESTNET_AGENT_IDS[slug] : undefined;
  return tokenId ? { chainId, tokenId } : null;
}

const LOWER = new Set(Object.values(HOUSE_AGENT_WALLETS).map((address) => address.toLowerCase()));

/** Whether an agent is run by Pokter: owned by, or paying out to, a house wallet. */
export function isHouseAgent(agent: { owner_address?: string | null; agent_wallet?: string | null }): boolean {
  return [agent.owner_address, agent.agent_wallet].some((address) => typeof address === 'string' && LOWER.has(address.toLowerCase()));
}
