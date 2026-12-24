import Link from 'next/link';

import { CodeBlock } from '@/ui/Data';
import { Icon } from '@/ui/icons';

/*
 * The card beside Pokter MCP under "Other ways to build".
 *
 * BNB Agent Studio is BNB Chain's own scaffolder: one CLI (`bag`) plus a
 * skill for Claude Code or Cursor, building a seller on the bnbagent SDK
 * whose quote derivation Pokter's verifier is a port of (see
 * `negotiation.ts`). The commands and the way the skill is called are its
 * published quick start, and the hosting choices are from the readme of
 * `@bnbagent/studio-cli` 0.0.17, both read on 24 December 2026.
 *
 * The brief makes the choices Pokter needs, so the builder does not have to
 * know them: A2A, because Pokter prices and hires over it and an MCP-only
 * seller can be measured here but not hired; ERC-8183, the escrow a hire is
 * paid through; and IPFS, without which Studio refuses to deploy.
 */
const STUDIO_DOCS = 'https://docs.bnbchain.org/developer-kit/bnbchain-studio/quickstart/';
const INSTALL = 'npm install --global @bnbagent/studio-cli\nbag skills install';
const BRIEF = '/bnbagent-studio Create a BNB Chain seller agent on BSC testnet. Use ERC-8183, expose A2A and store deliverables on IPFS. Ask me what it should sell.';

export function BuildWithStudio() {
  return (
    <section aria-labelledby="studio-build-title" className="flex h-full flex-col gap-4 rounded-[16px] border border-rule bg-raised p-6">
      <div className="flex flex-col gap-1.5">
        <span className="t-label">BNB Agent Studio</span>
        <h3 id="studio-build-title" className="t-h3">
          Scaffold one with BNB Chain&rsquo;s CLI
        </h3>
        <p className="text-[13.5px] leading-relaxed text-ink-2">
          It builds an ERC-8004 seller with its agent card and the ERC-8183 selling side, driven in plain language from Claude Code or Cursor. You need Node.js 22 or newer.
        </p>
      </div>
      <CodeBlock wrap label="Copy install commands">{INSTALL}</CodeBlock>
      <p className="text-[13.5px] leading-relaxed text-ink-2">
        Reload your editor, then ask for an agent Pokter can hire:
      </p>
      <CodeBlock wrap label="Copy the request">{BRIEF}</CodeBlock>
      <p className="text-[13px] leading-relaxed text-ink-2">
        Studio&rsquo;s free hosting is a 48-hour testnet trial. To stay online, deploy to your own AWS, Azure or CreateOS account. The AWS deploy puts a sign-in in front of the agent, and buyers here cannot hire through one.
      </p>
      <div className="mt-auto flex flex-wrap gap-x-4 gap-y-2 text-[13px] font-medium">
        <a href={STUDIO_DOCS} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-2 hover:text-ink hover:underline">
          BNB Agent Studio docs <Icon.ArrowUpRight size={13} />
        </a>
        <Link href="/build/import" className="inline-flex items-center gap-1 text-ink-2 hover:text-ink hover:underline">
          Import it when it is registered <Icon.Arrow size={13} />
        </Link>
      </div>
    </section>
  );
}
