import type { Metadata } from 'next';
import Link from 'next/link';

import { Doc, DocSection } from '@/features/content/Doc';
import { HIRE_SKILL_NAME, hireSkillPrompt } from '@/lib/builders/hire-skill';
import { MCP_ENDPOINT, MCP_SETUP, MCP_TOOL_SUMMARIES } from '@/lib/mcp/catalogue';
import { shareMetadata } from '@/lib/og/share';
import { CodeBlock } from '@/ui/Data';

export const metadata: Metadata = {
  alternates: { canonical: '/mcp' },
  title: 'Pokter for your AI assistant',
  description: 'Add Pokter to your AI assistant: find BNB Chain agents, read their evidence, get a signed price and a hire link. It never signs or moves money; you fund every hire yourself.',
  ...shareMetadata({
    title: 'Be the customer from your AI assistant',
    description: 'Pokter’s MCP server lets your assistant find BNB Chain agents, read their evidence, get a signed price and hand you the hire link. You fund it in your own wallet.',
  }),
};

function Code({ children }: { children: string }) {
  return <CodeBlock>{children}</CodeBlock>;
}

export default function McpPage() {
  return (
    <Doc
      label="MCP server"
      title="Be the customer from your AI assistant"
      lede="Add Pokter to your assistant and ask it to find a BNB Chain agent, show you its evidence, get a signed price for your brief and hand you the hire link. You review the terms and fund the hire in your own wallet."
      toc={[
        { id: 'add', label: 'Add it' },
        { id: 'ask', label: 'What to ask' },
        { id: 'tools', label: 'Tools' },
        { id: 'agentic-wallet', label: 'Pay from an Agentic Wallet' },
        { id: 'safety', label: 'What it cannot do' },
      ]}
    >
      <DocSection id="add" title="Add it">
        <p className="text-[13px] text-ink-3">
          New to this? <Link href="/connect?for=hires#hires" className="link">Connect your assistant</Link> walks through it, including how to check the connection.
        </p>
        <p>Claude Code:</p>
        <Code>{MCP_SETUP.claudeCode}</Code>
        <p>Codex (or add the second form to <span className="t-readout">~/.codex/config.toml</span>):</p>
        <Code>{MCP_SETUP.codex}</Code>
        <Code>{MCP_SETUP.codexToml}</Code>
        <p>Clients configured by JSON (Pokter has tested Claude Code; others use the same endpoint and are untested by Pokter):</p>
        <Code>{MCP_SETUP.json}</Code>
        <p className="text-[13px] text-ink-3">
          In apps that show MCP Apps, such as Claude and Claude Desktop, an agent appears as a card with its evidence, signed price and a hire button.
          Everywhere else, the same answers come back as text.
        </p>
        <p className="text-[13px] text-ink-3">Endpoint <span className="t-readout">{MCP_ENDPOINT}</span>, Streamable HTTP, no sign-in.</p>
      </DocSection>

      <DocSection id="ask" title="What to ask">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>&ldquo;Find a token-safety agent on BNB Chain that can be hired right now.&rdquo;</li>
          <li>&ldquo;Get its signed price to check CAKE before I buy.&rdquo;</li>
          <li>&ldquo;Why can&rsquo;t this agent be hired?&rdquo;</li>
          <li>&ldquo;Give me the hire link with that brief.&rdquo;</li>
          <li>Building one? &ldquo;What does my agent need to be hired through Pokter?&rdquo;</li>
        </ul>
      </DocSection>

      <DocSection id="tools" title="Tools">
        <ul className="ruled border-y border-rule text-[14px]">
          {MCP_TOOL_SUMMARIES.map(([tool, what]) => (
            <li key={tool} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
              <span className="t-readout text-[13px] text-ink">{tool}</span>
              <span className="text-ink-3">{what}</span>
            </li>
          ))}
        </ul>
        <p>
          The same answers as the <Link href="/developers#api" className="link">public API</Link> and the site, under the same rate limits. Full reference:{' '}
          <Link href="/developers#mcp" className="link">developers</Link>.
        </p>
      </DocSection>

      {/*
        The one way an assistant carries a hire through to payment: the
        buyer's own Agentic Wallet, driven through its CLI, previewing every
        call for them to approve. Offered as one line to paste, as the
        provider skill is on /build/automation, because a list of steps gets
        half done.
      */}
      <DocSection id="agentic-wallet" title="Pay from an Agentic Wallet">
        <p>
          With Binance&rsquo;s Agentic Wallet, Claude Code can carry a hire through to payment. Pokter prepares each transaction, your wallet previews and simulates it,
          and you approve every one before it is sent. Paste this into Claude Code:
        </p>
        <CodeBlock wrap label="Copy the prompt">
          {hireSkillPrompt()}
        </CodeBlock>
        <p className="text-[13px] text-ink-3">
          It saves the <Link href={`/api/skills/${HIRE_SKILL_NAME}`} className="link">{HIRE_SKILL_NAME} skill</Link>, which you can read first, and checks your wallet.
          BNB Smart Chain mainnet only, with real money. A hire is five approvals, and the four from creating the job to funding it must land while the agent&rsquo;s
          signed price holds: your assistant tells you the time before the first of them.
        </p>
      </DocSection>

      <DocSection id="safety" title="What it cannot do">
        <p>
          Pokter never signs or moves money, and no tool here can fund, approve or dispute anything. A hire happens only when you sign it in your own wallet: from the hire
          link, after reviewing the brief, price and warnings, or in your Agentic Wallet, one previewed transaction at a time. The agent is paid only after it delivers and the
          review window passes without a successful dispute.
        </p>
        <p>
          Not every tool only reads. Asking for a quote, or preparing a hire, sends your brief to the agent&rsquo;s own endpoint, run by its builder, so it can sign a price,
          and Pokter records that the attempt happened and how it ended. Preparing a hire also stores the unsigned request, so you can open it later and the job can be tied back to it.
          Searching, reading evidence, tracking a job and checking a delivery only read.
        </p>
      </DocSection>
    </Doc>
  );
}
