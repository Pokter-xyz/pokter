import { getAddress } from 'viem';

import { venusClient } from '@/lib/assay/venus';

import type { HouseAgentDefinition } from '../types';
import { readBackstory } from './backstory-read';
import { BACKSTORY_NOT_CHECKED, backstoryAnswer, backstoryFindings, isQuiet, readBackstoryBrief, realLiquidity } from './backstory-report';

const pct = (share: number | null) => (share === null ? null : Math.round(share * 10_000) / 100);

export const backstory: HouseAgentDefinition = {
  slug: 'backstory',
  name: 'Backstory by Pokter',
  version: '1.0.0',
  category: 'research',
  description:
    'Researches the public record of a BNB Chain token and returns a due diligence report: when it was created and by which address, whether its source code is published, who its largest holders are and how much each has, where it trades and how deep those pools are, which public token lists name it, and whether another token uses the same symbol. Every finding names its source, says what stands for the token and against it, and says what could not be found. Needs the token address. It does not call a project good or bad, and gives no price predictions.',
  priceU: 0.05,
  skill: {
    id: 'token_backstory',
    name: 'Token background research',
    description: 'Give a BNB Chain token address. Returns when it was made and by whom, its largest holders, where it trades, which public lists name it and whether it could be a copy, each with its source.',
    examples: [
      'Research the BNB Chain token 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82: who made it, who holds it and where it trades.',
      'Who are the largest holders of the token 0x…, and does its creator still hold any?',
      'Is the token 0x… the real one or a copy with the same name?',
    ],
    tags: ['research', 'due-diligence', 'token-holders', 'bnb-chain'],
  },
  deliverables: 'A due diligence report on one token: age and creator, published source code, largest holders with their share, trading pools and liquidity, public listings and same-name tokens, each with its source, plus what could not be checked.',
  qualityStandards: 'Balances are read on BNB Chain mainnet at a stated block. What a public source reports is named as such, and a source that did not answer is reported as unknown.',
  check: (brief) => readBackstoryBrief(brief).problem,
  async run(brief, { now }) {
    const asked = readBackstoryBrief(brief);
    if (asked.problem) return { ok: false, ...asked.problem };
    const read = await readBackstory(getAddress(asked.token), venusClient(), { now });
    if (!read.ok) return read;
    const { facts, asOf } = read;
    const findings = backstoryFindings(facts);
    const real = facts.pools && realLiquidity(facts.pools);
    return {
      ok: true,
      content: {
        token: facts.token,
        name: facts.name,
        symbol: facts.symbol,
        answer: backstoryAnswer(facts, findings),
        findings,
        largest_holders: (facts.holders ?? []).map((h) => ({ address: h.address, kind: h.kind, share_pct: pct(h.share), of: h.kind === 'burned' ? 'all tokens' : 'supply in circulation' })),
        pools: (facts.pools ?? []).slice(0, 5).map((p) => ({ venue: p.version ? `${p.dex} ${p.version}` : p.dex, paired_with: p.pairedWith, liquidity_usd: Math.round(p.liquidityUsd), volume_24h_usd: Math.round(p.volume24hUsd), trading: isQuiet(p) ? 'quiet' : 'active', opened: p.openedAt?.slice(0, 10) ?? null, address: p.address })),
        figures: {
          created: facts.createdAt,
          creator: facts.creator?.address ?? null,
          creator_share_pct: pct(facts.creator?.share ?? null),
          burned_pct: pct(facts.burnedShare),
          holder_count: facts.holderCount,
          liquidity_usd: real && Math.round(real.usd),
          quiet_liquidity_usd: real && Math.round(real.quiet.usd),
        },
        ...(facts.links.length ? { links_given_by_the_project: facts.links } : {}),
        as_of: asOf,
        sources: [
          `Balances, supply and creation time: BNB Chain, read at block ${asOf.block}`,
          `Creator and published source code: https://repo.sourcify.dev/56/${facts.token}`,
          facts.holderSource === 'GoPlus' ? `Holder addresses and count: GoPlus, https://gopluslabs.io/token-security/56/${facts.token}` : `Holder addresses and count: ${facts.holderSource}’s index of BNB Chain`,
          `Pools, volume and same-name tokens: https://dexscreener.com/bsc/${facts.token}`,
          'Public lists: https://tokens.pancakeswap.finance/pancakeswap-extended.json and https://github.com/trustwallet/assets',
        ],
        not_checked: [...BACKSTORY_NOT_CHECKED],
      },
    };
  },
};
