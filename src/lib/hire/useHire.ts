'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { budgetDefault } from '@/lib/hire/budget-default';
import { budgetForSignedPrice } from '@/lib/hire/checkout';
import { agreementHolds, readHeld, type AgreedSpend } from '@/lib/hire/pay-choices';
import { createPublicClient, fallback, http } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';
import { formatEther, formatUnits, parseUnits } from 'viem';
import { getErc8183DeliverableUrl, hireErc8183Agent } from '@altananetwork/sdk';
import { assertNotUndone } from '@/lib/altana/failures';
import { getErc8183Job } from '@/lib/erc8183/job-read-browser';
import { ensureGas, SponsorshipRefused, topUpDeviceWallet, useGasSponsorship } from '@/lib/wallet/sponsor-client';

import { FAUCETS, nativeSymbolFor } from '@/lib/network/presentation';
import { browserRpcUrls } from '@/lib/wallet/browser-rpc';
import { clearBriefForFullPage, forgetBrief, readBriefForFullPage, recallBrief, rememberBrief } from './brief-memory';
import { checkExampleWallets, replaceWallet } from './example-wallet';
import { buildSwapCalls, quoteBnbForPaymentToken, type SwapQuote } from '@/lib/pancakeswap/swap';

import type { HiredJob } from '@/lib/erc8183/types';
import { usePasskeySigner, usePasskeyWallet } from '@/lib/wallet/PasskeyProvider';
import { WALLET_NETWORK, walletClient, walletNetworkFor } from '@/lib/wallet/passkey';
import { passkeyActsOn } from '@/lib/wallet/passkey-networks';
import { rememberJob } from '@/lib/wallet/activity';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { assertEscrowSupportsToken, buildTokenHireCalls, confirmJobToken, nonDefaultHireToken } from '@/lib/erc8183/hire-calls';
import { pathFundsToken } from '@/lib/network/hire-paths';
import { defaultHireToken, displaySymbol, offeredTokens, type PaymentToken } from '@/lib/network/tokens';
import { planCommission, type CommissionPlan } from '@/lib/hire/commission-plan';
import { AttemptOwnershipLost, DeadlineNotRecorded, finishableJob, fundingCoordinator, promptMovesMoney, reconcileAttempt, type AttemptSession, type BeginInput, type FundingAttempt, type KeyValue, type LockManagerLike, type UnreadableRecord } from '@/lib/hire/funding-journal';
import { fundedJobRecord } from '@/lib/hire/funded-job';
import { acknowledgeAttempt, acknowledgedAttempt, attemptUnchanged, fetchOpenAttempt, remoteAttempt, remoteDecision, type PublicAttempt } from '@/lib/hire/remote-attempt-client';
import {
  encodePokterJobEnvelope,
  type PokterJobQuote,
} from '@/lib/erc8183/job-envelope';
import { DELIVERY_WINDOW_SECONDS, jobLifetimeSeconds } from '@/lib/erc8183/deadline';
import { walletActionError } from '@/lib/wallet/errors';
import { materialQuoteChange } from './quote-change';
import { HireFailure, isWalletRejection, type FailureLayer } from '@/lib/hire/failure';
import { nothingWasSent } from '@/lib/wallet/device/errors';
import { useActiveWallet } from '@/lib/wallet/active';
import { useQuery } from '@tanstack/react-query';
import { pokterCoversFee } from '@/lib/wallet/fee-by-pokter';
import { PASSKEY_MINIMUM } from '@/lib/wallet/network-fee';
import { useWalletFunding } from '@/lib/wallet/use-funding';
import { chosenPayOption, planPayWith, type PayOption, type PaySourceId } from '@/lib/hire/pay-with';
import type { HireStep } from '@/lib/wallet/external';
import { attemptReader, hireFromExternalWallet, readDisputeWindow, resumeExternalFunding, revokeExternalWalletAllowance } from '@/lib/wallet/external';
import { briefSourceFor, commissionTaskTemplates, templatesFromSkills, type CommissionTaskTemplate } from '@/lib/hire/taskTemplates';
import { commissionAuthority } from '@/lib/hire/commission-authority';
import { chainLabel } from '@/lib/network/presentation';
import { checkPurchaseIntent, type PurchaseIntent } from '@/lib/hire/purchase-intent';
import type { SkillRequestPreview } from '@/lib/erc8183/skill-request';
import { materialBriefChange, type BriefAnswers, type CompiledBrief, type MissingInput } from '@/lib/hire/brief-compiler';
import { taskFields } from '@/lib/hire/task-fields';
import { checkFromFailure, checkFromPreflight, covers, fundingBlock, type BriefCheck, type HireBinding } from '@/lib/hire/brief-check';
import { currencyMismatch } from './currency-choice';
import { withWalletPlaceholder } from './example-chips';
import type { AcceptanceSpec } from '@/lib/shared/contracts';

/**
 * A provider the escrow can actually reach.
 *
 * The marketplace indexes agents on BSC mainnet while the ERC-8183 escrow
 * runs on testnet. A job created on chain 97 is invisible to a runtime
 * listening on chain 56, so commissioning against a mainnet agent's wallet
 * would produce a real transaction that nobody ever answers. The flow says
 * so and offers a provider that is demonstrably live on the escrow chain.
 */
export interface ProviderChoice {
  address: string;
  label: string;
  note: string;
  relationship: 'registry-agent' | 'separate-provider';
  reachable: boolean;
  automatedDelivery: boolean;
}

export interface HireAgent {
  chainId: number;
  tokenId: string;
  name: string;
  category: string;
  wallet?: string | null;
}

export type HireScreen = 'describe' | 'fund';
export type HireState = 'idle' | 'hiring' | 'hired' | 'error';

/* Local storage that never throws: a private window or a full quota must not stop a hire being journaled in memory. */
const memoryKv = new Map<string, string>();
const journalKv: KeyValue = {
  getItem: (k) => {
    try {
      return window.localStorage.getItem(k) ?? memoryKv.get(k) ?? null;
    } catch {
      return memoryKv.get(k) ?? null;
    }
  },
  setItem: (k, v) => {
    memoryKv.set(k, v);
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* Kept in memory for this page. */
    }
  },
  removeItem: (k) => {
    memoryKv.delete(k);
    try {
      window.localStorage.removeItem(k);
    } catch {
      /* Nothing stored there. */
    }
  },
};
/*
 * This tab's identity, and the browser's cross-tab locks. The lock — held by
 * the tab funding an attempt, released by the browser when that tab ends — is
 * what stops another tab from starting a second hire or closing this one.
 */
const TAB_ID = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `tab-${Math.random().toString(36).slice(2)}`;
const tabLocks: LockManagerLike | null = typeof navigator !== 'undefined' && 'locks' in navigator ? (navigator.locks as unknown as LockManagerLike) : null;
const coordinator = fundingCoordinator(journalKv, tabLocks, TAB_ID);

/** Why nothing is funded while a stored payment record cannot be read (`UnreadableRecord`). */
const UNREADABLE_REFUSAL = 'This browser holds a record of an earlier payment from this wallet that Pokter cannot read, so it cannot tell whether that payment went through. Nothing was sent from this page, and nothing is until the chain shows how it ended.';
const NO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** An attempt that ended without a definite answer; it is kept, pending, and the hire is not reported as failed. */
class PendingFunding extends Error {
  constructor(readonly attempt: FundingAttempt | null, readonly cause: unknown) {
    super('FUNDING_PENDING');
    this.name = 'PendingFunding';
  }
}
export type NotificationState =
  | 'idle'
  | 'notifying'
  | 'accepted'
  | 'rejected'
  | 'failed'
  | 'not-applicable';

/** Headroom between the bound recorded here and the SDK computing its own expiry (seconds; it does so within a few). */
const PASSKEY_EXPIRY_MARGIN_SECONDS = 600;

/**
 * The prepared request this page was opened for, from `?request=`.
 *
 * Set by `/api/hire/prepare` on the link it gives an assistant to hand its
 * owner, and reported back when the hire is funded so the request can be
 * marked as the job it became. Matched to its exact shape, so nothing else
 * in a query string is forwarded as one; the server verifies the key
 * against the job regardless.
 */
function preparedRequestKey(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('request');
  return value && /^phr_[0-9a-f]{32}$/.test(value) ? value : null;
}

export { BUDGET_MAX, BUDGET_MIN } from './budget-limits';
import { BUDGET_MAX, BUDGET_MIN } from './budget-limits';

/**
 * A read-only client for quoting the swap, built per attempt.
 *
 * Through the same endpoint list the rest of the browser uses, rather
 * than viem's chain default: one shared endpoint is what rate-limited a
 * mainnet hire into failing, and a quote that cannot be fetched reads to
 * the buyer as "no route to buy $U" — a false statement about the chain.
 */
function readClient(chainId: number) {
  const chain = chainId === 56 ? bsc : bscTestnet;
  return createPublicClient({
    chain,
    transport: fallback(
      browserRpcUrls(chainId, chain.rpcUrls.default.http[0]).map((url) => http(url)),
    ),
  });
}

/** Whether a signed price is in $U, the escrow's default token on this chain. */
function isDollarU(chainId: number, currency: string): boolean {
  return defaultHireToken(chainId)?.address.toLowerCase() === currency.toLowerCase();
}

/**
 * The hire, as one state machine.
 *
 * Everything that used to live in a 1,540-line panel: the form state, the
 * two signing paths, the swap sub-stage, the seller notification, the error
 * recovery and the receipt refresh. The screens that render it are thin.
 *
 * The transaction code is unchanged from the panel it came from. What moved
 * is where it lives, not what it does.
 */
/**
 * The seller's signed quote for the brief about to be funded.
 *
 * Only when the agent itself is the on-chain provider. Where Pokter's seller
 * carries the brief the agent never reads the job, so there is nothing for a
 * quote to be checked against.
 *
 * Negotiated here rather than reused from the catalogue: the seller signs
 * over the request as well as the response, so a quote taken for an earlier
 * draft does not cover the job this is about to create, and the window is
 * fifteen minutes.
 */
/** What the quote route says about a currency preference: asked for, and whether the agent signed in it. */
export interface QuotePreference {
  asked: { token: string; symbol: string | null };
  honoured: boolean | null;
  note: string | null;
}

async function negotiateForHire(
  chainId: number,
  tokenId: string,
  task: string,
  category: string,
  /* The buyer's preferred currency on the escrow chain, sent beside the brief; null to let the agent choose. */
  preference: { escrowChainId: number; token: string | null } | null = null,
): Promise<PokterJobQuote & { priceU: number; signer: string | null; intent: Omit<PurchaseIntent, 'provider'>; request: SkillRequestPreview; preference: QuotePreference | null; criteriaBinding: AcceptanceSpec['binding'] | null }> {
  const response = await fetch('/api/hire/quote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chainId, tokenId, task, category, ...(preference?.token ? { escrowChainId: preference.escrowChainId, preferredToken: preference.token } : {}) }),
  });
  const payload = (await response.json().catch(() => null)) as
    | { quote?: Record<string, unknown>; error?: string; escrowChainId?: number; task?: string; layer?: FailureLayer; code?: string; retryable?: boolean; request?: SkillRequestPreview; preference?: QuotePreference | null; binding?: AcceptanceSpec['binding'] | null }
    | null;
  if (!response.ok || !payload?.quote) {
    // The route says which layer refused: the brief, the seller, the protocol or the network.
    throw new HireFailure(
      payload?.error ?? 'The agent did not return a signed quote for this brief.',
      payload?.layer ?? (response.status === 400 ? 'input' : response.status >= 500 ? 'network' : 'seller'),
      payload?.code,
      payload?.retryable ?? response.status >= 500,
    );
  }
  const q = payload.quote as {
    negotiationHash: string;
    providerSignature: string;
    priceRaw: string;
    priceU: number;
    expiresAt: string | null;
    domain: { chainId: number; verifyingContract: string } | null;
    anchor?: Record<string, unknown> | null;
    currency: string;
    /** The registered wallet the route checked the signature against: the one the job must pay. */
    signer?: string;
  };
  const expiresAt = q.expiresAt ? Math.floor(Date.parse(q.expiresAt) / 1000) : undefined;
  /*
   * What Pokter will ask beyond the brief, as the route resolved it.
   *
   * Carried on the quote rather than held separately, so it is invalidated
   * with the quote the moment the brief changes: `reviewQuote` only returns
   * a quote taken for the task as written. A subject shown for a brief the
   * buyer has since edited would be the wrong subject.
   */
  const request: SkillRequestPreview = payload.request ?? { skill: null, subject: null };
  /* The envelope records the expiry in epoch seconds, as the seller sent it. */
  return {
    request,
    criteriaBinding: payload.binding?.kind === 'signed-terms' || payload.binding?.kind === 'pokter-asserted' ? payload.binding : null,
    /* Whether the agent signed in the currency asked for; the price is the agent's either way. */
    preference: payload.preference ?? null,
    negotiationHash: q.negotiationHash,
    providerSignature: q.providerSignature,
    signer: typeof q.signer === 'string' ? q.signer : null,
    anchor: q.anchor ?? undefined,
    priceRaw: q.priceRaw,
    priceU: q.priceU,
    expiresAt,
    // The terms as signed, kept whole: the escrow the route chose for this
    // currency, not the one the page was opened for (see purchase-intent).
    intent: {
      task: payload.task ?? task,
      amountRaw: q.priceRaw,
      currency: q.currency as `0x${string}`,
      chainId: payload.escrowChainId ?? q.domain?.chainId ?? Number.NaN,
      verifyingContract: (q.domain?.verifyingContract as `0x${string}` | undefined) ?? null,
      expiresAt: expiresAt ?? null,
      negotiationHash: q.negotiationHash,
    },
    domain: q.domain
      ? {
          chainId: q.domain.chainId,
          verifyingContract: q.domain.verifyingContract as `0x${string}`,
        }
      : undefined,
  };
}

