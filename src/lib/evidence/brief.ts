import { subjectFromBrief } from '@/lib/erc8183/brief-subject';
import { EVIDENCE_AGENT } from '@/lib/evidence/agent';
import { parseAgentRef } from '@/lib/evidence/refs';
import type { ChainId } from '@/lib/scan/types';

export type EvidenceSubject = { ok: true; chainId: ChainId; tokenId: string } | { ok: false; error: string; need: string };

/**
 * The one agent a brief asks for a report on.
 *
 * Pricing and delivery both ask here, so a brief that was priced is one that
 * can be delivered. A brief that is only a reference may be a bare token id,
 * which the card offers, on `chain`. Inside a sentence a bare number could be
 * anything, so there the chain must be written too (`subjectFromBrief`).
 */
export function evidenceSubject(brief: string, chain: ChainId): EvidenceSubject {
  const only = parseAgentRef(brief, chain);
  if (only) return { ok: true, ...only };
  const named = subjectFromBrief(brief);
  if (named.ok) return { ok: true, chainId: named.chainId, tokenId: named.tokenId };
  if (named.code === 'ambiguous') return { ok: false, error: `The brief names more than one agent (${named.candidates.join(', ')})`, need: 'Ask about one agent at a time.' };
  const [pair, caip] = EVIDENCE_AGENT.examples;
  return { ok: false, error: 'The brief names no agent on BNB Chain or BNB Testnet to report on', need: `Name one by its chain and number, such as "${pair}" or "${caip}".` };
}
