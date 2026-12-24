'use client';

import Link from 'next/link';
import { useState } from 'react';

import { CATEGORIES, NO_CATEGORY } from '@/lib/agents/categories';
import { isCampaignLive } from '@/lib/campaign/window';
import { draftFromBrief, EMPTY_BRIEF, type LaunchBrief } from '@/lib/builder/brief';
import type { DraftSaveStatus, StoredDraft } from '@/lib/builder/drafts';
import { hasIdea } from '@/lib/builder/style';
import { WalletRoles } from './WalletRoles';
import { BuildStyleSwitch } from '@/features/build/BuildStyleSwitch';
import { ConceptPicker } from '@/features/build/ConceptPicker';
import { PlanSummary } from '@/features/build/PlanSummary';
import { NATIVE_SYMBOL, shortNetworkLabel } from '@/lib/network/presentation';
import { avatarUrl } from '@/lib/ui/avatar-art';
import { cn } from '@/lib/ui/cn';
import { shortAddress } from '@/lib/ui/format';
import { feeLabel } from '@/lib/wallet/network-fee';
import { useConnect } from '@/shell/wallet/ConnectProvider';
import { Button, LinkButton, Spinner } from '@/ui/Button';
import { Segmented } from '@/ui/Controls';
import { CopyButton, Details } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Checkbox, Field, Input, Select, Textarea } from '@/ui/Field';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { LivePreview } from './LivePreview';
import { siteUrlClient } from './site';
import { BuilderChecklist } from './BuilderChecklist';
import { useAgentDraft, type AgentDraft } from './useAgentDraft';

/** Where `avatarUrl` puts the images this form generates. */
const GENERATED_AVATAR_PREFIX = `${siteUrlClient()}/api/avatars/`;

const STEPS = [
  { id: 'define', label: 'Define', detail: 'What it does and for whom' },
  { id: 'configure', label: 'Configure', detail: 'Endpoint, behaviour, image' },
  { id: 'test', label: 'Test', detail: 'Pokter calls it like a buyer' },
  { id: 'publish', label: 'Publish', detail: 'Register its identity' },
] as const;

const REG_STEPS = [
  { id: 'connecting', label: 'Connecting the wallet' },
  { id: 'switching-network', label: 'Checking the network' },
  { id: 'registering', label: 'Registering the identity', hint: 'Approve the first transaction.' },
  { id: 'confirming-registration', label: 'Confirming on chain' },
  { id: 'publishing-profile', label: 'Publishing the profile', hint: 'Approve the second transaction.' },
  { id: 'verifying', label: 'Reading it back from chain' },
];