/**
 * Whether the brief can be turned into a request, where there is no quote
 * to carry the answer.
 *
 * A hire whose provider is Pokter's seller never asks the agent to sign,
 * so `negotiateForHire` does not run and nothing checked the brief before
 * the escrow was funded. Asked here instead, with the same refusal shape,
 * so the buyer reads the same sentence whichever path they are on.
 */
/**
 * What the agent will be asked, compiled from what the buyer wrote.
 *
 * Asked before any price, because this is the last point at which the
 * request is still the buyer's to change. It reaches no seller: the
 * route reads the agent's card and returns a reading, so editing a brief
 * costs nobody a round trip.
 */
async function compileRequestFor(chainId: number, tokenId: string, task: string, answers: BriefAnswers): Promise<CompiledBrief> {
  const response = await fetch('/api/hire/compile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chainId, tokenId, task, answers }),
  });
  const payload = (await response.json().catch(() => null)) as { brief?: CompiledBrief; error?: string } | null;
  if (!response.ok || !payload?.brief) {
    throw new HireFailure(
      payload?.error ?? 'Pokter could not work out what this agent will be asked.',
      response.status === 400 ? 'input' : 'network',
      undefined,
      response.status >= 500,
    );
  }
  return payload.brief;
}

async function preflightBrief(
  chainId: number,
  tokenId: string,
  task: string,
  agentName: string,
): Promise<{ request: SkillRequestPreview; check: BriefCheck }> {
  const response = await fetch('/api/hire/preflight', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chainId, tokenId, task }),
  });
  const payload = (await response.json().catch(() => null)) as
    | {
        request?: SkillRequestPreview;
        brief?: unknown | null;
        accepted?: { answered: boolean; failure: string | null } | null;
        error?: string;
        layer?: FailureLayer;
        code?: string;
        retryable?: boolean;
      }
    | null;
  if (!response.ok) {
    throw new HireFailure(
      payload?.error ?? 'Pokter could not check this brief against the agent.',
      payload?.layer ?? (response.status === 400 ? 'input' : 'network'),
      payload?.code,
      payload?.retryable ?? response.status >= 500,
    );
  }
  /*
   * Whether the agent was asked, read rather than assumed. The route passes
   * a brief it could not judge, and returning only `request` here made that
   * indistinguishable from one the agent had taken.
   */
  return {
    request: payload?.request ?? { skill: null, subject: null },
    check: checkFromPreflight({ brief: payload?.brief ?? null, accepted: payload?.accepted ?? null }, agentName),
  };
}

