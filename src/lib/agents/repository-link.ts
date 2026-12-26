import type { ScanAgentDetail } from '@/lib/scan/types';

/** What builders name the link to their code. Pokter's listing form writes the first. */
const NAMES = new Set(['repository', 'repo']);

/**
 * The code repository a builder listed, or null.
 *
 * Read from the registration file itself: the indexer's own `services` field
 * keeps the endpoints it knows how to check and leaves this one out. The
 * file is the builder's JSON, so nothing about its shape is assumed.
 */
export function listedRepositoryUrl(agent: Pick<ScanAgentDetail, 'raw_metadata'>): string | null {
  const file = agent.raw_metadata?.offchain_content;
  const services: unknown = typeof file === 'object' && file !== null && 'services' in file ? file.services : null;
  if (!Array.isArray(services)) return null;
  for (const service of services as unknown[]) {
    if (typeof service !== 'object' || service === null || !('name' in service) || !('endpoint' in service)) continue;
    const { name, endpoint } = service;
    if (typeof name !== 'string' || typeof endpoint !== 'string' || !NAMES.has(name.trim().toLowerCase())) continue;
    const url = endpoint.trim();
    if (url.length <= 400 && /^https:\/\/\S+$/i.test(url)) return url;
  }
  return null;
}