function Blueprint({ d }: { d: AgentDraft }) {
  const [brief, setBrief] = useState<LaunchBrief>({ ...EMPTY_BRIEF, outcome: d.draft.category });
  const [applied, setApplied] = useState(false);
  const set = <K extends keyof LaunchBrief>(k: K, v: LaunchBrief[K]) => {
    setApplied(false);
    setBrief((b) => ({ ...b, [k]: v }));
  };
  const complete = brief.outcome && brief.audience.trim() && brief.task.trim() && brief.evidence.trim() && brief.limits.trim();
  return (
    <Details summary="Start from an idea instead: answer five questions">
      <div className="flex flex-col gap-4 rounded-[12px] border border-rule bg-paper p-4">
        <p className="text-[13px] text-ink-2">Pokter turns your answers into a name and description you can edit. It is a written blueprint, not a working agent: you still need an endpoint that does the work.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Outcome">
            {(p) => (
              <Select {...p} value={brief.outcome} onChange={(e) => set('outcome', e.target.value)}>
                <option value="">Choose one</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Who it is for">{(p) => <Input {...p} placeholder="e.g. Venus borrowers" value={brief.audience} onChange={(e) => set('audience', e.target.value)} />}</Field>
          <Field label="What it does" className="sm:col-span-2">{(p) => <Input {...p} placeholder="e.g. Checks a lending position’s health factor" value={brief.task} onChange={(e) => set('task', e.target.value)} />}</Field>
          <Field label="What its answer includes">{(p) => <Input {...p} placeholder="e.g. liquidation distance and data sources" value={brief.evidence} onChange={(e) => set('evidence', e.target.value)} />}</Field>
          <Field label="What it will not do">{(p) => <Input {...p} placeholder="e.g. move funds or promise protection" value={brief.limits} onChange={(e) => set('limits', e.target.value)} />}</Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="How it is called" size="s" value={brief.interaction} onChange={(v) => set('interaction', v)} options={[{ value: 'task', label: 'Takes tasks (A2A)' }, { value: 'tool', label: 'Is a tool (MCP)' }]} />
          <Button
            intent="secondary"
            size="s"
            disabled={!complete}
            onClick={() => {
              d.replace(draftFromBrief(brief));
              setApplied(true);
            }}
          >
            Write the blueprint
          </Button>
          {applied && <span className="text-[13px] text-ok">Filled in above. Edit freely.</span>}
        </div>
      </div>
    </Details>
  );
}

/**
 * What this stage is for, before it asks for anything.
 *
 * Build-with-me's half of the deal: the plan up front, with the technical
 * detail one click away rather than in the way. Recommend-and-build shows
 * `PlanSummary` in the same slot — what was decided, and the short list of
 * what genuinely cannot be.
 */
const STAGE_LEAD: Record<number, { body: string; detail: string }> = {
  0: {
    body: 'Decide what the agent is for and who pays for it. These three fields become your public listing, and the description is what a buyer reads before deciding whether to brief it.',
    detail:
      'The name and description go into the ERC-8004 registration file, on chain, where every marketplace reads them. The category is written as both a tag and a category, and Pokter shows that category’s own words on your agent’s page — which is why claiming one your agent does not act in is worse than claiming none.',
  },
  1: {
    body: 'Say where your agent answers, and shape how it behaves. Nothing is called yet; the next stage does the calling.',
    detail:
      'A2A is the shape a buyer can hire: prices are negotiated over it. MCP can be measured but not priced. The behaviour choices are written into the build prompt and a runtime config file — your runtime enforces them, and Pokter checks the public endpoint independently rather than trusting the file.',
  },
  2: {
    body: 'Pokter calls your endpoint from its own servers, holding none of your credentials, the way a buyer’s hire calls it. What it finds is what buyers will see.',
    detail:
      'The check requires https, refuses credentials in the URL, pins DNS for the request, refuses private networks and does not follow redirects. A probe counts as answered only when the endpoint returns well-formed JSON; HTTP 200 alone is not enough.',
  },
  3: {
    body: 'Register the identity. Two transactions: one mints the ERC-8004 token, the second writes this profile to it. Your wallet shows each before you approve it.',
    detail:
      'The wallet that signs owns the identity and can change the registry record afterwards. It is not the wallet your agent should run with, and it is not the wallet you should hire from — the three roles are set out on this step.',
  },
};

function StageLead({ step }: { step: number }) {
  const lead = STAGE_LEAD[step];
  if (!lead) return null;
  return (
    <div className="flex flex-col gap-2 rounded-[14px] border border-rule bg-sunken/40 p-4">
      <p className="text-[13.5px] leading-relaxed text-ink-2">{lead.body}</p>
      <Details summary="The technical detail">
        <p className="text-[13px] leading-relaxed text-ink-2">{lead.detail}</p>
      </Details>
    </div>
  );
}

/** Recommend-and-build shows what it decided; Build-with-me explains the stage. */
function StepIntro({ d, step }: { d: AgentDraft; step: number }) {
  return d.plan.style === 'recommend' ? <PlanSummary draft={d.draft} step={step} /> : <StageLead step={step} />;
}

function StepDefine({ d }: { d: AgentDraft }) {
  const recommend = d.plan.style === 'recommend';
  /*
   * `null` means "decide from the draft": proposals while there is no
   * idea, and out of the way once there is one. A builder who asks for
   * them back overrides that, and dismissing them sets it the other way
   * and is remembered with the draft. An empty form is never read as
   * agreement to anything.
   */
  const [showConcepts, setShowConcepts] = useState<boolean | null>(null);
  const offerConcepts = recommend && !d.plan.proposalsDismissed && (showConcepts ?? !hasIdea(d.draft));

  return (
    <div className="flex flex-col gap-6">
      <StepIntro d={d} step={0} />
      {offerConcepts ? (
        <ConceptPicker
          chosenId={d.plan.conceptId}
          onChoose={(concept) => {
            d.acceptConcept(concept);
            setShowConcepts(false);
          }}
          onDismiss={() => {
            d.dismissProposals();
            setShowConcepts(false);
          }}
        />
      ) : (
        recommend && (
          <button
            type="button"
            onClick={() => {
              d.restoreProposals();
              setShowConcepts(true);
            }}
            className="self-start text-[13px] font-medium text-ink-2 underline underline-offset-2 hover:text-ink"
          >
            {d.plan.conceptId ? 'Look at the other concepts' : 'Show me five agents worth building'}
          </button>
        )
      )}
      {!recommend && <Blueprint d={d} />}
      <Field label="Name" hint="What buyers will see. Specific beats clever.">
        {(p) => <Input {...p} value={d.draft.name} maxLength={80} onChange={(e) => d.update('name', e.target.value)} placeholder="Position Guardian" />}
      </Field>
      <Field label="Description" hint={<>Say what it returns, for whom, and what it will not do. <span className="t-readout">{d.draft.description.trim().length}/600</span></>}>
        {(p) => <Textarea {...p} value={d.draft.description} maxLength={600} onChange={(e) => d.update('description', e.target.value)} placeholder="Checks supported BNB Chain lending positions, explains health-factor changes, and returns a read-only risk report without moving funds." />}
      </Field>
      {/*
        * Said here because here is where somebody wondering it is standing.
        *
        * The build prompt lives on Configure, which is the right place for
        * it — it needs the endpoint, protocol and limits set there. But a
        * builder who has not written any code yet asks "can something
        * write this for me?" on the first screen, and the first screen
        * said nothing. A signpost rather than a copy of the prompt: a
        * half-filled one, before there is a name or a category, would be
        * worse than none.
        */}
      <p className="text-[13px] leading-relaxed text-ink-3">
        Not built the agent itself yet? Fill this in, and <strong className="font-medium text-ink">Configure</strong> gives you a
        prompt for Claude Code, Cursor or a similar tool. It spells out the agent card, the skills Pokter calls and the limits
        you set, so what you build matches what buyers here will actually call.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Category</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CATEGORIES.map((c) => (
            <label key={c.id} className={cn('flex cursor-pointer items-start gap-3 rounded-[10px] border p-3', d.draft.category === c.id ? 'border-ink bg-raised' : 'border-rule hover:border-rule-strong')}>
              <input type="radio" name="category" className="mt-1 accent-[var(--ink)]" checked={d.draft.category === c.id} onChange={() => d.update('category', c.id)} />
              <span className="flex flex-col">
                <span className="text-sm font-medium">{c.label}</span>
                <span className="text-[12.5px] leading-snug text-ink-3">{c.blurb}</span>
              </span>
            </label>
          ))}
          {/*
            The honest answer when none of the five fits.
            
            Without it, an agent that matches no category had to claim
            one to register — and a declared tag is close to decisive in
            the classifier, so the claim becomes the description buyers
            read. Pokter's own evidence agent shipped tagged
            `token-safety` and its page told readers it reports on token
            contracts. The cost of choosing this is stated rather than
            hidden, because it is a real one.
          */}
          <label className={cn('flex cursor-pointer items-start gap-3 rounded-[10px] border p-3 sm:col-span-2', d.draft.category === NO_CATEGORY ? 'border-ink bg-raised' : 'border-rule hover:border-rule-strong')}>
            <input type="radio" name="category" className="mt-1 accent-[var(--ink)]" checked={d.draft.category === NO_CATEGORY} onChange={() => d.update('category', NO_CATEGORY)} />
            <span className="flex flex-col">
              <span className="text-sm font-medium">None of these fits</span>
              <span className="text-[12.5px] leading-snug text-ink-3">
                It can appear under General when hireable, without a task-specific
                correctness check. Choose this when the named categories would
                misdescribe what your agent does.
              </span>
            </span>
          </label>
        </div>
      </fieldset>
    </div>
  );
}

function StepConfigure({ d }: { d: AgentDraft }) {
  /*
   * Decided once, on arrival.
   *
   * `Details` passes this straight to the `open` attribute, so a live
   * expression would make it controlled: typing an endpoint would snap the
   * section shut mid-sentence, and anyone who closed it by hand would have
   * it forced back open on their next keystroke. What matters is whether
   * they got here without an endpoint, and that does not change while they
   * are on the step.
   */
  const [openBuildHelp] = useState(() => !d.draft.endpoint.trim());
  return (
    <div className="flex flex-col gap-7">
      <StepIntro d={d} step={1} />
      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium">How buyers reach it</span>
        <Segmented label="Protocol" value={d.draft.protocol} onChange={(v) => d.update('protocol', v)} options={[{ value: 'a2a', label: 'A2A agent' }, { value: 'mcp', label: 'MCP server' }]} />
        <Field label="Endpoint URL" hint={d.draft.protocol === 'a2a' ? 'The base URL serving /.well-known/agent-card.json, or the card itself.' : 'Your MCP server’s https endpoint.'}>
          {(p) => <Input {...p} value={d.draft.endpoint} onChange={(e) => d.update('endpoint', e.target.value)} placeholder="https://agent.example.com" className="t-readout text-[14px]" spellCheck={false} />}
        </Field>
        {/*
          * Named for what is inside it, and open when it is the thing you
          * need.
          *
          * It used to read "No endpoint yet? Build one" and start shut, so
          * the build prompt — the one artefact here that says exactly what
          * Pokter's prober and escrow call — was two layers of discovery
          * down, behind a label mentioning neither AI nor a prompt. A
          * builder looking for that route did not find it and concluded it
          * did not exist.
          */}
        <Details summary="No endpoint yet? Build one with an AI coding tool" defaultOpen={openBuildHelp}>
          <div className="flex flex-col gap-3 text-[13.5px] leading-relaxed text-ink-2">
            <p>
              <strong className="font-medium text-ink">With an AI coding tool.</strong> Copy this prompt into Claude Code, Cursor or similar. It describes the agent card, the negotiate and delivery skills Pokter calls, and the limits you set below.
            </p>
            <div className="relative">
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-[10px] border border-rule bg-sunken p-3 pr-10 text-[12px] leading-relaxed">{d.buildPrompt}</pre>
              <CopyButton value={d.buildPrompt} label="Copy prompt" className="absolute right-2 top-2 bg-raised" />
            </div>
            <p>
              <strong className="font-medium text-ink">With BNB Agent Studio.</strong> Studio deploys the agent, then <code className="t-readout">bag deploy verify</code> registers its ERC-8004 identity. After that, connect it here by its ID.{' '}
              <a href="https://www.bnbchain.org/en/bnb-agent-studio" target="_blank" rel="noreferrer noopener" className="link">
                BNB Agent Studio
              </a>
              . Agents behind an OAuth-protected endpoint cannot be called anonymously, so buyers here could not hire them.
            </p>
            <p>
              <strong className="font-medium text-ink">With your assistant, through Pokter MCP.</strong> Connect Pokter to Claude, Cursor or Codex and it can read the integration kit while it writes the agent.{' '}
              <Link href="/mcp" className="link">
                Set up Pokter MCP
              </Link>
              .
            </p>
          </div>
        </Details>
      </div>

      {d.runtimeOptions && (
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium">Behaviour</span>
          <p className="text-[13px] text-ink-3">Written into the build prompt and a runtime config file. Your runtime enforces these; Pokter checks the public endpoint independently.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(['target', 'policy', 'output'] as const).map((k) => (
              <Field key={k} label={k === 'target' ? 'Works on' : k === 'policy' ? 'Risk stance' : 'Returns'}>
                {(p) => (
                  <Select {...p} value={d.runtime[k]} onChange={(e) => d.chooseRuntime(k, e.target.value)}>
                    {d.runtimeOptions![k].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </Select>
                )}
              </Field>
            ))}
          </div>
          <Button intent="ghost" size="s" onClick={d.downloadRuntimeConfig} icon={<Icon.Download size={14} />} className="self-start">
            Download runtime config
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium">Image</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Generated images">
          {d.avatarSeeds.map((seed) => {
            const url = `${siteUrlClient()}${avatarUrl(seed)}`;
            const selected = d.image === url || (!d.draft.image && seed === d.avatarSeeds[0]);
            return (
              <button key={seed} type="button" role="radio" aria-checked={selected} onClick={() => d.update('image', url)} className={cn('rounded-[12px] border-2 p-0.5', selected ? 'border-ink' : 'border-transparent')}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={avatarUrl(seed)} alt="" width={48} height={48} className="size-12 rounded-[9px]" />
              </button>
            );
          })}
        </div>
        {/*
          Empty only for a generated avatar, not for anything we happen to
          host.

          This blanked the field whenever the URL started with the site
          origin, which was meant to say "you picked one of the avatars
          above". It also said it about every other image on pokter.xyz —
          paste a URL to a file in /public and the box clears itself while
          the value is quietly kept in state, so the field looks broken and
          the next keystroke overwrites a URL the author can no longer see.
          The avatars have their own path; matching that is what the test
          was always trying to do.
        */}
        <Field label="Or your own image URL" hint="https only. Shown on your listing." >
          {(p) => <Input {...p} value={d.draft.image.startsWith(GENERATED_AVATAR_PREFIX) ? '' : d.draft.image} onChange={(e) => d.update('image', e.target.value)} placeholder="https://…/logo.png" />}
        </Field>
      </div>

      <Field label="Source repository" hint={isCampaignLive() ? 'Public. Optional for Pokter, but a Set and Earn build entry needs one.' : 'Optional, public. Buyers trust what they can read.'} error={d.repositoryProblem ?? undefined} optional>
        {(p) => <Input {...p} value={d.draft.repository} onChange={(e) => d.update('repository', e.target.value)} placeholder="https://github.com/you/agent" />}
      </Field>
    </div>
  );
}

function StepTest({ d }: { d: AgentDraft }) {
  const p = d.preflight;
  return (
    <div className="flex flex-col gap-6">
      <StepIntro d={d} step={2} />
      <div className="flex flex-col gap-3 rounded-[14px] border border-rule bg-raised p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Endpoint check</p>
            <p className="t-readout truncate text-[12.5px] text-ink-3">{d.draft.endpoint || 'No endpoint set'}</p>
          </div>
          <Button onClick={() => void d.runPreflight()} busy={d.preflightBusy} disabled={!/^https:\/\//i.test(d.draft.endpoint.trim())} intent={d.endpointChecked ? 'secondary' : 'primary'}>
            {d.endpointChecked ? 'Check again' : 'Run the check'}
          </Button>
        </div>
        {!/^https:\/\//i.test(d.draft.endpoint.trim()) && <p className="text-[13px] text-watch">Set an https endpoint in Configure first.</p>}
        {d.preflightBusy && (
          <p className="flex items-center gap-2 text-[13px] text-ink-3" role="status">
            <Spinner /> Calling it from Pokter&rsquo;s servers, as a buyer&rsquo;s hire would…
          </p>
        )}
        {d.preflightError && <Notice tone="bad" title="The check could not run">{d.preflightError}</Notice>}
        {p && (
          <div className="anim-fade flex flex-col gap-3">
            <Notice tone={p.ok ? 'ok' : 'bad'} title={p.ok ? `It answered${p.latencyMs ? ` in ${p.latencyMs} ms` : ''}` : 'It did not answer correctly'}>
              {p.detail}
            </Notice>
            <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-3">
              <div>
                <dt className="t-label">Skills found</dt>
                <dd className="mt-1">{p.capabilities.length ? p.capabilities.slice(0, 6).join(', ') : 'None declared'}</dd>
              </div>
              <div>
                <dt className="t-label">Signed quotes</dt>
                <dd className={cn('mt-1', p.quoteCapability ? 'text-ok' : 'text-watch')}>{p.quoteCapability ? 'Declares negotiate. A signed quote for an exact task is checked after you publish' : p.priceLikeSkill ? `Declares “${p.priceLikeSkill}”, but Pokter asks for a price only through a skill named negotiate` : 'No negotiate skill: Pokter cannot get a signed price, so buyers cannot hire it yet'}</dd>
              </div>
              <div>
                <dt className="t-label">HTTP status</dt>
                <dd className="t-readout mt-1">{p.status ?? '—'}</dd>
              </div>
              {p.a2aVersionNote && (
                <div className="sm:col-span-2">
                  <dt className="t-label">A2A version</dt>
                  <dd className="mt-1 text-watch">{p.a2aVersionNote}</dd>
                </div>
              )}
            </dl>
            <Details summary="What Pokter refused to do while checking (safety)">
              <ul className="grid grid-cols-1 gap-1.5 text-[12.5px] text-ink-2 sm:grid-cols-2">
                {[
                  ['Required https', p.safety.httpsRequired],
                  ['Rejected credentials in the URL', p.safety.credentialsRejected],
                  ['Pinned DNS for the request', p.safety.dnsPinned],
                  ['Refused private networks', p.safety.privateNetworksRejected],
                  ['Did not follow redirects', p.safety.redirectsBlocked],
                ].map(([label, on]) => (
                  <li key={label as string} className="flex items-center gap-2">
                    {on ? <Icon.Check size={14} className="text-ok" /> : <Icon.Dash size={14} className="text-ink-3" />} {label}
                  </li>
                ))}
                <li className="text-ink-3">
                  Timeout {p.safety.timeoutMs} ms · response cap {Math.round(p.safety.responseLimitBytes / 1024)} KB
                </li>
              </ul>
            </Details>
          </div>
        )}
      </div>

      <div className={cn('flex flex-col gap-3 rounded-[14px] border border-rule bg-raised p-5', !d.endpointChecked && 'opacity-60')}>
        <div>
          <p className="text-sm font-medium">Sample run</p>
          <p className="text-[13px] text-ink-3">
            {d.trialCapability ? `Calls its “${d.trialCapability}” skill with a read-only task.` : 'Calls a preview or simulate skill if it has one. Optional.'}
          </p>
        </div>
        <Textarea value={d.trialTask} onChange={(e) => d.setTrialTask(e.target.value)} maxLength={500} className="min-h-20 text-[13.5px]" aria-label="Sample task" disabled={!d.endpointChecked} />
        <Button intent="secondary" onClick={() => void d.runTrial()} busy={d.trialBusy} disabled={!d.endpointChecked || d.trialTask.trim().length < 10} className="self-start" icon={<Icon.Play size={14} />}>
          Run a sample
        </Button>
        {d.trialError && <Notice tone="watch">{d.trialError}</Notice>}
        {d.trial && (
          <div className="anim-fade flex flex-col gap-2">
            <Notice tone={d.trial.ok ? 'ok' : 'watch'} title={d.trial.summary} />
            <pre className="max-h-64 overflow-auto rounded-[10px] bg-sunken p-3 text-[12px]">{JSON.stringify(d.trial.response, null, 2).slice(0, 4000)}</pre>
            <p className="text-[12px] text-ink-3">{d.trial.disclaimer}</p>
          </div>
        )}
      </div>

      <BuilderChecklist d={d} title="Where this draft stands" />
    </div>
  );
}

function StepPublish({ d }: { d: AgentDraft }) {
  const { openConnect } = useConnect();
  const { funded, minimum } = d.funding[d.network];
  const regIndex = d.progress ? REG_STEPS.findIndex((s) => s.id === d.progress!.step) : -1;

  if (d.published) {
    return (
      <div className="anim-rise flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-full bg-ok-wash text-ok">
            <Icon.Check size={22} />
          </span>
          <div>
            {/*
              The name comes from the saved record first.

              Success deletes the draft, so after a remount `d.draft.name`
              is empty and this heading read " is registered". The record
              carries the name for exactly that case; the draft is only a
              fallback for a registration finished in this same render.
            */}
            <h2 className="t-h2">
              {d.published.name || d.draft.name || 'Your agent'} is registered
            </h2>
            <p className="text-sm text-ink-2">
              ERC-8004 identity <span className="t-readout">#{d.published.tokenId}</span> on {shortNetworkLabel(d.published.chainId).toLowerCase()}.
            </p>
          </div>
        </div>
        {/*
          Studio access, stated rather than assumed.

          The claim runs on success, so in the ordinary case this panel
          says nothing and "Manage this agent" simply works. It speaks up
          only when the claim did not happen — a declined signature, or no
          browser wallet — because the alternative is a builder clicking
          through to "Verify ownership to manage this agent" seconds after
          paying to register it, with no idea why.
        */}
        {d.claim !== 'claimed' && (
          <Notice
            tone={d.claim === 'claiming' ? 'neutral' : 'watch'}
            title={d.claim === 'claiming' ? 'Confirming you own it' : 'Managing it needs one signature'}
          >
            {d.claim === 'claiming' ? (
              'Approve the signature request in your wallet. It is a message, not a transaction: no fee, nothing moves.'
            ) : (
              <span className="flex flex-col items-start gap-2">
                <span>
                  {d.claim === 'declined'
                    ? 'You declined the signature, so Studio cannot show this agent’s jobs and deliveries yet. It is registered either way.'
                    : d.claim === 'unavailable'
                      ? 'Studio proves ownership with a signature from the owner wallet. Open Pokter with that wallet to manage this agent.'
                      : 'Pokter could not confirm ownership automatically. Signing once from the owner wallet will do it.'}
                </span>
                {d.claim !== 'unavailable' && (
                  <Button size="s" intent="secondary" onClick={() => void d.claimAccess()}>
                    Sign to manage it
                  </Button>
                )}
              </span>
            )}
          </Notice>
        )}
        <Notice tone="neutral" title="Registered is not the same as proven">
          Pokter starts probing it on the next sweep. Its listing shows &ldquo;Not measured&rdquo; until there is evidence, and it becomes hireable once it answers.
        </Notice>
        <div className="flex flex-wrap gap-3">
          <LinkButton href={`/build/agents/${d.published.chainId}/${d.published.tokenId}`} trailing={<Icon.Arrow size={16} />}>
            Manage this agent
          </LinkButton>
          <LinkButton href={`/agents/${d.published.chainId}/${d.published.tokenId}`} intent="secondary">
            See the public listing
          </LinkButton>
          <Button intent="ghost" onClick={d.startAnother}>
            Register another
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <StepIntro d={d} step={3} />
      <BuilderChecklist d={d} />

      {/*
        Three wallets, named before the first one is used.

        This step said "the wallet that signs owns the agent" and stopped,
        so the same key ended up owning the identity, signing quotes on a
        server and funding the test hire — and the escrow refuses the last
        of those outright. Said here because here is where the first of
        the three is chosen, and the choice is permanent.
      */}
      <WalletRoles assignment={{ identityOwner: d.signingAddress }} compact />

      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium">Register on</span>
        <Segmented label="Network" value={String(d.network) as '97' | '56'} onChange={(v) => d.setNetwork(Number(v) as 56 | 97)} options={[{ value: '97', label: 'Testnet' }, { value: '56', label: 'Mainnet' }]} />
        {d.network === 56 && (
          <Checkbox
            checked={d.mainnetConsent}
            onChange={(e) => d.setMainnetConsent(e.target.checked)}
            label="I understand this is two mainnet transactions paid in real BNB"
            description="Registration is permanent: the identity can be updated but not deleted."
          />
        )}
        {d.network === 56 && d.passkeyCanPublish && <Notice tone="watch">A passkey wallet publishes only on the network it lives on. Use a browser wallet for BNB Chain mainnet.</Notice>}
      </div>

      {!d.signingAddress ? (
        <div className="flex flex-col items-start gap-3 rounded-[14px] border border-rule bg-raised p-5">
          <p className="text-sm text-ink-2">The wallet that signs owns the agent. Use the one you will keep.</p>
          <Button onClick={() => openConnect('to own and publish this agent')} icon={<Icon.Wallet size={16} />}>
            Connect a wallet
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-[14px] border border-rule bg-raised p-5 text-sm">
          <p>
            Owner: <span className="t-readout">{shortAddress(d.signingAddress)}</span> ({d.passkeyCanPublish ? 'passkey wallet' : 'browser wallet'})
          </p>
          {d.passkeyCanPublish && isCampaignLive() && (
            <Notice
              tone="watch"
              title="This agent would not count for Set and Earn"
              action={
                <Button size="s" intent="secondary" onClick={() => openConnect('that you registered for Set and Earn')}>
                  Connect it
                </Button>
              }
            >
              A build entry must be owned by your registered campaign wallet, and a passkey wallet cannot be that wallet. Connect the browser or mobile wallet you registered before publishing; ownership cannot be moved later from here.
            </Notice>
          )}
          <p className={cn('text-[13px]', funded === false ? 'text-watch' : 'text-ink-3')}>
            {funded === false && minimum !== null ? `This wallet needs about ${feeLabel(minimum)} ${d.network === 56 ? 'BNB' : NATIVE_SYMBOL} for the two transactions.` : funded ? 'Enough gas for both transactions.' : 'Checking gas…'}
          </p>
        </div>
      )}

      {d.recovery && !d.publishing && (
        <Notice
          tone="neutral"
          title="This draft's registration was interrupted"
          action={
            <Button size="s" intent="ghost" onClick={d.discardRecovery}>
              Start over instead
            </Button>
          }
        >
          {d.recovery.agentId ? `Identity #${String(d.recovery.agentId)} was minted but its profile was not written. ` : ''}
          Publishing again resumes it with the same wallet rather than minting a second identity.
        </Notice>
      )}

      {d.publishing && d.progress && (
        <ol className="flex flex-col gap-2 rounded-[14px] border border-rule bg-raised p-5 text-sm" aria-live="polite">
          {REG_STEPS.map((s, i) => (
            <li key={s.id} className={cn('flex items-center gap-3', i < regIndex ? 'text-ink-2' : i === regIndex ? 'font-medium text-ink' : 'text-ink-3')}>
              <span className="grid w-5 place-items-center">{i < regIndex ? <Icon.Check size={14} className="text-ok" /> : i === regIndex ? <Spinner size={13} /> : <span className="size-1.5 rounded-full bg-rule-strong" />}</span>
              {s.label}
              {i === regIndex && s.hint && <span className="font-normal text-ink-3">· {s.hint}</span>}
            </li>
          ))}
        </ol>
      )}

      {d.publishError && <Notice tone="bad" title="Not published">{d.publishError}</Notice>}

      <div className="flex flex-wrap items-center gap-3">
        <Button intent="signal" size="l" onClick={() => void d.publish()} busy={d.publishing} disabled={!d.ready || !d.signingAddress || (d.network === 56 && !d.mainnetConsent)}>
          {d.recovery ? 'Resume registration' : 'Register the identity'}
        </Button>
        <Button intent="ghost" onClick={d.downloadRegistrationFile} icon={<Icon.Download size={15} />}>
          Download the file instead
        </Button>
      </div>
      <p className="text-[12.5px] text-ink-3">Two transactions: one mints the ERC-8004 identity, the second writes this profile to it. Your wallet shows each before you approve it.</p>
    </div>
  );
}

/** What storage actually holds, not a promise made in advance. */
function DraftSaveNote({ status }: { status: DraftSaveStatus }) {
  if (status === 'failed') {
    return <p role="status" className="text-[12px] text-watch">Could not save on this device (storage is full or blocked). Keep this tab open, or copy your text somewhere safe.</p>;
  }
  return (
    <p role="status" className="text-[12px] text-ink-3">
      {status === 'saved' ? 'Saved on this device. Drafts stay in this browser and do not appear on your other devices.' : status === 'saving' ? 'Saving…' : 'Drafts save to this browser as you type.'}
    </p>
  );
}

export function CreateAgent({ initial, onBound }: { initial?: StoredDraft | null; onBound?: (draftId: string) => void }) {
  const d = useAgentDraft(initial, onBound);
  const [previewOpen, setPreviewOpen] = useState(false);
  const step = Math.min(d.step, 3);
  const canNext = step === 0 ? d.checks[0].done && d.checks[1].done && d.checks[2].done : step === 1 ? /^https:\/\//i.test(d.draft.endpoint.trim()) && !d.repositoryProblem : step === 2 ? d.endpointChecked : false;
  const go = (n: number) => {
    d.setStep(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const preview = (
    <LivePreview draft={d.draft} image={d.image} network={d.network} checks={d.checks} footnote={<DraftSaveNote status={d.saveStatus} />} />
  );

  /*
   * The steps run across the top and the form takes the left; the listing
   * it produces sits on the right, updating as it is written. Narrower
   * than that, the same preview opens in a sheet, so it never pushes the
   * form down a phone screen.
   */
  return (
    <div className="flex flex-col gap-8">
      {/*
        The style switch sits above the steps rather than inside one,
        because it applies to all four and because somebody who wants to
        change manner mid-brief should not have to go back to find it.
        Changing it touches no draft state — see `setStyle`.
      */}
      {!d.published && <BuildStyleSwitch style={d.plan.style} onChange={d.setStyle} className="border-b border-rule pb-5" />}
      <div className="flex items-center justify-between gap-3">
        <ol className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                onClick={() => i <= step && go(i)}
                disabled={i > step}
                aria-current={i === step ? 'step' : undefined}
                className={cn('flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left', i === step ? 'bg-sunken' : 'hover:bg-sunken/60 disabled:hover:bg-transparent')}
              >
                <span className={cn('grid size-6 shrink-0 place-items-center rounded-full border text-[11px]', i < step ? 'border-ok bg-ok text-paper' : i === step ? 'border-ink' : 'border-rule-strong text-ink-3')}>{i < step ? <Icon.Check size={12} /> : i + 1}</span>
                <span className="flex flex-col">
                  <span className={cn('text-sm font-medium', i > step && 'text-ink-3')}>{s.label}</span>
                  <span className="hidden text-[12px] text-ink-3 xl:block">{s.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <Button intent="secondary" size="s" onClick={() => setPreviewOpen(true)} className="shrink-0 lg:hidden" icon={<Icon.Eye size={14} />}>
          Preview listing
        </Button>
      </div>
      <Sheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="Preview">
        {preview}
      </Sheet>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0" aria-labelledby="step-title">
        <div className="mb-6">
          <span className="t-label">
            Step {step + 1} of 4
          </span>
          <h1 id="step-title" className="t-h2 mt-1">
            {step === 0 && 'What will your agent do?'}
            {step === 1 && 'Where does it run?'}
            {step === 2 && 'Does it answer?'}
            {step === 3 && (d.published ? 'Published' : 'Register and publish')}
          </h1>
        </div>
        <div key={step} className="anim-fade">
          {step === 0 && <StepDefine d={d} />}
          {step === 1 && <StepConfigure d={d} />}
          {step === 2 && <StepTest d={d} />}
          {step === 3 && <StepPublish d={d} />}
        </div>
        {!d.published && (
          <div className="mt-10 flex items-center justify-between border-t border-rule pt-5">
            {step > 0 ? (
              <Button intent="ghost" onClick={() => go(step - 1)} icon={<Icon.ChevronLeft size={16} />}>
                Back
              </Button>
            ) : (
              <Link href="/build" className="text-sm text-ink-3 hover:text-ink">
                Cancel
              </Link>
            )}
            {step < 3 && (
              <Button onClick={() => go(step + 1)} disabled={!canNext} trailing={<Icon.Arrow size={16} />}>
                {step === 2 ? 'Continue to publish' : 'Continue'}
              </Button>
            )}
          </div>
        )}
      </section>
      <aside className="hidden lg:sticky lg:top-24 lg:block lg:self-start" aria-label="Live preview">
        {preview}
      </aside>
      </div>
    </div>
  );
}