export function useHire({
  agent,
  providers,
  signedQuoteU = null,
  suggestedU = null,
  lastSignedU = null,
  riskWarnings = [],
  declaredSkills = [],
  escrowChainId = WALLET_NETWORK.chainId,
  initialTask = null,
  proposalU = null,
  proposal = null,
  initialCurrency = null,
  deliverySeconds = DELIVERY_WINDOW_SECONDS,
}: {
  /**
   * The chosen proposal's money, when the hire comes from one: its token and
   * exact price. The signed quote must be in that token and at most that
   * price, or nothing is funded.
   */
  proposal?: { paymentToken: string | null; priceRaw: string | null } | null;
  /** A currency to ask for, from a link; used only when it is offered on this escrow chain. */
  initialCurrency?: string | null;
  agent: HireAgent;
  providers: ProviderChoice[];
  /**
   * The escrow this hire is funded on, chosen on the server from the agent's
   * signed price (`escrowChainForHire`). Every read and transaction below is
   * on this chain.
   */
  escrowChainId?: number;
  /** A brief to start from (`/hire/…?task=`), e.g. one an assistant composed; the buyer can still edit it. */
  initialTask?: string | null;
  signedQuoteU?: number | null;
  /**
   * What the box opens on when the agent has never signed a price. A median
   * of what this category actually charges, not a quote — see
   * `suggestionsByCategory`. Null falls back to the flat default.
   */
  suggestedU?: number | null;
  /**
   * The newest price this agent signed, even though it has expired.
   *
   * A signed quote lasts fifteen minutes, so almost every quote on a page
   * is expired, and treating that as "no price" set the budget to the
   * 0.1 default. The hire then negotiated a fresh quote, found it above
   * the budget, and refused — the buyer was shown "No signed price; you
   * set it" and then told their number was wrong. The agent's last price
   * is the best estimate of its next one, and is a far better default
   * than a constant.
   */
  lastSignedU?: number | null;
  riskWarnings?: string[];
  /** The price of a proposal chosen on a request, which the budget starts at. */
  proposalU?: number | null;
  /** Time the seller has to deliver: a chosen proposal's own, or the standing window. */
  deliverySeconds?: number;
  /** The agent's own skills, whose examples beat a category guess. */
  declaredSkills?: readonly { id?: string; name: string; kind?: string; description?: string | null; examples: readonly string[] }[];
}) {
  const { wallet } = usePasskeyWallet();
  const signer = usePasskeySigner();
  const active = useActiveWallet(escrowChainId);
  const network = walletNetworkFor(escrowChainId);
  /*
   * The agent's own words first.
   *
   * Category templates assume every agent is one of five kinds of DeFi
   * assistant. An agent in no category got generic wording — which is
   * how Pokter's own evidence agent was hired on mainnet with a brief it
   * had to refuse, while its card published the formats that work.
   * Where the card says how to ask, that wins; where it says nothing,
   * the category templates stand exactly as before.
   */
  const declared = templatesFromSkills(declaredSkills ?? []);
  const taskTemplates = declared.length > 0 ? declared : commissionTaskTemplates(agent.category);
  const briefSource = briefSourceFor(declaredSkills ?? []);
  const previewSkill = (declaredSkills ?? []).find((s) => s.kind === 'preview') ?? null;

  const [providerAddress, setProviderAddress] = useState(
    providers.find((p) => p.reachable && p.automatedDelivery)?.address ??
      providers.find((p) => p.reachable)?.address ??
      providers[0]?.address ??
      '',
  );
  // A brief typed before switching network comes back; a linked one wins.
  const [recalled] = useState(() => (initialTask || typeof window === 'undefined' ? null : recallBrief(agent) ?? readBriefForFullPage(agent)));
  /*
   * The brief starts empty. It opened on the first example, wallet and all,
   * so a buyer met someone else's address in their own brief before they
   * had typed anything. Examples are one tap away, as chips.
   */
  const [selectedTemplate, setSelectedTemplate] = useState<CommissionTaskTemplate['id'] | null>(
    initialTask ? null : ((recalled?.template as CommissionTaskTemplate['id'] | null | undefined) ?? null),
  );
  /*
   * A template in a guided format starts empty: its example's figures are
   * the operator's, shown as placeholders, never funded as the buyer's.
   */
  const startingTask = (template: CommissionTaskTemplate) => (template.recipe ? '' : withWalletPlaceholder(template.task));
  const [task, setTaskState] = useState(initialTask ?? recalled?.task ?? '');
  /*
   * A brief from the link is remembered like a typed one, once, when the
   * form opens. Switching network rebuilds the form without the link
   * (`HireNetworks`), so it recalls this — or the buyer's edit of it, or
   * nothing if they cleared it. Before, the link was passed again on every
   * switch and won, so an edited or cleared link brief came back as the
   * link wrote it.
   */
  const linkRemembered = useRef(false);
  useEffect(() => {
    if (linkRemembered.current || !initialTask) return;
    linkRemembered.current = true;
    rememberBrief(agent, { task: initialTask, template: null, recipe: null, schema: '' });
  }, [agent, initialTask]);
  /** The guided format in use; kept while the brief is edited, like the schema. */
  const [recipeId, setRecipeId] = useState(initialTask ? null : (recalled?.recipe ?? null));
  /*
   * The template the buyer started from: its fields and their types stay
   * fixed while values are edited (see `fieldsWithValues`). Editing the
   * task never changes it; choosing another template does.
   */
  const [schemaSource, setSchemaSource] = useState(recalled?.schema ?? '');
  useEffect(() => {
    clearBriefForFullPage();
    if (recalled) rememberBrief(agent, recalled);
  }, [agent, recalled]);
  const taskSchema = useMemo(() => taskFields(schemaSource), [schemaSource]);
  const [budgetAsked, setBudget] = useState(budgetDefault({ signedU: signedQuoteU, lastSignedU, suggestedU, proposalU }));
  const [riskAccepted, setRiskAccepted] = useState(riskWarnings.length === 0);
  const [screen, setScreen] = useState<HireScreen>('describe');
  /*
   * The signed quote taken when the buyer moves from Describe to Review,
   * so Review can show what this agent accepted for this exact brief, and
   * a refusal arrives while the brief is still being written, not at the
   * wallet. Kept with what it was signed for: a changed brief, provider or
   * network does not reuse it.
   */
  const [preQuote, setPreQuote] = useState<{ quote: Awaited<ReturnType<typeof negotiateForHire>>; binding: HireBinding } | null>(null);
  /*
   * What Pokter will ask, for the brief as written.
   *
   * Separate from `preQuote` because a hire Pokter's seller carries has no
   * quote to hang it on, and the review screen must say the same thing on
   * both paths. Validated the same way: it is only read back while the task
   * and provider it was resolved for are still the ones in the form.
   */
  const [preRequest, setPreRequest] = useState<{ request: SkillRequestPreview; binding: HireBinding } | null>(null);
  /*
   * What the agent said about the request, kept whatever it was.
   *
   * An acceptance, a decline and "nobody could ask" are three different
   * facts, and the review screen has to be able to say which one it has.
   * Bound like the quote, so an edit to the brief, provider or network
   * leaves it describing a request that is no longer the one on screen.
   */
  const [checked, setChecked] = useState<{ check: BriefCheck; binding: HireBinding } | null>(null);
  /*
   * A signed $U price is what is paid: there is no budget to raise or trim to
   * meet it. The budget is the buyer's only where nobody signs a price, and a
   * hire from a proposal keeps the price its poster agreed to.
   */
  const signedDollarU = proposalU === null && preQuote && preQuote.binding.provider === providerAddress && isDollarU(escrowChainId, preQuote.quote.intent.currency) ? preQuote.quote.intent.amountRaw : null;
  const budget = signedDollarU !== null ? budgetForSignedPrice(signedDollarU) : budgetAsked;
  /* The buyer's "this is what I want done", for one request only: any edit to it has to be read and ticked again. */
  const [briefConfirmedFor, setBriefConfirmedFor] = useState<HireBinding | null>(null);
  /* The buyer's choice to fund a brief nobody could check, for one request only. */
  const [overrideFor, setOverrideFor] = useState<HireBinding | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteFailure, setQuoteFailure] = useState<{ message: string; layer: FailureLayer | null } | null>(null);

  /*
   * The compiled request, and the one the buyer signed off on.
   *
   * Two states on purpose. `compiledFor` is the reading of the brief as it
   * stands now and moves with every edit; `approved` is frozen at the
   * moment the buyer confirmed it, and is what the quote is taken for and
   * what gets funded. Holding only the live one would mean the screen could
   * not say what changed since they agreed — and "your price was for a
   * different account" is the sentence this feature exists to be able to
   * say.
   */
  const [compiledFor, setCompiledFor] = useState<{ brief: CompiledBrief; task: string } | null>(null);
  /*
   * The buyer's answers to the compiler's questions, by field key.
   *
   * Held beside the brief rather than written into it. They used to be
   * appended as prose lines and read back out, which only worked for two of
   * the seven field shapes a live card declares — a `text`, `boolean` or
   * `json` field could never be read back, so the question was asked again
   * and the brief grew a duplicate line every time. Keyed by the field they
   * answer, there is nothing to read back and nothing to guess.
   *
   * Dropped with the brief they were given for: an answer to "which
   * account?" on one brief is not an answer on the next one.
   */
  const [answersFor, setAnswersFor] = useState<{ answers: Record<string, string>; task: string } | null>(null);
  const [approved, setApproved] = useState<{ brief: CompiledBrief; payload: string; binding: HireBinding } | null>(null);
  const [compiling, setCompiling] = useState(false);
  const [compileFailure, setCompileFailure] = useState<string | null>(null);

  const [stage, setStage] = useState<'sponsoring' | 'swapping' | 'hiring'>('hiring');
  const [swapQuote, setSwapQuote] = useState<SwapQuote | null>(null);
  const [state, setState] = useState<HireState>('idle');
  /*
   * The currency the buyer asks the agent to price in, before negotiation:
   * a token offered on this escrow chain, defaulting to a chosen proposal's
   * token. Changing it drops any quote taken for the old preference, because
   * that quote is in the old money and is never relabelled.
   */
  const [preferredToken, setPreferredTokenState] = useState<string | null>(
    proposal?.paymentToken ?? offeredTokens(escrowChainId).find((t) => initialCurrency && t.address.toLowerCase() === initialCurrency.toLowerCase())?.address ?? null,
  );
  /*
   * The quote whose currency the buyer agreed to after asking for another
   * one, by its negotiation hash. Bound to that one signed quote: a new
   * quote, or a new request, has to be agreed to again.
   */
  const [currencyConfirmedFor, setCurrencyConfirmedFor] = useState<string | null>(null);
  /*
   * A funding attempt from this wallet that has not resolved: read from the
   * journal on load, set when a hire ends without a definite answer. While it
   * is set nothing new is funded; it is checked against the chain instead.
   */
  const [pendingAttempt, setPendingAttempt] = useState<FundingAttempt | null>(null);
  const recheckInFlight = useRef(false);
  const [reconcileNote, setReconcileNote] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  /* The job an open attempt created and left unfunded, when the chain says so: it can be finished instead of replaced. */
  const [resumableJobId, setResumableJobId] = useState<string | null>(null);
  /*
   * Another device's open attempt for this wallet, from the server: blocking
   * when the chain shows the wallet acted, a warning the buyer may confirm
   * past (once, for that record) when it shows nothing yet.
   */
  const [remoteOpen, setRemoteOpen] = useState<{ attempt: PublicAttempt; blocking: boolean } | null>(null);
  /*
   * The last time the buyer asked for the record again, and what came back,
   * so "Check again" visibly did something even when nothing had changed.
   */
  const [remoteCheck, setRemoteCheck] = useState<{ at: string; result: 'unchanged' | 'changed' | 'unavailable' } | null>(null);
  /*
   * On load, and whenever the wallet or network changes: an attempt this
   * wallet left open (a reload mid-funding, a closed tab, another tab) is
   * picked up and checked against the chain before anything else is funded.
   */
  const journalWallet = active.address ?? wallet?.address ?? null;
  /*
   * Stored payment records for this wallet and network that cannot be read
   * (`UnreadableRecord`). While any stands nothing is funded, and each is
   * checked against the chain, on load and on request.
   */
  const [unreadable, setUnreadable] = useState<UnreadableRecord[]>([]);
  const [unreadableNote, setUnreadableNote] = useState<string | null>(null);
  const [checkingUnreadable, setCheckingUnreadable] = useState(false);
  /* One check at a time in this tab, as for `recheckFunding`: two would find the lock held by each other and report another tab. */
  const unreadableCheckInFlight = useRef(false);
  async function checkUnreadable(owner: string | null = journalWallet) {
    if (!owner) return;
    const records = coordinator.unresolved(owner, escrowChainId);
    setUnreadable(records);
    if (records.length === 0 || unreadableCheckInFlight.current) return;
    unreadableCheckInFlight.current = true;
    setCheckingUnreadable(true);
    try {
      const notes: string[] = [];
      for (const record of records) {
        const reader = attemptReader(escrowChainId, owner as `0x${string}`, (record.salvage.provider ?? NO_ADDRESS) as `0x${string}`);
        const outcome = await coordinator.resolveUnreadable(record, owner, escrowChainId, reader, await reader.chainNow());
        if (outcome.outcome === 'resolved' || outcome.outcome === 'unresolved') notes.push(outcome.detail);
        if (outcome.outcome === 'busy') notes.push('This wallet is funding in another tab or window; check again once it has finished.');
      }
      setUnreadable(coordinator.unresolved(owner, escrowChainId));
      setUnreadableNote(notes.join(' '));
    } catch {
      setUnreadableNote('The chain could not be read just now. Nothing has changed; check again in a moment.');
    } finally {
      unreadableCheckInFlight.current = false;
      setCheckingUnreadable(false);
    }
  }
  useEffect(() => {
    if (!journalWallet) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopting what storage holds, once per wallet and network
    void checkUnreadable(journalWallet);
    /* Read only: this tab does not own it, and may not change it (another tab may be driving it now). */
    const open = coordinator.read(journalWallet, escrowChainId);
    if (!open) return;
    setPendingAttempt(open);
    void recheckFunding(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per wallet and network
  }, [journalWallet, escrowChainId]);
  const [job, setJob] = useState<HiredJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Which layer the last failure came from; only 'wallet' may say the buyer declined. */
  const [errorLayer, setErrorLayer] = useState<FailureLayer | null>(null);
  /** The failure's own code, where the layer alone does not say enough (`explainFailure`). */
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [heldAfterFailure, setHeldAfterFailure] = useState<string | null>(null);
  const [externalStep, setExternalStep] = useState<HireStep | null>(null);
  /** This attempt began with Pokter topping up the fee, which the balance no longer shows once it lands. */
  const [feeTopUp, setFeeTopUp] = useState(false);
  /** Why Pokter did not cover the fee when this page last asked. */
  const [feeRefusal, setFeeRefusal] = useState<string | null>(null);
  const [externalJobId, setExternalJobId] = useState<bigint | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notification, setNotification] = useState<NotificationState>('idle');
  const [notificationDetail, setNotificationDetail] = useState<string | null>(null);

  /*
   * The token the seller's price is in, when it is not $U. Read from the
   * quote under review; `commission` decides again from the quote it funds.
   * A price in a token Pokter does not fund here is carried as the reason,
   * and the hire refuses rather than funding $U instead.
   */
  const quotedToken: { token: PaymentToken | null; error: string | null } = (() => {
    try {
      return { token: nonDefaultHireToken(escrowChainId, preQuote?.quote.intent.currency), error: null };
    } catch (problem) {
      return { token: null, error: (problem as Error).message };
    }
  })();
  const hireToken = quotedToken.token;
  const funding = useWalletFunding(
    active.address ?? wallet?.address ?? null,
    budget,
    escrowChainId,
    hireToken && preQuote ? { address: hireToken.address, requiredRaw: BigInt(preQuote.quote.intent.amountRaw) } : null,
    active.mode !== 'external',
  );
  const sponsored = useGasSponsorship() && escrowChainId === WALLET_NETWORK.chainId;
  const feeByPokter =
    !funding.paymentLow &&
    pokterCoversFee({
      wallet: active.mode === 'passkey' ? 'older' : active.device ? 'device' : 'other',
      sponsored,
      paysInU: !hireToken,
      gasLow: funding.gasLow,
      native: funding.native,
    });

  /*
   * What a short wallet can pay with instead, and the most each would cost,
   * worked out before anything is signed: a swap nobody was told about is a
   * swap that happened to them, and one promised and not possible is worse.
   *
   * Asked only while the wallet is short, so a funded one never waits on
   * PancakeSwap, and keyed on the price so a changed budget is quoted again.
   * A passkey wallet swaps only BNB, and only into $U.
   */
  const payToken = hireToken ?? defaultHireToken(escrowChainId);
  const requiredRaw = hireToken && preQuote ? BigInt(preQuote.quote.intent.amountRaw) : budget > 0 ? parseUnits(String(budget), payToken?.decimals ?? 18) : 0n;
  const shortOfToken = active.mode !== null && Boolean(active.address) && funding.paymentLow && requiredRaw > 0n && payToken !== null && !(active.mode === 'passkey' && hireToken);
  const payWithPlan = useQuery({
    queryKey: ['pay-with', escrowChainId, active.address, active.mode, payToken?.address ?? null, requiredRaw.toString()],
    queryFn: () => planPayWith({
      read: readClient(escrowChainId),
      account: active.address as `0x${string}`,
      payToken: payToken!,
      requiredRaw,
      nativeSymbol: nativeSymbolFor(escrowChainId),
      passkey: active.mode === 'passkey',
    }),
    enabled: shortOfToken,
    staleTime: 20_000,
    refetchInterval: 30_000,
  });
  const [payChoice, setPayChoice] = useState<PaySourceId | null>(null);
  const payOptions = useMemo(() => (shortOfToken ? (payWithPlan.data?.options ?? []) : []).filter((o) => o.affordable), [shortOfToken, payWithPlan.data]);
  const liveOption = chosenPayOption(payOptions, payChoice);
  /*
   * The most the buyer agreed to stays the most that is spent. The cost is
   * worked out again every half minute; a move the agreed amount still covers
   * changes nothing on the page, and one it does not has to be agreed again.
   */
  const [agreedSpend, setAgreedSpend] = useState<AgreedSpend | null>(null);
  const spendAgreed = agreementHolds(agreedSpend, liveOption, requiredRaw);
  const payOption = liveOption && spendAgreed ? { ...liveOption, maxIn: agreedSpend!.maxIn } : liveOption;
  /* What the wallet holds of everything it could pay with, shown beside each choice. */
  const offeredHere = offeredTokens(escrowChainId);
  const heldNow = useQuery({
    queryKey: ['held-tokens', escrowChainId, active.address, offeredHere.map((t) => t.address).join()],
    queryFn: () => readHeld(readClient(escrowChainId), active.address as `0x${string}`, offeredHere),
    enabled: Boolean(active.address),
    staleTime: 20_000,
    refetchInterval: 30_000,
  });
  /** The swap this hire began with, kept for the progress list while it runs. */
  const [payingWith, setPayingWith] = useState<PayOption | null>(null);

  const isConfigFailure = Boolean(
    notificationDetail && /publicly fetchable|NEXT_PUBLIC_APP_URL/i.test(notificationDetail),
  );

  const provider = providers.find((p) => p.address === providerAddress);
  /** This text, for this agent, provider and escrow: what every confirmation, quote and check is bound to. */
  const bindingFor = (text: string): HireBinding => ({ agentChainId: agent.chainId, agentTokenId: agent.tokenId, provider: providerAddress, escrowChainId, task: text });
  const providerCanDeliver = Boolean(provider?.reachable && provider.automatedDelivery);

  /*
   * Funding a job your own wallet would have to deliver.
   *
   * The escrow refuses the submission. Jobs 56981 and 56985 on mainnet
   * were funded this way — the buyer owned the agent — and `submit`
   * reverts 0x15e5dd74 from the rightful provider on a funded job that
   * is still in date, where the same call on a job with distinct parties
   * goes through. The selector is undecoded, so this is what was
   * observed rather than a reading of the contract; what is certain is
   * that two real jobs could not be delivered by anyone, including by
   * hand, and expire for their buyer to reclaim.
   *
   * Pokter knew both addresses before taking the money and said nothing.
   * It costs nothing to refuse: a buyer paying themselves gains nothing
   * either way, and the campaign that brings people here requires hirers
   * independent of the agent's owner, so a self-hire counts for nobody.
   */
  const selfHire = Boolean(
    active.address &&
      providerAddress &&
      active.address.toLowerCase() === providerAddress.toLowerCase(),
  );
  const substituted = Boolean(
    provider && agent.wallet && provider.address.toLowerCase() !== agent.wallet.toLowerCase(),
  );
  const commerceAddresses = correctedErc8183Addresses(escrowChainId);
  const budgetValid = Number.isFinite(budget) && budget >= BUDGET_MIN && budget <= BUDGET_MAX;
  /* What funding would do now, from the quote under review; `commission` plans again from the quote it funds. */
  const plan: CommissionPlan = planCommission({
    escrowChainId,
    walletMode: active.mode === 'passkey' ? 'passkey' : 'external',
    quote: preQuote ? { currency: preQuote.quote.intent.currency, amountRaw: preQuote.quote.intent.amountRaw } : null,
    budgetU: Number.isFinite(budget) && budget > 0 ? budget : 0,
    agentName: agent.name,
  });
  const authority = hireToken && preQuote
    ? commissionAuthority({
        /* Exactly the signed amount, in the signed token. */
        paymentToken: hireToken.address,
        tokenSymbol: hireToken.symbol,
        escrowContract: commerceAddresses.commerce,
        budgetU: Number(formatUnits(BigInt(preQuote.quote.intent.amountRaw), hireToken.decimals)),
      })
    : budgetValid
    ? commissionAuthority({
        paymentToken: commerceAddresses.paymentToken,
        escrowContract: commerceAddresses.commerce,
        budgetU: budget,
      })
    : null;

  /*
   * Whether anything can sign, and if not, why. Worked out here rather than
   * threaded through a context: the screens render the fix beside the reason.
   */
  const locked = active.mode === null;
  const lockReason = !locked
    ? null
    : active.wrongChain
      ? `Switch your wallet to ${chainLabel(escrowChainId)} to fund escrow.`
      : active.passkeyUnsupported
        ? `This hire is funded on ${chainLabel(escrowChainId)}, where the passkey wallet does not act yet. Connect a browser wallet to fund it.`
        : 'Connect a wallet to fund escrow.';

  /*
   * A brief is long enough, or it is one the agent asked for.
   *
   * The ten-character floor stops somebody funding escrow with "hi",
   * which is worth keeping for free text. It also blocked "56/303779" —
   * nine characters, and the exact string Pokter now offers because the
   * agent's own card publishes it as how to ask. The agent that wrote
   * the example is a better judge of whether it is a usable brief than
   * a length rule written for a different kind of agent.
   *
   * Matched against the offered templates rather than a pattern, so this
   * only ever excuses text an agent actually declared.
   */
  const taskReady =
    task.trim().length >= 10 ||
    taskTemplates.some((template) => template.task === task.trim() || startingTask(template) === task.trim());

  const describeValid = task.trim().length > 0 && budgetValid && providerCanDeliver && !selfHire;

  const setTask = (value: string) => {
    setSelectedTemplate(null);
    setTaskState(value);
    setQuoteFailure(null);
    rememberBrief(agent, { task: value, template: null, recipe: recipeId, schema: schemaSource });
  };

  /* A guided field changed: the template's format stays selected. */
  const setTaskKeepingFormat = (value: string) => {
    setTaskState(value);
    setQuoteFailure(null);
    rememberBrief(agent, { task: value, template: selectedTemplate, recipe: recipeId, schema: schemaSource });
  };

  const chooseTemplate = (id: CommissionTaskTemplate['id']) => {
    const template = taskTemplates.find((t) => t.id === id);
    if (!template) return;
    setSelectedTemplate(template.id);
    setTaskState(startingTask(template));
    setSchemaSource(template.task);
    setRecipeId(template.recipe ?? null);
    rememberBrief(agent, { task: startingTask(template), template: template.id, recipe: template.recipe ?? null, schema: template.task });
  };

  const indexFundedJob = async (hired: HiredJob) => {
    /*
     * No longer skipped when the wallet reported no transaction hash.
     * An atomic `wallet_sendCalls` hire often has only a calls id, and
     * returning early here left a funded job off Pokter's public index
     * with nothing but a console warning — which is how a real mainnet
     * job came to be missing from Pokter's own activity figures. The
     * route verifies the job against the chain either way.
     */
    const body = JSON.stringify({
      chainId: hired.chainId,
      jobId: hired.jobId,
      ...(hired.hireTxHash ? { transactionHash: hired.hireTxHash } : {}),
      // Needed when the job carries only the seller's signed quote; the
      // route checks it against the registry before keeping it.
      agentChainId: hired.agentChainId ?? agent.chainId,
      agentTokenId: hired.agentTokenId,
      agentName: hired.agentName,
      providerLabel: hired.providerLabel,
      /*
       * Which prepared request this payment answered, when the owner
       * arrived from one.
       *
       * An assistant can hand its owner an unsigned request and cannot
       * watch them approve it, so without this nothing ever tells Pokter
       * that a prepared request became a job — and `prepare_hire` would go
       * on offering the same purchase. The key rides in the approval link
       * and is reported at the one moment the funding is already being
       * reported. Read from the URL rather than threaded through four
       * components because it is a property of how this page was opened,
       * not of the agent or the brief.
       *
       * The server trusts none of it: it checks the key against this job's
       * own chain, agent, provider, brief and funder before keeping it.
       */
      ...(preparedRequestKey() ? { requestKey: preparedRequestKey() } : {}),
    });
    /*
     * Retried: the server's node can be a block behind the wallet's and
     * read the job as unfunded (409). The funded notice indexes too, so a
     * miss here is recovered either way.
     */
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch('/api/jobs/index', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        if (response.ok) return;
        if (response.status !== 409 && response.status !== 502) {
          const payload = (await response.json()) as { error?: string };
          console.warn(payload.error ?? 'The funded job was not added to the public index.');
          return;
        }
      } catch (caught) {
        // Indexing is a recoverable read-model operation. The chain transaction
        // remains authoritative and a network failure here must never turn a
        // successful hire into a failed hire in the buyer's UI.
        console.warn('The funded job was not added to the public index.', caught);
      }
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  };

  const notifySeller = async (hired: HiredJob) => {
    if (!provider?.automatedDelivery) {
      setNotification('not-applicable');
      setNotificationDetail(
        'Escrow is funded, but this seller has no discoverable delivery endpoint. Delivery was not automatically requested.',
      );
      return;
    }

    setNotification('notifying');
    setNotificationDetail(null);
    try {
      const response = await fetch('/api/notify-funded', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          agentChainId: agent.chainId,
          tokenId: agent.tokenId,
          jobId: hired.jobId,
          escrowChainId: hired.chainId,
          provider: hired.provider,
        }),
      });
      const payload = (await response.json()) as {
        status?: string;
        reason?: string | null;
        error?: string;
        deliverableUrl?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? 'Seller notification failed.');
      if (payload.status === 'accepted') {
        setNotification('accepted');
        setNotificationDetail('The seller verified the funded job and accepted the delivery request.');
        try {
          const current = await getErc8183Job(network, BigInt(hired.jobId));
          const deliverableUrl =
            payload.deliverableUrl ??
            (await getErc8183DeliverableUrl(network, BigInt(hired.jobId)).catch(() => undefined)) ??
            null;
          const updated: HiredJob = {
            ...hired,
            status: current.statusName,
            statusCheckedAt: new Date().toISOString(),
            deliverableUrl,
          };
          setJob(updated);
          { const owner = active.address ?? wallet?.address; if (owner) rememberJob(owner, updated); }
        } catch {
          setNotificationDetail(
            'The seller accepted delivery. Refresh the on-chain status if the submitted receipt does not appear yet.',
          );
        }
      } else {
        setNotification('rejected');
        // The seller's own words: the buyer has no other way to learn why.
        setNotificationDetail(
          `The seller refused the job${payload.reason ? `: “${payload.reason}”` : ' and gave no reason'}. Nothing will be delivered. Your escrow stays safe and can be reclaimed from the job page after the deadline.`,
        );
      }
    } catch (caught) {
      setNotification('failed');
      setNotificationDetail((caught as Error).message);
    }
  };

  /*
   * An agent's example wallet stays the example's until the buyer replaces
   * it or says they mean it; a "0x…" left to fill blocks the quote.
   */
  const [confirmedWallets, setConfirmedWallets] = useState<ReadonlySet<string>>(new Set());
  const exampleCheck = checkExampleWallets(task, taskTemplates.map((t) => t.task), confirmedWallets);
  const confirmExampleWallet = (address: string) => setConfirmedWallets((prior) => new Set([...prior, address.toLowerCase()]));
  const adoptOwnWallet = (example: string) => {
    if (active.address) setTaskKeepingFormat(replaceWallet(task, example, active.address));
  };

  /** Whether the agent itself signs a price for this hire (not Pokter's delivery agent). */
  const needsQuote = provider?.relationship === 'registry-agent';

  /*
   * The compiled reading of the brief as it stands, and the buyer's
   * approval of it, each only while it still describes this hire.
   *
   * Derived rather than cleared on edit, the way `reviewQuote` is: a
   * cleanup that has to be remembered at every call site is a cleanup that
   * gets forgotten at one of them, and the one that gets forgotten here
   * would leave a confirmed payload bound to a brief the buyer has since
   * rewritten.
   */
  const compiled = compiledFor && compiledFor.task === task ? compiledFor.brief : null;
  const answers = answersFor && answersFor.task === task ? answersFor.answers : {};
  const approvedRequest = approved && covers(approved.binding, bindingFor(task)) ? approved : null;
  /**
   * The text that is quoted, written on chain and delivered.
   *
   * The buyer's approved payload when there is one, and what they typed
   * when there is not. For every contract but `structured` these are the
   * same string — the brief travels verbatim — so this only ever differs
   * where the agent publishes a format and the buyer confirmed the request
   * built in it.
   */
  const outboundTask = approvedRequest?.payload ?? task;
  /**
   * What the buyer agreed to that is no longer what would be sent.
   *
   * Named, not counted. A buyer told "your quote is stale" has to go and
   * find out why; a buyer told "account to report on changed" already knows.
   */
  const requestChanged = approved && compiled ? materialBriefChange(approved.brief, compiled) : [];

  /**
   * Compile the brief into the request the agent will read. Null with
   * `compileFailure` set.
   *
   * `text` is passed explicitly where the caller has just changed the brief,
   * because the state it set is not readable in the same tick — reading
   * `task` from the closure compiled the brief as it was *before* the
   * answer, and stored the result under the old text, so the screen
   * immediately disowned it.
   */
  const compileRequest = async (text: string = task, given: Record<string, string> = answers): Promise<CompiledBrief | null> => {
    setCompileFailure(null);
    setCompiling(true);
    try {
      const brief = await compileRequestFor(agent.chainId, agent.tokenId, text, given);
      setCompiledFor({ brief, task: text });
      setAnswersFor({ answers: given, task: text });
      return brief;
    } catch (caught) {
      setCompiledFor(null);
      setCompileFailure((caught as Error).message);
      return null;
    } finally {
      setCompiling(false);
    }
  };

  /**
   * Answer one of the questions the compiler asked.
   *
   * The value is recorded against the field it answers and the request is
   * compiled again with it. Nothing is written into the brief: the buyer's
   * own words stay their own words, and the answer is visible where it
   * matters — in the payload and in the summary rows, which are what the
   * agent receives and what goes on chain.
   */
  const answerMissingInput = async (missing: MissingInput, answer: string): Promise<CompiledBrief | null> => {
    const next = { ...answers, [missing.key]: answer.trim() };
    setAnswersFor({ answers: next, task });
    return compileRequest(task, next);
  };

  /**
   * Bind the compiled request: this payload, for this provider, on this
   * escrow. Returns the payload it bound, or null when there was none.
   *
   * This fixes what is priced. It is not the buyer's agreement to it: that is
   * `briefConfirmed`, their own tick, and nothing is funded without both.
   *
   * Returned rather than only stored, because the caller asks for a price in
   * the same tick and `approved` is not readable until the next render. It
   * was not returned at first, and the consequence was the whole feature
   * quietly not working: the buyer answered "which account?", confirmed, and
   * the quote was taken for the brief as it stood *before* the answer.
   * Brinkwatch declined it with "The brief names no wallet address" — the
   * agent refusing a brief the buyer had already fixed. It failed safe and
   * it failed completely.
   */
  const approveRequest = (brief: CompiledBrief | null = compiled): string | null => {
    if (!brief?.payload) return null;
    setApproved({ brief, payload: brief.payload, binding: bindingFor(task) });
    /*
     * A new approval cannot inherit the old one's price. The quote is signed
     * over the payload, so a price taken for the request the buyer has just
     * replaced governs work nobody is buying.
     */
    setPreQuote(null);
    setPreRequest(null);
    /* Confirming again asks the agent again, and the buyer decides again. */
    setChecked(null);
    setOverrideFor(null);
    return brief.payload;
  };


  /**
   * Ask the agent to sign a quote for the brief as written. True when the
   * buyer can go on to Review: either the agent accepted, or no quote is
   * needed. False with `quoteFailure` set, and the brief left as it was.
   */
  const prepareQuote = async (text: string = outboundTask, token: string | null = preferredToken): Promise<boolean> => {
    setQuoteFailure(null);
    setQuoting(true);
    try {
      /*
       * Quoted for the payload the buyer approved, not for what they typed.
       *
       * The seller signs over the task text, so the signature has to cover
       * the string that will be delivered. Where the agent publishes a
       * format, that string is the compiled request and not the prose it
       * was compiled from — quoting the prose would hand the buyer a
       * signature for a brief the courier never sends.
       */
      const sending = text;
      const binding = bindingFor(sending);
      if (needsQuote) {
        const quote = await negotiateForHire(agent.chainId, agent.tokenId, sending, agent.category, { escrowChainId, token });
        setPreQuote({ quote, binding });
        /*
         * A hire from a proposal funds the proposal's price, which its
         * owner signed and the poster agreed to when choosing it. It used
         * to follow a lower fresh price down, which undid an owner asking
         * more than the agent's standing price for a request worth more
         * (`proposal-price.ts`). A higher fresh price still stops the hire.
         */
        setPreRequest({ request: quote.request, binding });
        setChecked({ check: { state: 'accepted', by: 'signed-quote' }, binding });
      } else {
        /*
         * No quote on this path, so the brief is checked on its own. Before
         * Review rather than at funding, because this is the last screen
         * where the brief can still be edited.
         */
        const { request, check } = await preflightBrief(agent.chainId, agent.tokenId, sending, agent.name);
        setPreRequest({ request, binding });
        setChecked({ check, binding });
      }
      return true;
    } catch (caught) {
      setPreQuote(null);
      setPreRequest(null);
      const failure = caught instanceof HireFailure ? caught : null;
      /* A decline is kept as a decline; a missing input is the brief's to fix, not a verdict. */
      const outcome = checkFromFailure({ message: (caught as Error).message, code: failure?.code ?? null });
      setChecked(outcome ? { check: outcome, binding: bindingFor(text) } : null);
      setQuoteFailure({
        message:
          (caught as Error).message ||
          (needsQuote
            ? 'The agent did not return a signed quote for this brief.'
            : 'Pokter could not check this brief against the agent.'),
        layer: failure?.layer ?? null,
      });
      return false;
    } finally {
      setQuoting(false);
    }
  };

  /**
   * From the brief as written to a price for it, in one go: compile it, bind
   * exactly what will be sent, and ask. Stops where the buyer has something to
   * answer, and asks the agent nothing until the request is complete.
   *
   * `token` and `answered` are passed by a caller that has just changed them,
   * because the state it set is not readable in the same tick.
   */
  const askForPrice = async ({ token = preferredToken, answered = null }: { token?: string | null; answered?: CompiledBrief | null } = {}): Promise<boolean> => {
    const brief = answered ?? compiled ?? (await compileRequest());
    if (!brief?.ok) return false;
    const payload = approveRequest(brief);
    return payload !== null && prepareQuote(payload, token);
  };

  /** The early quote, while it still covers this hire: same brief, provider and network, and at least a minute left. */
  const reviewQuote = preQuote && covers(preQuote.binding, bindingFor(outboundTask)) ? preQuote.quote : null;
  /* Cleared by any edit to the brief or the provider, so the review screen
     never describes a request Pokter would no longer make. */
  const reviewRequest = preRequest && covers(preRequest.binding, bindingFor(outboundTask)) ? preRequest.request : null;
  /** What the agent said about the request on screen, or null when it has not been asked about this one. */
  const reviewCheck = checked && covers(checked.binding, bindingFor(outboundTask)) ? checked.check : null;
  const briefConfirmed = covers(briefConfirmedFor, bindingFor(outboundTask));
  const unverifiedOverride = covers(overrideFor, bindingFor(outboundTask));
  const setUnverifiedOverride = (on: boolean) => setOverrideFor(on ? bindingFor(outboundTask) : null);
  /** Why this hire cannot be funded yet; the same answer the button and `commission` give. */
  /*
   * Asked for one currency, signed in another. The agent's price stands, in
   * its own money, and is never converted; it is only funded once the buyer
   * has said to continue in it. Asking for nothing (the agent's default) is
   * never a mismatch.
   */
  const quotedCurrencyMismatch = reviewQuote
    ? currencyMismatch(escrowChainId, preferredToken, { currency: reviewQuote.intent.currency, amountRaw: reviewQuote.intent.amountRaw })
    : null;
  const currencyConfirmed = !quotedCurrencyMismatch || currencyConfirmedFor === reviewQuote?.negotiationHash;
  const fundBlock =
    fundingBlock({
      compiled,
      confirmed: Boolean(approvedRequest) && briefConfirmed,
      changed: requestChanged,
      check: reviewCheck,
      overridden: unverifiedOverride,
      agentName: agent.name,
    }) ??
    (quotedCurrencyMismatch && !currencyConfirmed
      ? {
          code: 'currency-not-confirmed',
          message: `You requested ${quotedCurrencyMismatch.requested}; the agent quoted ${quotedCurrencyMismatch.quoted}. Continue with ${quotedCurrencyMismatch.quoted}, or go back and ask again.`,
        }
      : null);
  const quoteLive = (quote: Awaited<ReturnType<typeof negotiateForHire>> | null) => Boolean(quote && (!quote.expiresAt || quote.expiresAt * 1000 > Date.now() + 60_000));

  const commission = async () => {
    setState('hiring');
    setStage('hiring');
    setSwapQuote(null);
    setError(null);
    setErrorLayer(null);
    setErrorCode(null);
    setHeldAfterFailure(null);
    setExternalStep(null);
    setFeeTopUp(Boolean(active.device) && feeByPokter);
    setFeeRefusal(null);
    setRevoked(false);
    /* What was said of an earlier attempt is not about this one. */
    setReconcileNote(null);
    setPayingWith(payOption);
    /* What a swap bought for this hire, in words, once it is in the wallet. */
    let acquired: string | null = null;
    /*
     * Run one funding attempt as its owner: refused while another tab funds
     * from this wallet or an earlier attempt is open; an unclear ending is
     * kept as pending (and thrown as `PendingFunding`), never closed.
     */
    const fundOwned = async <T,>(walletAddress: string, init: Omit<BeginInput, 'wallet' | 'chainId' | 'startedAt'>, drive: (session: AttemptSession) => Promise<T>): Promise<T> => {
      /*
       * Other devices first. A record with chain evidence blocks; one without
       * is shown and needs the buyer's confirmation for that record. A server
       * that cannot be asked does not block: this browser's own journal and
       * lock still apply.
       */
      const remoteNow = await fetchOpenAttempt(walletAddress, escrowChainId);
      const ownRecord = coordinator.read(walletAddress, escrowChainId);
      if (remoteNow !== 'unavailable') {
        const decision = remoteDecision(remoteNow, ownRecord?.remotePublicId ?? null);
        if (decision === 'block' && remoteNow) {
          setRemoteOpen({ attempt: remoteNow, blocking: true });
          throw new HireFailure('Another hire from this wallet is being funded, and the chain shows it acted. Nothing was sent from this page. Finish or resolve that one first; Pokter checks the chain for it.', 'attempt', 'funding-pending-elsewhere');
        }
        if (decision === 'warn' && remoteNow && acknowledgedAttempt(walletAddress, escrowChainId) !== remoteNow.publicId) {
          setRemoteOpen({ attempt: remoteNow, blocking: false });
          throw new HireFailure('Another hire from this wallet was started and not finished, and Pokter has no transaction from it on record. Nothing was sent from this page.', 'attempt', 'remote-attempt-warning');
        }
      }
      setRemoteOpen(null);
      const result = await coordinator.run({ ...init, wallet: walletAddress, chainId: escrowChainId, startedAt: new Date().toISOString() }, async (localSession) => {
        /* Mirrored to the server for other devices; a refusal there (another device began first) stops before any prompt. */
        const remote = remoteAttempt(walletAddress, escrowChainId, localSession.attemptId);
        const begun = await remote.begin({ provider: init.provider, description: init.description, token: init.token, amountRaw: init.amountRaw, predictedJobId: init.predictedJobId, fundableUntil: init.fundableUntil ?? null });
        if (!begun.ok) {
          localSession.close();
          if (begun.open) setRemoteOpen({ attempt: begun.open, blocking: begun.open.verified });
          throw new HireFailure('Another hire from this wallet began funding a moment ago. Nothing was sent from this page.', 'attempt', 'funding-pending-elsewhere');
        }
        if (begun.publicId) localSession.note({ remotePublicId: begun.publicId });
        /*
         * Whether this session itself handed anything to the chain. Set before
         * the journal is written, so a write that fails (ownership lost after
         * the wallet already returned a hash) still counts what was sent.
         */
        let sentByThisSession = false;
        const session: AttemptSession = {
          attemptId: localSession.attemptId,
          note(patch) {
            if (patch.txHash || patch.callsId || patch.jobId) sentByThisSession = true;
            const next = localSession.note(patch);
            remote.update({
              ...(patch.txHash ? { txHashes: next.txHashes } : {}),
              ...(patch.jobId ? { jobId: patch.jobId } : {}),
              ...(patch.predictedJobId ? { predictedJobId: patch.predictedJobId } : {}),
              ...(patch.callsId ? { callsId: patch.callsId } : {}),
              ...(patch.fundableUntil !== undefined ? { fundableUntil: patch.fundableUntil } : {}),
            });
            return next;
          },
          beforePrompt(step) {
            const next = localSession.beforePrompt(step);
            remote.update({ prompt: step });
            return next;
          },
          close() {
            localSession.close();
            remote.close('funded');
          },
          leavePending() {
            return localSession.leavePending();
          },
        };
        try {
          return await drive(session);
        } catch (caught) {
          const current = coordinator.read(walletAddress, escrowChainId);
          const mine = current?.attemptId === session.attemptId;
          /* From this session's own record of what it sent, never from whether the journal is still ours. */
          const sentNothing = !sentByThisSession && (!mine || (current!.txHashes.length === 0 && current!.callsId === null && current!.jobId === null));
          /*
           * Nothing was handed to the chain and no prompt that moves escrow
           * money (fund, batch) was outstanding: whatever failed — a refusal
           * in the wallet, or an error before it was asked, such as a swap
           * quote — cannot have paid. Closed, and the real error is shown
           * rather than hidden behind a reconciliation that finds nothing.
           * A fund or batch prompt stays pending: it may still be approved,
           * unless the wallet itself says nothing went out.
           */
          if (sentNothing && (caught instanceof AttemptOwnershipLost || caught instanceof DeadlineNotRecorded || isWalletRejection(caught) || nothingWasSent(caught) || !promptMovesMoney(current?.prompt))) {
            localSession.close();
            remote.close('nothing-sent');
            throw caught;
          }
          throw new PendingFunding(session.leavePending(), caught);
        }
      });
      if (!result.ok && result.reason === 'unreadable-record') {
        setUnreadable(result.records);
        throw new HireFailure(UNREADABLE_REFUSAL, 'attempt', 'funding-unreadable');
      }
      if (!result.ok && result.reason === 'already-funded') {
        throw new HireFailure(`This exact brief and signed quote already funded job ${result.jobId} from this wallet. Nothing was sent from this page; open that job, or ask for a fresh quote to hire again.`, 'attempt', 'already-funded');
      }
      if (!result.ok) {
        const blocking = result.reason === 'open-attempt' ? result.blocking : coordinator.read(walletAddress, escrowChainId);
        if (blocking) setPendingAttempt(blocking);
        throw new HireFailure(
          result.reason === 'in-progress-elsewhere'
            ? 'This wallet is funding a hire in another tab or window. Nothing was sent from this page; finish or close that one first.'
            : 'An earlier funding attempt from this wallet has not resolved yet. Nothing was sent from this page; Pokter is checking the chain for it first.',
          'attempt',
          'funding-pending',
        );
      }
      return result.value;
    };
    try {
      /*
       * An earlier attempt from this wallet that never resolved blocks this
       * one: it may have paid, and a second hire would pay again. Checked
       * against the chain instead of funding anything.
       */
      const walletAddress = active.address ?? wallet?.address ?? null;
      const unreadableNow = walletAddress ? coordinator.unresolved(walletAddress, escrowChainId) : [];
      if (unreadableNow.length > 0) {
        setUnreadable(unreadableNow);
        throw new HireFailure(UNREADABLE_REFUSAL, 'attempt', 'funding-unreadable');
      }
      const open = walletAddress ? coordinator.read(walletAddress, escrowChainId) : null;
      if (open) {
        setPendingAttempt(open);
        void recheckFunding(open);
        throw new HireFailure('An earlier funding attempt from this wallet has not resolved yet. Nothing was sent from this page; Pokter is checking the chain for it first.', 'attempt', 'funding-pending');
      }
      // Guards belong here, not only in the UI: any caller of commission()
      // gets the same refusal before a wallet is touched.
      if (!budgetValid && !(plan.ok && plan.signedAmount)) throw new Error(`The budget must be between ${BUDGET_MIN} and ${BUDGET_MAX} $U.`);
      if (!riskAccepted) throw new Error('Accept the warnings about this agent before funding.');
      if (!task.trim()) throw new Error('Describe the work before funding escrow.');
      if (!providerCanDeliver) {
        throw new Error('Choose a provider that is live on the escrow chain and publishes a delivery endpoint.');
      }
      /*
       * A request the buyer never confirmed, that is missing something it
       * needs, that the agent declined, or that nobody could check, is never
       * funded — the last unless the buyer said, for this request, to fund
       * it anyway. Here rather than only in the UI, because every caller of
       * `commission()` gets the same refusal before a wallet is touched.
       *
       * The confirmation used to be required only where the agent publishes
       * a format, and an unchecked brief passed silently: the agent could
       * not be asked, and the hire went ahead exactly as if it had agreed.
       */
      if (fundBlock) throw new HireFailure(fundBlock.message, fundBlock.code === 'brief-declined' ? 'seller' : 'input', fundBlock.code, false);
      /* The one string this hire is about: quoted, written on chain, delivered. */
      const sending = outboundTask;

      /*
       * Negotiated before the branch, so both signing routes commit the same
       * quote for the same text. A budget under the signed price is refused
       * rather than quietly raised: the amount funded is the buyer's to set.
       */
      let signedQuote: Awaited<ReturnType<typeof negotiateForHire>> | null = null;
      if (provider?.relationship === 'registry-agent') {
        // The quote shown on Review, if it still covers this hire; otherwise a fresh one.
        signedQuote = reviewQuote && quoteLive(reviewQuote) ? reviewQuote : await negotiateForHire(agent.chainId, agent.tokenId, sending, agent.category, { escrowChainId, token: preferredToken });
        /*
         * Price was the only thing compared, and it is not the only thing
         * signed: a replacement can hold the number and change what the
         * work is. See `materialQuoteChange`.
         */
        const changed = reviewQuote && signedQuote !== reviewQuote ? materialQuoteChange(reviewQuote, signedQuote) : null;
        if (reviewQuote && changed) {
          setPreQuote({ quote: signedQuote, binding: bindingFor(sending) });
          throw new HireFailure(
            `${agent.name}'s quote expired and ${changed.what}. Check the terms again before paying.`,
            'terms',
            changed.kind === 'price' ? 'price-changed' : 'terms-changed',
          );
        }
        /*
         * The job pays `providerAddress`, from the page; the quote was
         * checked against the wallet the registry named when it was asked.
         * They are read the same way and agree, unless the agent's wallet
         * changed on chain since this page loaded. Then nothing is funded:
         * a job paying the old wallet against a quote from the new one is
         * one neither side could settle.
         */
        if (signedQuote.signer && signedQuote.signer.toLowerCase() !== providerAddress.toLowerCase()) {
          throw new HireFailure(`${agent.name}'s registered wallet has changed since this page loaded. Nothing was funded. Reload the page to hire it at the wallet it registers now.`, 'seller', 'provider-changed', false);
        }
        /*
         * A USDT price funds exactly what was signed, so the $U budget is not
         * compared with it — it is not used at all. Throws for a token Pokter
         * does not fund here (or USDT with USDT hiring off): refused, never
         * funded in $U instead.
         */
        const signedPlan = planCommission({
          escrowChainId,
          walletMode: active.mode === 'passkey' ? 'passkey' : 'external',
          quote: { currency: signedQuote.intent.currency, amountRaw: signedQuote.intent.amountRaw },
          budgetU: budget,
          agentName: agent.name,
        });
        if (!signedPlan.ok) throw new HireFailure(signedPlan.message, 'payment', signedPlan.code);
        const tokenHire = signedPlan.token;
        /*
         * A hire from a proposal funds that proposal: the signed quote must be
         * in the request's token and at most the proposed price. A quote in
         * other money, or above the price, stops here — it is never converted
         * or trimmed to fit.
         */
        if (proposal?.paymentToken) {
          const sameToken = proposal.paymentToken.toLowerCase() === signedQuote.intent.currency.toLowerCase();
          if (!sameToken) {
            throw new HireFailure(`${agent.name} signed this price in ${signedPlan.symbol}, and the proposal you chose is in another currency. Nothing was sent. Ask for a quote in the proposal's currency, or choose another proposal.`, 'terms', 'proposal-currency');
          }
          if (proposal.priceRaw && BigInt(signedQuote.intent.amountRaw) > BigInt(proposal.priceRaw)) {
            throw new HireFailure(`${agent.name} signed ${signedPlan.amountLabel}, more than the price it proposed on your request. Nothing was sent. Go back to the request and change your choice.`, 'terms', 'proposal-price');
          }
        }
        if (!tokenHire && Number.isFinite(signedQuote.priceU) && budget < signedQuote.priceU) {
          throw new Error(
            `${agent.name} signed a price of ${signedQuote.priceU} $U for this brief and the budget is ${budget} $U. Raise the budget to at least the signed price.`,
          );
        }
        // The signed terms against this hire, before any wallet is asked.
        const funding = correctedErc8183Addresses(escrowChainId);
        const check = checkPurchaseIntent(
          { ...signedQuote.intent, provider: providerAddress as `0x${string}` },
          tokenHire
            ? { provider: providerAddress as string, task: sending, chainId: escrowChainId, commerce: funding.commerce, paymentToken: tokenHire.address, amountRaw: signedQuote.intent.amountRaw }
            : { provider: providerAddress as string, task: sending, chainId: escrowChainId, commerce: funding.commerce, paymentToken: funding.paymentToken },
        );
        if (!check.ok) throw new Error(check.reason);
      } else {
        /*
         * The same question the quote route answers for a registry agent,
         * asked here for the hires it does not cover. In `commission` and
         * not only in `prepareQuote` because any caller of this function
         * gets the same refusal before a wallet is touched — the rule the
         * guards above already follow.
         */
        const request = reviewRequest ?? (await preflightBrief(agent.chainId, agent.tokenId, sending, agent.name)).request;
        setPreRequest({ request, binding: bindingFor(sending) });
      }

      if (active.mode === 'external') {
        if (!active.address) throw new Error('Connect your browser wallet before funding.');

        /* The money and amount this attempt funds, from the same plan the transaction is built from. */
        const fundingPlan = planCommission({
          escrowChainId,
          walletMode: 'external',
          quote: signedQuote ? { currency: signedQuote.intent.currency, amountRaw: signedQuote.intent.amountRaw } : null,
          budgetU: budget,
          agentName: agent.name,
        });
        if (!fundingPlan.ok) throw new HireFailure(fundingPlan.message, 'payment', fundingPlan.code);
        const address = active.address;
        /* Before the attempt opens: this sends nothing from the buyer's wallet. */
        if (active.device && feeByPokter && funding.feeMinimum) {
          setStage('sponsoring');
          setFeeRefusal(await topUpDeviceWallet(address, escrowChainId, funding.feeMinimum));
          setStage('hiring');
          void funding.query.refetch();
        }
        const externalJob = await fundOwned(address, {
          provider: providerAddress as string,
          agent: { chainId: agent.chainId, tokenId: agent.tokenId, name: agent.name },
          task: sending,
          /* Filled in from the first report, before the first prompt. */
          description: '',
          token: fundingPlan.token?.address ?? correctedErc8183Addresses(escrowChainId).paymentToken,
          amountRaw: fundingPlan.amountRaw.toString(),
          predictedJobId: null,
        }, async (session) => {
          const outcome = await hireFromExternalWallet({
            identityChainId: agent.chainId,
            agentTokenId: agent.tokenId,
            agentName: agent.name,
            category: agent.category,
            provider: providerAddress as `0x${string}`,
            providerLabel: provider?.label,
            task: sending,
            quote: signedQuote ?? undefined,
            intent: signedQuote ? { ...signedQuote.intent, provider: providerAddress as `0x${string}` } : undefined,
            budgetU: budget,
            ttlSeconds: deliverySeconds,
            escrowChainId,
            /* What the payment screen showed: the choice, and the most of it that may be spent. */
            payWith: payOption ? { source: payOption.source, maxIn: payOption.maxIn } : undefined,
            /* Every wallet request first proves this tab still owns the attempt. */
            beforePrompt: (step) => {
              session.beforePrompt(step);
            },
            onProgress: ({ step: reached, jobId: reachedId, sentHash, callsId, predictedJobId, description, expiredAt, acquiredRaw }) => {
              if (acquiredRaw && payToken) acquired = `${formatUnits(acquiredRaw, payToken.decimals)} ${displaySymbol(payToken)}`;
              session.note({
                ...(description ? { description } : {}),
                ...(expiredAt !== undefined ? { fundableUntil: Number(expiredAt) } : {}),
                ...(sentHash ? { txHash: sentHash } : {}),
                ...(callsId ? { callsId } : {}),
                ...(predictedJobId !== undefined ? { predictedJobId: predictedJobId.toString() } : {}),
                /* A job id proved by a receipt, not the batch's prediction. */
                ...(reachedId !== undefined && predictedJobId === undefined && reached !== 'creating' ? { jobId: reachedId.toString() } : {}),
              });
              setExternalStep(reached);
              if (reachedId) setExternalJobId(reachedId);
            },
          });
          const at = new Date().toISOString();
          const record: HiredJob = fundedJobRecord({
            id: crypto.randomUUID(),
            jobId: outcome.jobId,
            chainId: escrowChainId,
            agent: { chainId: agent.chainId, tokenId: agent.tokenId, name: agent.name },
            providerLabel: provider?.label,
            provider: providerAddress as `0x${string}`,
            task: sending,
            /* As funded: the signed amount for a token hire, the budget for $U. */
            budgetRaw: outcome.budgetRaw,
            paymentToken: outcome.paymentToken,
            tokenConfirmed: outcome.tokenConfirmed,
            // As written on chain: delivery time plus the escrow's dispute window.
            expiredAt: outcome.expiredAt,
            hireTxHash: outcome.transactionHash,
            at,
          });
          rememberJob(address, record);
          /* Recorded, so the attempt is resolved: funded, and never funded again. Closed while still owned. */
          session.close();
          return record;
        });

        // Not awaited: its retries must not hold up the seller's notice, which indexes too.
        void indexFundedJob(externalJob);
        setJob(externalJob);
        forgetBrief(agent);
        setState('hired');
        await notifySeller(externalJob);
        return;
      }

      if (!wallet || !signer) throw new Error('A passkey wallet is required.');
      /*
       * A $U hire funds through the SDK's `hireErc8183Agent`, which builds a
       * $U job. Another token is funded below with Pokter's own token-aware
       * calls where that path is switched on (`network/hire-paths`).
       * Otherwise it is refused here by name, rather than let a USDT price
       * reach the SDK and become a $U job the seller never priced.
       */
      const passkeyToken = signedQuote ? nonDefaultHireToken(escrowChainId, signedQuote.intent.currency) : null;
      if (passkeyToken && !pathFundsToken('passkey-wallet', passkeyToken)) {
        const symbol = displaySymbol(passkeyToken);
        throw new HireFailure(
          `${agent.name} priced this in ${symbol}, and the passkey wallet funds $U only. Nothing was sent. Connect a browser wallet to fund a ${symbol} hire.`,
          'payment',
          'token-not-supported-by-wallet',
        );
      }
      if (!passkeyActsOn(wallet, escrowChainId)) {
        throw new Error(`This hire is funded on ${chainLabel(escrowChainId)}, where this passkey wallet does not act. Connect a browser wallet to fund it.`);
      }
      /* Everything below is on the hire's own network: a passkey set up on both holds separate balances on each. */
      const NATIVE_SYMBOL = nativeSymbolFor(escrowChainId);
      /* A token hire funds the signed amount, which the plan has already checked; the $U budget is not used. */
      if (!passkeyToken && !budgetValid) throw new Error(`The budget must be between ${BUDGET_MIN} and ${BUDGET_MAX} $U.`);
      if (!task.trim()) throw new Error('Describe the work before funding escrow.');
      const committedTask = encodePokterJobEnvelope({
        identityChainId: agent.chainId,
        agentTokenId: agent.tokenId,
        agentName: agent.name,
        category: agent.category,
        provider: providerAddress as `0x${string}`,
        providerLabel: provider?.label,
        task: sending,
        quote: signedQuote ?? undefined,
      });

      if (passkeyToken && signedQuote) {
        /*
         * The signed token, for exactly the signed amount: the five calls the
         * browser wallet sends (`buildTokenHireCalls`), here as one passkey
         * batch, which lands whole or not at all. No swap, because Pokter
         * swaps only into $U, so a buyer short of the token is told before
         * any prompt. No gas top-up either: the sponsor covers wallets that
         * hold $U for a job.
         */
        const symbol = displaySymbol(passkeyToken);
        const addresses = correctedErc8183Addresses(escrowChainId);
        const token = passkeyToken.address as `0x${string}`;
        const amount = BigInt(signedQuote.intent.amountRaw);
        const read = readClient(escrowChainId);
        await assertEscrowSupportsToken(read as never, addresses.commerce as `0x${string}`, token);
        const held = await walletClient().balances({ wallet: wallet.address, tokens: [token], chainId: escrowChainId });
        const heldRaw = held.tokens?.[0]?.ok ? held.tokens[0].raw : 0n;
        if (heldRaw < amount) {
          throw new HireFailure(
            `${agent.name}'s signed price is ${formatUnits(amount, passkeyToken.decimals)} ${symbol}, and this wallet holds ${formatUnits(heldRaw, passkeyToken.decimals)} ${symbol} on ${chainLabel(escrowChainId)}. Nothing was sent. Send ${symbol} to this wallet on ${chainLabel(escrowChainId)}, then fund the hire.`,
            'payment',
            'insufficient-token',
          );
        }
        if (held.native < PASSKEY_MINIMUM) {
          throw new Error(
            `You need ${NATIVE_SYMBOL} for this action. This wallet holds ${formatEther(held.native)} ${NATIVE_SYMBOL} on ${chainLabel(escrowChainId)}, ` +
              `and funding escrow needs at least ${formatEther(PASSKEY_MINIMUM)} ${NATIVE_SYMBOL} for the network fee.`,
          );
        }
        const tokenDisputeWindow = await readDisputeWindow(escrowChainId).catch(() => null);
        if (tokenDisputeWindow === null) {
          throw new HireFailure('Pokter could not read the escrow’s dispute window, so it cannot know this payment’s deadline. Nothing was sent; try again in a moment.', 'network', 'deadline-unknown', true);
        }
        /* Written by Pokter, as for a browser wallet: delivery time plus the dispute window. */
        const expiredAt = BigInt(Math.floor(Date.now() / 1000) + jobLifetimeSeconds(tokenDisputeWindow, deliverySeconds));
        const counter = await read
          .readContract({ address: addresses.commerce as `0x${string}`, abi: [{ name: 'jobCounter', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const, functionName: 'jobCounter' })
          .catch(() => null);
        if (counter === null) {
          throw new HireFailure('Pokter could not read the escrow’s next job number, which this payment is built around. Nothing was sent; try again in a moment.', 'network', 'counter-unknown', true);
        }
        /*
         * The calls name the job they create. If another job takes that
         * number first, registering and funding it fail and the whole batch
         * reverts: nothing is paid, and the buyer can try again.
         */
        const predictedJobId = counter + 1n;
        const calls = buildTokenHireCalls({
          chainId: escrowChainId,
          addresses: addresses as never,
          jobId: predictedJobId,
          provider: providerAddress as `0x${string}`,
          description: committedTask,
          budget: amount,
          expiredAt,
          token,
        });
        const hired = await fundOwned(wallet.address, {
          provider: providerAddress as string,
          agent: { chainId: agent.chainId, tokenId: agent.tokenId, name: agent.name },
          task: sending,
          description: committedTask,
          token,
          amountRaw: amount.toString(),
          predictedJobId: predictedJobId.toString(),
          fundableUntil: Number(expiredAt),
        }, async (session) => {
          /* One prompt: created, registered, priced, approved and funded together, or none of it. */
          session.beforePrompt('batch');
          const outcome = await walletClient().execute({ wallet: { address: wallet.address }, signer, calls, chainId: escrowChainId });
          assertNotUndone(outcome, 'The payment');
          /*
           * Landed whole, so the predicted job is this one. Read back that it
           * is this wallet's and which token it holds before saying so; an
           * unreadable answer records the job with its token unknown, for the
           * sweep, never as a failed hire that invites a second payment.
           */
          const created = await getErc8183Job(walletNetworkFor(escrowChainId), predictedJobId).catch(() => null);
          if (created && created.client.toLowerCase() !== wallet.address.toLowerCase()) {
            throw new Error(`The escrow's job ${predictedJobId} belongs to another wallet. Pokter is checking the chain for this payment.`);
          }
          const tokenConfirmed = (await confirmJobToken(read as never, addresses.commerce as `0x${string}`, predictedJobId, token)) === 'confirmed';
          const record = fundedJobRecord({
            id: crypto.randomUUID(),
            jobId: predictedJobId,
            chainId: escrowChainId,
            agent: { chainId: agent.chainId, tokenId: agent.tokenId, name: agent.name },
            providerLabel: provider?.label,
            provider: providerAddress as `0x${string}`,
            task: sending,
            budgetRaw: amount,
            paymentToken: token,
            tokenConfirmed,
            expiredAt,
            hireTxHash: (outcome as { transactionHash?: `0x${string}` }).transactionHash ?? null,
            at: new Date().toISOString(),
          });
          rememberJob(wallet.address, record);
          session.close();
          return record;
        });
        // Not awaited: its retries must not hold up the seller's notice, which indexes too.
        void indexFundedJob(hired);
        setJob(hired);
        forgetBrief(agent);
        setState('hired');
        await notifySeller(hired);
        return;
      }

      const budgetRaw = parseUnits(String(budget), 18);
      const { paymentToken } = correctedErc8183Addresses(escrowChainId);
      const balances = await walletClient().balances({ wallet: wallet.address, tokens: [paymentToken], chainId: escrowChainId });
      const paymentBalance = balances.tokens?.[0];
      const held = paymentBalance?.ok ? paymentBalance.raw : 0n;

      /*
       * The one step that was not a signature. If the wallet cannot pay the
       * network fee, Pokter covers it before asking the passkey to sign, so
       * the buyer sees one prompt. When sponsorship is refused, the message
       * says what it used to say: how much BNB this wallet holds and needs.
       */
      /*
       * Pokter tops up gas on the build's network only (the sponsor runs on
       * the server's ALTANA_NETWORK, which WALLET_NETWORK mirrors). On any
       * other network the wallet pays its own fee.
       */
      if (balances.native < PASSKEY_MINIMUM && held >= budgetRaw && escrowChainId === WALLET_NETWORK.chainId) {
        setStage('sponsoring');
        try {
          await ensureGas(wallet.address, PASSKEY_MINIMUM, balances.native);
          balances.native = PASSKEY_MINIMUM;
        } catch (refusal) {
          throw new Error(
            `${refusal instanceof SponsorshipRefused ? `${refusal.message} ` : ''}` +
              `This wallet holds ${formatEther(balances.native)} ${NATIVE_SYMBOL} and funding ` +
              `escrow needs at least ${formatEther(PASSKEY_MINIMUM)} ${NATIVE_SYMBOL} for the network fee.`,
          );
        } finally {
          setStage('hiring');
        }
      } else if (balances.native < PASSKEY_MINIMUM) {
        throw new Error(
          `You need ${NATIVE_SYMBOL} for this action. This wallet holds ` +
            `${formatEther(balances.native)} ${NATIVE_SYMBOL} and funding ` +
            `escrow needs at least ${formatEther(PASSKEY_MINIMUM)} ` +
            `${NATIVE_SYMBOL} for the network fee.`,
        );
      }

      if (held < budgetRaw) {
        /*
         * Acquire exactly the shortfall, then hire. Two transactions, not one
         * (POK-018): the SDK's hire batch takes no extra calls. A failure
         * after the swap leaves the user holding the $U they needed, and the
         * error says so.
         */
        setStage('swapping');
        const shortfall = budgetRaw - held;
        const found = await quoteBnbForPaymentToken(readClient(escrowChainId), paymentToken, shortfall);
        /* Held to the most the page said this would cost, as a browser wallet's swap is. */
        if (found && payOption && found.amountIn > payOption.maxIn) throw new Error('SWAP_PRICE_MOVED');
        const quote = found && payOption && found.amountInMaximum > payOption.maxIn ? { ...found, amountInMaximum: payOption.maxIn } : found;
        if (!quote) {
          /*
           * No pool, not a transient failure. "Fund the wallet directly"
           * is true and useless without saying where from, and on
           * testnet the tokens are free — the faucet that hands out both
           * is already known to this codebase.
           */
          throw new Error(
            FAUCETS?.paymentTokenBot
              ? `There is no pool to buy $U from on this network, so the hire cannot swap for you. Test $U is free: message ${FAUCETS.paymentTokenBot.handle} with "${FAUCETS.paymentTokenBot.ask.replace('ADDRESS', wallet.address)}".`
              : `There is no pool to buy $U from on this network. Fund the wallet with at least ${budget} $U directly.`,
          );
        }
        if (balances.native < quote.amountInMaximum + PASSKEY_MINIMUM) {
          throw new Error(
            `Swapping for ${formatUnits(shortfall, 18)} $U needs about ` +
              `${formatEther(quote.amountInMaximum)} ${NATIVE_SYMBOL} plus gas, ` +
              `and this wallet holds ${formatEther(balances.native)}.`,
          );
        }

        setSwapQuote(quote);
        const swapped = await walletClient().execute({
          wallet: { address: wallet.address },
          signer,
          calls: buildSwapCalls(quote, paymentToken, wallet.address),
          chainId: escrowChainId,
        });
        assertNotUndone(swapped, 'The swap');
        acquired = `${formatUnits(shortfall, 18)} $U`;
        setStage('hiring');
      }

      /*
       * The passkey hire is one SDK call; the job id is predicted from the
       * counter and journaled first, so an answer lost in the relay is found
       * on chain by the same reconciliation as a browser-wallet hire.
       */
      const passkeyCounter = await readClient(escrowChainId)
        .readContract({ address: correctedErc8183Addresses(escrowChainId).commerce as `0x${string}`, abi: [{ name: 'jobCounter', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }] as const, functionName: 'jobCounter' })
        .catch(() => null);
      /*
       * The SDK sets the job's expiry itself: its clock, plus the policy's
       * dispute window, plus `deadlineSeconds`. Without the window the
       * deadline cannot be bounded, so the hire stops here, before any prompt.
       */
      const disputeWindow = await readDisputeWindow(escrowChainId).catch(() => null);
      if (disputeWindow === null) {
        throw new HireFailure('Pokter could not read the escrow’s dispute window, so it cannot know this payment’s deadline. Nothing was sent; try again in a moment.', 'network', 'deadline-unknown', true);
      }
      /* An upper bound on the SDK's expiry, taken again just before its call (below). */
      const passkeyDeadline = () => Math.floor(Date.now() / 1000) + disputeWindow + deliverySeconds + PASSKEY_EXPIRY_MARGIN_SECONDS;
      const fundableUntil = passkeyDeadline();
      const hired = await fundOwned(wallet.address, {
        provider: providerAddress as string,
        agent: { chainId: agent.chainId, tokenId: agent.tokenId, name: agent.name },
        task: sending,
        description: committedTask,
        token: paymentToken,
        amountRaw: budgetRaw.toString(),
        predictedJobId: passkeyCounter === null ? null : (passkeyCounter + 1n).toString(),
        fundableUntil,
      }, async (session) => {
        /*
         * The SDK computes its expiry from its own clock a few seconds after
         * this, within the margin, so this bound is never earlier than the
         * deadline actually encoded.
         */
        session.note({ fundableUntil: passkeyDeadline() });
        /* One prompt, which creates and funds. */
        session.beforePrompt('batch');
        const outcome = await hireErc8183Agent(
          { address: wallet.address },
          signer,
          { provider: providerAddress as `0x${string}`, task: committedTask, budget: budgetRaw, deadlineSeconds: deliverySeconds },
          { network: walletNetworkFor(escrowChainId) },
        );
        assertNotUndone(outcome, 'The payment');
        const now = new Date().toISOString();
        const record: HiredJob = {
          id: crypto.randomUUID(),
          jobId: outcome.jobId.toString(),
          chainId: escrowChainId,
          isTestnet: escrowChainId === 97,
          agentChainId: agent.chainId,
          agentTokenId: agent.tokenId,
          agentName: agent.name,
          providerLabel: provider?.label,
          provider: outcome.provider,
          task: sending,
          budgetRaw: outcome.budget.toString(),
          /* `hireErc8183Agent` encodes `createJob`, which binds the job to the escrow default. */
          paymentToken: correctedErc8183Addresses(escrowChainId).paymentToken as `0x${string}`,
          expiredAt: new Date(Number(outcome.expiredAt) * 1000).toISOString(),
          hiredAt: now,
          hireTxHash: outcome.transactionHash ?? null,
          status: 'FUNDED',
          statusCheckedAt: now,
          deliverableUrl: null,
          settleTxHash: null,
        };
        rememberJob(wallet.address, record);
        session.close();
        return record;
      });
      // Not awaited: its retries must not hold up the seller's notice, which indexes too.
      void indexFundedJob(hired);
      setJob(hired);
      forgetBrief(agent);
      setState('hired');
      await notifySeller(hired);
    } catch (caught) {
      /*
       * An attempt that reached the wallet ends one of two ways. Refused in
       * the wallet before anything was handed back: nothing was sent, so it is
       * closed and the buyer may try again. Anything else — a timeout, a
       * receipt that never came, a lost reply — may have paid: it stays open
       * as pending reconciliation, is checked against the chain, and blocks a
       * new hire. It is never shown as a failure to retry.
       */
      if (caught instanceof PendingFunding) {
        setPendingAttempt(caught.attempt);
        setReconcileNote(`The funding did not report a clear result (${caught.cause instanceof Error ? caught.cause.message.split('\n')[0].slice(0, 160) : 'no detail'}). It may have gone through. Pokter is checking the chain; nothing new can be funded from this wallet until it does.`);
        setHeldAfterFailure(acquired);
        setState('idle');
        /* After `run` returned, so the lock is free and this tab can settle it like any other. */
        if (caught.attempt) void recheckFunding(caught.attempt);
        return;
      }
      setErrorLayer(caught instanceof HireFailure ? caught.layer : isWalletRejection(caught) ? 'wallet' : null);
      setErrorCode(caught instanceof HireFailure ? caught.code ?? null : null);
      setError(caught instanceof HireFailure ? caught.message : walletActionError(caught, 'Commissioning'));
      setHeldAfterFailure(acquired);
      setState('error');
      /* The balance and the costs on the payment screen are read again: a swap may have landed, or the price moved. */
      void funding.query.refetch();
      if (payOption) void payWithPlan.refetch();
    }
  };

  /**
   * Settle an open attempt from the chain. Funded: the job is adopted —
   * recorded, indexed, the seller told — and the attempt closed; it is never
   * funded again. Not funded: closed, and the buyer may hire. Otherwise it
   * stays pending and keeps new hires from this wallet blocked.
   */
  async function recheckFunding(snapshot: FundingAttempt | null = pendingAttempt) {
    if (!snapshot) return;
    /*
     * One check at a time in this tab. Two overlapping checks (a mount and a
     * click, or a development double render) would find the lock held by each
     * other and report that another tab is funding, when none is.
     */
    if (recheckInFlight.current) return;
    recheckInFlight.current = true;
    setReconciling(true);
    try {
      const reader = attemptReader(snapshot.chainId, snapshot.wallet as `0x${string}`, snapshot.provider as `0x${string}`);
      const verdict = await reconcileAttempt(snapshot, reader);
      setResumableJobId(verdict.outcome === 'not-funded' && verdict.jobId ? verdict.jobId : null);
      const chainNow = await reader.chainNow();
      /*
       * A job this attempt created and never funded, with no funding prompt
       * outstanding, is kept to be finished rather than closed: closing it
       * sent the buyer back to start a second job and left the first behind.
       * They can still choose to start over (`startOver`).
       */
      const finishable = promptMovesMoney(snapshot.prompt) ? null : finishableJob(snapshot, verdict, chainNow);
      if (finishable) {
        setPendingAttempt(snapshot);
        setReconcileNote(`Job ${finishable} was created for this hire and is not funded yet. Finish it here: it carries on from the step where it stopped, and nothing is in escrow yet.`);
        return;
      }
      let adopted: HiredJob | null = null;
      /*
       * Closed only under the cross-tab lock, only if the record is still this
       * snapshot, and "not funded" only when no payment can follow. A funded
       * job is adopted inside that, once, with the deadline the escrow holds.
       */
      const settled = await coordinator.settle(snapshot, verdict, chainNow, async (jobId) => {
        const onchain = await reader.job(BigInt(jobId));
        const bound = await reader.token(BigInt(jobId));
        const at = new Date().toISOString();
        adopted = fundedJobRecord({
          jobId,
          chainId: snapshot.chainId,
          agent: snapshot.agent,
          provider: snapshot.provider as `0x${string}`,
          task: snapshot.task,
          budgetRaw: onchain.budget,
          /* The token the escrow reports, when it answered; unknown otherwise, never the plan's. */
          paymentToken: (bound ?? snapshot.token) as `0x${string}`,
          tokenConfirmed: bound !== null,
          /* The escrow's own deadline: recovery must not make an active job look expired. */
          expiredAt: onchain.expiredAt,
          hireTxHash: (snapshot.txHashes.at(-1) ?? null) as `0x${string}` | null,
          at,
        });
        rememberJob(snapshot.wallet, adopted);
      });
      if (settled === 'closed-funded' && adopted) {
        const job = adopted as HiredJob;
        setPendingAttempt(null);
        setReconcileNote(null);
        void indexFundedJob(job);
        setJob(job);
        setState('hired');
        await notifySeller(job);
        return;
      }
      if (settled === 'closed-mismatch' && adopted) {
        /* Kept, never repaid: the job is recorded with the amount the chain holds and shown as this hire's result. */
        const job = adopted as HiredJob;
        setPendingAttempt(null);
        setResumableJobId(null);
        setReconcileNote(`${'detail' in verdict ? verdict.detail : ''} It is recorded as funded with the amount the escrow holds, and this quote cannot be paid again.`.trim());
        void indexFundedJob(job);
        setJob(job);
        setState('hired');
        return;
      }
      if (settled === 'closed-not-funded') {
        setPendingAttempt(null);
        setReconcileNote(`${verdict.outcome === 'not-funded' ? verdict.detail : ''} Nothing was taken, and nothing from that attempt can still pay. You can fund this hire now.`.trim());
        return;
      }
      if (settled === 'stale') {
        const fresh = coordinator.read(snapshot.wallet, snapshot.chainId);
        setPendingAttempt(fresh);
        setReconcileNote(fresh ? 'That attempt changed while it was being checked. Check again.' : null);
        return;
      }
      setPendingAttempt(snapshot);
      setReconcileNote(
        settled === 'busy'
          ? 'This wallet is funding a hire in another tab or window. Pokter will not start or close anything here until that tab finishes or is closed.'
          : settled === 'kept-may-still-pay'
            ? `${'detail' in verdict ? verdict.detail : ''} A payment request from that attempt may still be open in your wallet and could be approved${snapshot.fundableUntil ? ` until ${new Date(snapshot.fundableUntil * 1000).toLocaleString()}` : ''}. Reject any pending request in your wallet. Nothing new is funded from this wallet before then.`.trim()
            : 'detail' in verdict
              ? verdict.detail
              : 'Not resolved yet.',
      );
    } catch {
      setReconcileNote('The chain could not be read just now. Nothing new can be funded from this wallet until this attempt is resolved; check again shortly.');
    } finally {
      recheckInFlight.current = false;
      setReconciling(false);
    }
  }

  /**
   * Finish an attempt's own unfunded job rather than starting another: the
   * safe way out of a blocked wallet. Taken over under the lock (refused
   * while another tab still drives it), and every prompt proves ownership.
   */
  const resumeFunding = async () => {
    const snapshot = pendingAttempt;
    if (!snapshot || !resumableJobId || active.mode !== 'external' || !active.address) return;
    setState('hiring');
    setError(null);
    try {
      const resumed = await coordinator.resume(snapshot, async (session) => {
        const outcome = await resumeExternalFunding({
          chainId: snapshot.chainId,
          jobId: BigInt(resumableJobId),
          provider: snapshot.provider as `0x${string}`,
          description: snapshot.description,
          budget: BigInt(snapshot.amountRaw),
          token: snapshot.token as `0x${string}`,
          beforePrompt: (step) => {
            session.beforePrompt(step);
          },
          onProgress: ({ step: reached, sentHash, expiredAt }) => {
            if (expiredAt !== undefined) session.note({ fundableUntil: Number(expiredAt) });
            if (sentHash) session.note({ txHash: sentHash });
            setExternalStep(reached);
          },
        });
        const record = fundedJobRecord({
          jobId: outcome.jobId,
          chainId: snapshot.chainId,
          agent: snapshot.agent,
          provider: snapshot.provider as `0x${string}`,
          task: snapshot.task,
          budgetRaw: outcome.budgetRaw,
          paymentToken: outcome.paymentToken,
          tokenConfirmed: outcome.tokenConfirmed,
          expiredAt: outcome.expiredAt,
          hireTxHash: outcome.transactionHash,
          at: new Date().toISOString(),
        });
        rememberJob(snapshot.wallet, record);
        session.close();
        return record;
      });
      if (!resumed.ok) {
        setState('idle');
        setReconcileNote(resumed.reason === 'in-progress-elsewhere' ? 'This wallet is funding in another tab or window; finish there.' : 'That attempt changed; check again.');
        return;
      }
      setPendingAttempt(null);
      setReconcileNote(null);
      setResumableJobId(null);
      void indexFundedJob(resumed.value);
      setJob(resumed.value);
      setState('hired');
      await notifySeller(resumed.value);
    } catch (caught) {
      const left = coordinator.read(snapshot.wallet, snapshot.chainId);
      setPendingAttempt(left);
      setReconcileNote(`Finishing job ${resumableJobId} did not complete (${walletActionError(caught, 'Funding')}). It is still the only job this attempt can pay; check again or finish it later.`);
      setState('idle');
    }
  };

  /**
   * Leave an earlier attempt's unfunded job and fund this hire afresh.
   * Only when nothing from that attempt can still pay: anything else (a
   * funding prompt that may still be approved, a job that turns out funded)
   * goes through the ordinary check instead.
   */
  const startOver = async () => {
    const snapshot = pendingAttempt;
    if (!snapshot || recheckInFlight.current) return;
    recheckInFlight.current = true;
    setReconciling(true);
    let recheck = false;
    try {
      const reader = attemptReader(snapshot.chainId, snapshot.wallet as `0x${string}`, snapshot.provider as `0x${string}`);
      const verdict = await reconcileAttempt(snapshot, reader);
      const settled = verdict.outcome === 'not-funded' ? await coordinator.settle(snapshot, verdict, await reader.chainNow()) : null;
      if (settled === 'closed-not-funded') {
        setPendingAttempt(null);
        setResumableJobId(null);
        setReconcileNote(`${verdict.outcome === 'not-funded' && verdict.jobId ? `Job ${verdict.jobId} is left unfunded, with nothing in escrow.` : 'The earlier attempt is closed, with nothing in escrow.'} You can fund this hire now.`);
      } else {
        recheck = true;
      }
    } catch {
      setReconcileNote('The chain could not be read just now, so the earlier attempt is kept. Check again shortly.');
    } finally {
      recheckInFlight.current = false;
      setReconciling(false);
    }
    if (recheck) await recheckFunding(snapshot);
  };

  const revokeAllowance = async () => {
    if (!active.address) return;
    setRevoking(true);
    try {
      /* The approval of the token this hire used, which for USDT is not the escrow default. */
      await revokeExternalWalletAllowance(active.address as `0x${string}`, escrowChainId, (job?.paymentToken ?? hireToken?.address ?? undefined) as `0x${string}` | undefined);
      setRevoked(true);
    } catch (caught) {
      setError(walletActionError(caught, 'Revoking the approval'));
    } finally {
      setRevoking(false);
    }
  };

  const refresh = async () => {
    if (!job) return;
    setRefreshing(true);
    try {
      const current = await getErc8183Job(network, BigInt(job.jobId));
      const deliverableUrl =
        job.deliverableUrl ??
        (current.statusName === 'SUBMITTED' || current.statusName === 'COMPLETED'
          ? await getErc8183DeliverableUrl(network, BigInt(job.jobId)).catch(() => undefined)
          : undefined) ??
        null;
      const updated: HiredJob = {
        ...job,
        status: current.statusName,
        statusCheckedAt: new Date().toISOString(),
        deliverableUrl,
      };
      setJob(updated);
      { const owner = active.address ?? wallet?.address; if (owner) rememberJob(owner, updated); }
    } catch (caught) {
      setError(walletActionError(caught, 'Status refresh'));
    } finally {
      setRefreshing(false);
    }
  };

  return {
    agent,
    providers,
    exampleCheck,
    confirmExampleWallet,
    adoptOwnWallet,
    needsQuote,
    prepareQuote,
    quoting,
    quoteFailure,
    reviewQuote,
    reviewRequest,
    reviewCheck,
    unverifiedOverride,
    setUnverifiedOverride,
    fundBlock,
    /*
     * The compiler, as the checkout reads it: the live compilation, the
     * approval bound to it, what changed since, and the text that will
     * actually be sent.
     */
    compiled,
    answers,
    compiling,
    compileFailure,
    compileRequest,
    answerMissingInput,
    approveRequest,
    approvedRequest,
    /** The brief was priced once and has been edited since. */
    outdated: approved !== null && approvedRequest === null,
    /** Compile, bind and ask for a price, in one press. */
    askForPrice,
    /** The buyer's own tick that this request is what they want done. */
    briefConfirmed,
    confirmBrief: (on: boolean) => setBriefConfirmedFor(on ? bindingFor(outboundTask) : null),
    requestChanged,
    outboundTask,
    riskWarnings,
    taskTemplates,
    taskReady,
    selectedTemplate,
    taskSchema,
    chooseTemplate,
    task,
    setTask,
    budget,
    /** What funding would do: the token, the exact amount and the wallet path, or why it cannot. */
    plan,
    /** The currency the buyer asks the agent to price in, the tokens offered here, and what the agent did with the ask. */
    preferredToken,
    setPreferredToken: (token: string | null) => {
      setPreferredTokenState(token);
      /* A price already signed in the token now asked for still stands. */
      if (!(token && preQuote && preQuote.quote.intent.currency.toLowerCase() === token.toLowerCase())) setPreQuote(null);
    },
    currencyOptions: offeredTokens(escrowChainId),
    quotePreference: preQuote?.quote.preference ?? null,
    /** The agent signed in another currency than the one asked for, and whether the buyer agreed to continue in it. */
    currencyMismatch: quotedCurrencyMismatch,
    currencyConfirmed,
    confirmQuotedCurrency: () => setCurrencyConfirmedFor(reviewQuote?.negotiationHash ?? null),
    /** Stored payment records that cannot be read, which block funding until the chain resolves them, and what it said last. */
    unreadable,
    unreadableNote,
    checkingUnreadable,
    checkUnreadable: () => checkUnreadable(),
    /** An unresolved funding attempt from this wallet, and what the chain said about it last. */
    pendingAttempt,
    reconcileNote,
    reconciling,
    recheckFunding: () => recheckFunding(),
    /** The unfunded job an open attempt created, finishable from a browser wallet instead of hiring again. */
    resumableJobId: active.mode === 'external' ? resumableJobId : null,
    resumeFunding,
    startOver,
    /** Another device's open attempt for this wallet, and the buyer's confirmation past an unverified one. */
    remoteOpen,
    remoteCheck,
    /*
     * "I've checked; continue": asks for the record again first, and goes on
     * only if it is still the one the buyer checked, unverified and with
     * nothing recorded since. Then the confirmation is kept (it survives a
     * reload) and the warning and its error are cleared, so the page is
     * back at the funding step; `'continue'` tells the caller to fund. A
     * record that changed is shown as it now is and nothing continues.
     */
    acknowledgeRemote: async (): Promise<'continue' | 'changed' | 'unavailable'> => {
      const address = active.address ?? wallet?.address;
      if (!address || !remoteOpen || remoteOpen.blocking) return 'changed';
      const now = await fetchOpenAttempt(address, escrowChainId);
      const at = new Date().toISOString();
      if (now === 'unavailable') {
        setRemoteCheck({ at, result: 'unavailable' });
        return 'unavailable';
      }
      if (now && !attemptUnchanged(remoteOpen.attempt, now)) {
        setRemoteOpen({ attempt: now, blocking: now.verified });
        setRemoteCheck({ at, result: 'changed' });
        return 'changed';
      }
      if (now) acknowledgeAttempt(address, escrowChainId, now.publicId);
      setRemoteOpen(null);
      setRemoteCheck(null);
      setError(null);
      setErrorLayer(null);
      setErrorCode(null);
      setState('idle');
      return 'continue';
    },
    /* A server that cannot be asked keeps the warning: it used to clear it, as if the record had gone. */
    recheckRemote: async () => {
      const address = active.address ?? wallet?.address;
      if (!address || !remoteOpen) return;
      const now = await fetchOpenAttempt(address, escrowChainId);
      const at = new Date().toISOString();
      if (now === 'unavailable') {
        setRemoteCheck({ at, result: 'unavailable' });
        return;
      }
      if (!now) {
        setRemoteOpen(null);
        setRemoteCheck(null);
        if (errorLayer === 'attempt') {
          setError(null);
          setErrorLayer(null);
          setErrorCode(null);
          setState('idle');
        }
        return;
      }
      setRemoteCheck({ at, result: attemptUnchanged(remoteOpen.attempt, now) ? 'unchanged' : 'changed' });
      setRemoteOpen({ attempt: now, blocking: now.verified });
    },
    /** The non-$U token the quoted price is in, or null for $U. */
    hireToken,
    /** Why the quoted price cannot be funded here, when its token is not one Pokter funds. */
    hireTokenError: quotedToken.error,
    /** The token this hire is paid in. */
    payToken,
    /** What a short wallet can pay with, and which is chosen (`hire/pay-with`). */
    payWith: {
      needed: shortOfToken,
      /* Null means the token has just arrived and the balance above is a moment old, so it is still being checked, not uncovered. */
      checking: shortOfToken && !payWithPlan.data && !payWithPlan.isError,
      failed: shortOfToken && !payWithPlan.data && payWithPlan.isError,
      missingRaw: payWithPlan.data?.shortfallRaw ?? null,
      options: payOptions,
      chosen: payOption,
      choose: setPayChoice,
      retry: () => void payWithPlan.refetch(),
      /** The buyer agreed to the most this can cost, and it still covers the swap. */
      agreed: spendAgreed,
      agree: (on: boolean) => setAgreedSpend(on && payOption ? { source: payOption.source, maxIn: payOption.maxIn, requiredRaw } : null),
    },
    /** What the wallet holds of each token it could pay with, or null until read. */
    held: heldNow.data ?? null,
    payingWith,
    setBudget,
    budgetValid,
    riskAccepted,
    setRiskAccepted,
    screen,
    setScreen,
    providerAddress,
    setProviderAddress,
    provider,
    providerCanDeliver,
    selfHire,
    substituted,
    authority,
    describeValid,
    active,
    funding,
    locked,
    lockReason,
    state,
    stage,
    swapQuote,
    job,
    error,
    errorLayer,
    errorCode,
    briefSource,
    previewSkill,
    recipeId,
    setTaskKeepingFormat,
    recipeExample: recipeId ? (taskTemplates.find((t) => t.recipe === recipeId)?.task ?? null) : null,
    heldAfterFailure,
    externalStep,
    externalJobId,
    sponsored,
    feeByPokter,
    feeTopUp,
    feeRefusal,
    revoking,
    revoked,
    refreshing,
    notification,
    notificationDetail,
    isConfigFailure,
    commission,
    revokeAllowance,
    refresh,
    notifySeller,
  };
}

export type Hire = ReturnType<typeof useHire>;
