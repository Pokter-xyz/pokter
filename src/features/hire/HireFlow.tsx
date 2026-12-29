'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { BUDGET_MAX, BUDGET_MIN, useHire, type HireAgent, type ProviderChoice } from '@/lib/hire/useHire';
import { checkoutAction, type CheckoutAction, type CheckoutPart, type CheckoutState } from '@/lib/hire/checkout';
import { payChoices, payingSource, paymentWords } from '@/lib/hire/pay-choices';
import { costLabel, type PayOption, type PaySourceId } from '@/lib/hire/pay-with';
import { paidReceipt } from '@/lib/hire/paid-receipt';
import { externalSteps } from '@/lib/hire/progress-steps';
import { defaultHireToken, displaySymbol, formatAmount, hireTokenAt, requestToken, tokenIdentity } from '@/lib/network/tokens';
import { FAUCETS, chainLabel, explorerBaseFor, shortNetworkLabel } from '@/lib/network/presentation';
import { jobHref } from '@/lib/jobs/href';
import { feeLabel, nativeHeldLabel } from '@/lib/wallet/network-fee';
import { PASSKEY_ACTION_CHAINS, PASSKEY_SETUP_CHAINS, type PasskeyChainId } from '@/lib/wallet/passkey-networks';
import { PASSKEY_TOKEN_HIRES } from '@/lib/network/hire-paths';
import { DEVICE_WALLET_CHAINS, DEVICE_WALLET_ON } from '@/lib/wallet/device/chains';
import { cn } from '@/lib/ui/cn';
import { shortAddress } from '@/lib/ui/format';
import { formatQuotedRaw } from '@/lib/erc8183/pricing';
import { deadlineTerms, deliverySecondsFor, describeSeconds } from '@/lib/erc8183/deadline';
import { serviceModeOf } from '@/lib/hire/service-mode';
import { readDisputeWindow } from '@/lib/wallet/external';
import { useConnect } from '@/shell/wallet/ConnectProvider';
import { Button, LinkButton, Spinner } from '@/ui/Button';
import { Address, Details } from '@/ui/Data';
import { Notice } from '@/ui/Feedback';
import { Checkbox } from '@/ui/Field';
import { Icon } from '@/ui/icons';
import { TaskEditor } from './TaskEditor';
import { CheckoutFrame, Part } from './CheckoutFrame';
import { FullDetails } from './FullDetails';
import { HireNotices } from './HireNotices';
import { Progress, useWaitingOnWallet } from './HireProgress';
import { MoneySteps } from './MoneySteps';
import { PaidHire } from './PaidHire';
import { PayWith } from './PayWith';
import { ProviderChoices } from './ProviderChoices';
import { Receipt, type ReceiptLine } from './Receipt';
import { RequestReview, requestNeedsReading } from './RequestReview';
import { CheckCoverage } from './CheckCoverage';
import { ProofRunCheckPanel } from '@/features/proofrun/CheckPanel';
import { hireAcceptanceSpec } from '@/lib/proofrun/hire-criteria';
import { hireReviewBinding } from '@/lib/proofrun/hire-review';
import { BriefSourceNotice } from './BriefSource';
import { GuidedBrief } from './GuidedBrief';
import { briefIsVerbatim } from '@/lib/hire/brief-compiler';
import { recipeById } from '@/lib/hire/brief-recipes';
import { taskProblems } from '@/lib/hire/task-fields';
import { asksToTransact } from '@/lib/hire/transact-brief';
import { POKTER_TERMS } from '@/lib/erc8183/terms';
import type { ProposalForHire } from '@/lib/briefs/model';
import { ConversionBeacon, recordConversionOnce } from '@/features/conversion/ConversionBeacon';
import { explainFailure } from '@/lib/hire/failure';
import type { AnsweredTask } from '@/lib/agent/answered-tasks';
import { stoppedHireEvent } from '@/lib/conversion/funnel';
import { exampleLabels, withWalletPlaceholder } from '@/lib/hire/example-chips';
import { placeholderIssue } from '@/lib/hire/example-wallet';
import { useLiveSwitchChain } from '@/lib/wallet/use-live-switch-chain';

export interface HireFlowProps {
  /** Rendered inside the sheet over the catalogue: the page chrome is the sheet's. */
  embedded?: boolean;
  agent: HireAgent & { imageUrl: string | null; key: string };
  providers: ProviderChoice[];
  signedQuoteU: number | null;
  /** The currency of the listing's last signed price; names the money before a fresh quote is taken. */
  quoteCurrency?: string | null;
  suggestedU: number | null;
  /** The newest signed price, expired. Used as the budget default. */
  lastSignedU?: number | null;
  warnings: string[];
  escrow: { chainId: number; commerce: string; paymentToken: string };
  /** Set and Earn is running: warn that passkey hires cannot count on a second marketplace. */
  campaignLive?: boolean;
  /** Every escrow this agent can be hired on; more than one means the buyer chooses. */
  escrowOptions?: number[];
  /**
   * The agent's declared skills, so its own examples can be offered as
   * the task rather than a template picked by category.
   */
  declaredSkills?: { id?: string; name: string; kind?: string; description?: string | null; examples: string[] }[];
  /** Tasks this agent has delivered real answers to, from public escrow jobs. */
  answeredTasks?: AnsweredTask[];
  /** A brief to start from, from the link (`?task=`). */
  initialTask?: string | null;
  /** A currency to ask the agent to price in, from the link (`?pay=`). */
  initialCurrency?: string | null;
  /** The proposal chosen on a request, when the hire comes from one (`?proposal=`). */
  proposal?: ProposalForHire | null;
  /** The networks this agent can be hired on, and how to switch between them (`HireNetworks`). */
  network?: { options: Array<{ chainId: number; deliveredByAgent: boolean }>; onChange: (chainId: number) => void; /** A network being handed over to, while its page loads. */ switchingTo?: number | null };
}

const same = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/** Bring one part of the checkout into view, and put the keyboard where the buyer is needed. */
function showPart(part: CheckoutPart) {
  const element = document.getElementById(`checkout-${part}`);
  if (!element) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  element.querySelector<HTMLElement>('input:not(:disabled):not(:checked), textarea:not(:disabled)')?.focus({ preventScroll: true });
}

/**
 * The hire, as one checkout.
 *
 * What is wanted on the left, what it costs on the right, and one button that
 * always names the next thing that has to happen (`checkoutAction`). It was
 * four screens, and each of them asked the buyer to remember what the last
 * one said. The rules did not move: the request is compiled before anyone is
 * asked for a price, the price is signed for exactly that request, and
 * nothing is paid until the buyer has ticked that both are right.
 */
export function HireFlow(props: HireFlowProps) {
  const name = props.agent.name;
  /* A chosen proposal applies on the network its request named, and nowhere else. */
  const proposalHere = Boolean(props.proposal && props.proposal.chainId === props.escrow.chainId);
  /* The proposal's money: the request's token (a request written before tokens is $U by construction). */
  const proposalToken = proposalHere ? requestToken(props.escrow.chainId, props.proposal!.paymentToken) : null;
  const proposalSymbol = proposalToken ? displaySymbol(proposalToken) : '$U';
  /* The chosen proposal's own delivery time reaches the job's deadline, not just the notice above it. */
  const deliverySeconds = deliverySecondsFor(proposalHere ? props.proposal!.deliverDays : null);
  const hire = useHire({ agent: props.agent, providers: props.providers, signedQuoteU: props.signedQuoteU, suggestedU: props.suggestedU, lastSignedU: props.lastSignedU ?? null, riskWarnings: props.warnings, declaredSkills: props.declaredSkills, escrowChainId: props.escrow.chainId, initialTask: props.initialTask ?? null, initialCurrency: props.initialCurrency ?? null, proposalU: proposalHere ? props.proposal!.priceU : null, proposal: proposalHere && proposalToken ? { paymentToken: proposalToken.address, priceRaw: props.proposal!.priceRaw } : null, deliverySeconds });
  const proofSpec = hireAcceptanceSpec({ category: props.agent.category, brief: hire.outboundTask });
  const reviewProofSpec = proofSpec ? { ...proofSpec, binding: hireReviewBinding(proofSpec, hire.reviewQuote) } : null;
  // A task declared as JSON must have its required inputs before it can be funded.
  // Read against the layout of the template the buyer started from, so a
  // value of the wrong type is not re-read as a different kind of field.
  const taskIssues = useMemo(() => taskProblems(hire.taskSchema, hire.task), [hire.taskSchema, hire.task]);
  // Everything below describes the escrow this hire is funded on, which is
  // chosen per agent and is not necessarily the site's default network.
  const escrowChainId = props.escrow.chainId;
  const testnet = escrowChainId === 97;
  const nativeSymbol = testnet ? 'tBNB' : 'BNB';
  const networkLabel = chainLabel(escrowChainId);
  /*
   * The deadline is the agent's delivery time plus this escrow's dispute
   * window, read from its policy: 15 minutes on testnet, 7 days on mainnet.
   * Shown before funding because it is also how long the money stays
   * locked if nothing is delivered.
   */
  const disputeWindow = useQuery({
    queryKey: ['dispute-window', escrowChainId],
    queryFn: () => readDisputeWindow(escrowChainId),
    staleTime: 60 * 60_000,
  });
  const deadline = disputeWindow.data !== undefined
    ? deadlineTerms(disputeWindow.data, deliverySeconds)
    : { deadline: `${describeSeconds(deliverySeconds)} for the agent to deliver, plus the escrow’s review window on ${networkLabel}`, reclaim: 'You reclaim the full amount after the deadline' };
  /* What this hire buys, from the terms the agent signed when it has signed them. */
  const service = serviceModeOf({
    signedTerms: (hire.reviewQuote?.anchor?.terms as { deliverables?: unknown; quality_standards?: unknown } | undefined) ?? null,
    relayed: !hire.needsQuote,
  });
  const faucets = testnet ? FAUCETS : null;
  const { openConnect } = useConnect();
  const { switchChain, isPending: switchingChain } = useLiveSwitchChain();

  // ── The price ─────────────────────────────────────────
  /*
   * There is a price, or for a relayed hire a checked brief, for exactly what
   * is on the page. An edit takes it away: the agent signed for other words.
   */
  const relayedCheck = hire.needsQuote ? null : hire.reviewCheck;
  const priced = Boolean(hire.compiled?.ok) && hire.requestChanged.length === 0 && (hire.needsQuote ? Boolean(hire.reviewQuote) : relayedCheck?.state === 'accepted' || (relayedCheck?.state === 'unverified' && relayedCheck.overridable));
  /*
   * The money this agent prices in, before a fresh quote names it: the listed
   * quote's token when it is one Pokter funds here, otherwise $U as before.
   */
  const listedToken = hireTokenAt(escrowChainId, props.quoteCurrency ?? null);
  const dollarU = defaultHireToken(escrowChainId)!;
  /* The money this agent is expected to price in, until it has. */
  const usual = proposalToken ?? (hire.needsQuote ? listedToken : null) ?? dollarU;
  const payable = (priced ? hire.payToken : null) ?? usual;
  const priceSymbol = displaySymbol(payable);
  const amountIn = (raw: bigint | string) => `${formatAmount(payable.chainId, payable.address, raw)?.amount ?? raw} ${priceSymbol}`;
  const signedRaw = hire.reviewQuote?.intent.amountRaw ?? null;
  /* The signed amount exactly as signed, from its raw units: never a float that could round. */
  const signedLabel = !hire.reviewQuote ? null : hire.hireTokenError ? formatQuotedRaw(hire.reviewQuote.intent.currency, hire.reviewQuote.intent.amountRaw) : amountIn(hire.reviewQuote.intent.amountRaw);
  const requiredRaw = hire.plan.ok ? hire.plan.amountRaw : null;
  /*
   * Why this price cannot be paid here, said beside "Pay with". From a
   * proposal the agent may not sign more than it proposed: its poster agreed
   * to one price, and the hire is refused rather than quietly raised.
   */
  const priceProblem = !priced
    ? null
    : !hire.plan.ok
      ? hire.plan.message
      : proposalHere && signedRaw !== null && requiredRaw !== null && (hire.plan.signedAmount ? Boolean(props.proposal!.priceRaw) && BigInt(signedRaw) > BigInt(props.proposal!.priceRaw!) : BigInt(signedRaw) > requiredRaw)
        ? `${name} signs ${signedLabel} for this, above the ${props.proposal!.priceU} ${proposalSymbol} it proposed, so this proposal cannot be funded. Go back to the request and change your choice, or ask the agent to lower its signed price.`
        : hire.needsQuote && !hire.plan.signedAmount && !hire.budgetValid
          ? `${name} signed a price of ${signedLabel}, above Pokter’s ${BUDGET_MAX} $U per-job limit, so it cannot be hired here yet.`
          : null;
  /* The buyer's own number, only where nobody signs one. */
  const budgetProblem = hire.needsQuote || hire.budgetValid ? null : `Between ${BUDGET_MIN} and ${BUDGET_MAX} $U.`;

  // ── What pays for it ──────────────────────────────────
  const walletReady = Boolean(hire.active.address);
  const passkey = hire.active.mode === 'passkey';
  const short = priced && walletReady && hire.funding.paymentLow;
  /* A wallet that is short pays with something else it holds. Until that is known, or when nothing covers it, there is nothing to pay with. */
  const swap = short ? hire.payWith.chosen : null;
  const cover: CheckoutState['cover'] = !short ? 'yes' : !hire.payWith.needed ? 'no' : hire.payWith.checking ? 'checking' : hire.payWith.failed ? 'unknown' : swap ? 'yes' : 'no';
  const words = priced && requiredRaw !== null ? paymentWords({ payable, requiredRaw, swap: swap ? { ...swap, missingRaw: hire.payWith.missingRaw ?? requiredRaw } : null }) : null;
  const cost = words?.total ?? signedLabel ?? '';
  const missing = hire.payWith.missingRaw !== null ? amountIn(hire.payWith.missingRaw) : null;
  /*
   * Why the passkey option is closed for this hire, said in the connect
   * sheet before anyone makes a wallet that cannot fund it. A passkey
   * wallet acts only where it is set up and the site has opened passkeys
   * (passkey-networks.ts), and funds only $U; a mainnet $U hire used to
   * offer it, and the buyer learnt otherwise after creating one. A wallet
   * that already exists but lacks this network is refused at funding, by
   * the same rule.
   */
  const passkeyOpenHere = DEVICE_WALLET_ON ? DEVICE_WALLET_CHAINS.includes(escrowChainId) : PASSKEY_ACTION_CHAINS.includes(escrowChainId as PasskeyChainId) && PASSKEY_SETUP_CHAINS.includes(escrowChainId as PasskeyChainId);
  const passkeyBlocked =
    !passkeyOpenHere
      ? `This hire is paid${escrowChainId === 56 ? ' with real funds' : ''} on ${networkLabel}, and a passkey wallet acts on ${(DEVICE_WALLET_ON ? DEVICE_WALLET_CHAINS : PASSKEY_ACTION_CHAINS).map(chainLabel).join(' and ')} only. Use a browser or phone wallet.`
      : priceSymbol !== '$U' && !PASSKEY_TOKEN_HIRES && !DEVICE_WALLET_ON
        ? `A passkey wallet funds $U only, and this hire is in ${priceSymbol}. Use a browser or phone wallet.`
        : null;
  const connect = () => openConnect('to fund this job', passkeyBlocked ? { passkeyUnavailable: passkeyBlocked } : undefined);

  const [picked, setPicked] = useState<PaySourceId | null>(hire.preferredToken as PaySourceId | null);
  const askable = hire.needsQuote && !proposalHere;
  const choices = payChoices({
    /* The usual one leads, and the order never changes after that. */
    offered: [...hire.currencyOptions].sort((a, b) => Number(same(b.address, usual.address)) - Number(same(a.address, usual.address))),
    payable,
    priceRaw: priced ? requiredRaw : null,
    askable,
    swaps: !testnet && !passkey,
    asked: hire.preferredToken,
    dollarUOnly: passkey && !PASSKEY_TOKEN_HIRES,
    held: hire.held,
    short,
    options: hire.payWith.options,
    nativeSymbol,
  });
  const paying = payingSource({ pick: choices.some((c) => same(c.source, picked)) ? picked : null, payable, settled: priced && walletReady && hire.funding.paymentKnown, short, chosen: swap });
  /*
   * One choice does both jobs: the agent is asked to price in it, and a
   * wallet that turns out short swaps from it. Asked again only when it has
   * not been asked in that money already; then the choice is only the swap.
   */
  const choosePay = (source: PaySourceId) => {
    setPicked(source);
    hire.payWith.choose(source);
    if (source === 'native' || !askable) return;
    if (same(source, hire.preferredToken) || (priced && same(source, payable.address))) return;
    hire.setPreferredToken(source);
    if (priced) void hire.askForPrice({ token: source });
  };

  // ── What the buyer agrees to ──────────────────────────
  // An agreement is for this amount, this money and this request; changing any of them clears it.
  const terms = `${requiredRaw}|${payable.address}|${swap?.source ?? ''}|${hire.outboundTask}|${hire.providerAddress}`;
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const amountAgreed = agreedTo === terms && (!swap || hire.payWith.agreed);
  const agreeAmount = (on: boolean) => {
    setAgreedTo(on ? terms : null);
    hire.payWith.agree(on);
    /* The agent signed in other money than it was asked for: this tick names that money, so it is the buyer's yes to it. */
    if (on && hire.currencyMismatch) hire.confirmQuotedCurrency();
  };
  const unverified = priced && relayedCheck?.state === 'unverified' ? relayedCheck : null;
  const ticks = [
    ...(props.warnings.length > 0 ? [hire.riskAccepted] : []),
    ...(unverified ? [hire.unverifiedOverride] : []),
    hire.briefConfirmed,
    amountAgreed,
  ];
  const unpayable: CheckoutState['unpayable'] = hire.selfHire
    ? { hint: 'This wallet is the agent’s own. Hire from another one.', look: 'brief' }
    : priceProblem
      ? { hint: 'This price cannot be paid from here. See why.', look: 'pay' }
      : priced && budgetProblem
        ? { hint: `Set a budget between ${BUDGET_MIN} and ${BUDGET_MAX} $U.`, look: 'budget' }
        : null;
  /* What paying needs. "Continue" past another hire's warning pays only when the button itself could. */
  const canFund = priced && walletReady && cover === 'yes' && !unpayable && ticks.every(Boolean) && !hire.fundBlock && !hire.pendingAttempt && hire.unreadable.length === 0;
  const [continuing, setContinuing] = useState(false);
  const continuePastRemote = async () => {
    setContinuing(true);
    try {
      if ((await hire.acknowledgeRemote()) === 'continue' && canFund) await pay();
    } finally {
      setContinuing(false);
    }
  };
  const top = useRef<HTMLDivElement>(null);
  const pay = async () => {
    top.current?.scrollIntoView({ block: 'start' });
    await hire.commission();
  };

  const busy = hire.state === 'hiring';
  /* A passkey wallet asks on this page, so there is no app or extension to go and look in. */
  const waitingOnWallet = useWaitingOnWallet(busy && hire.active.mode === 'external' && !hire.active.device ? hire.externalStep : null);
  const job = hire.state === 'hired' ? hire.job : null;
  const paid = job && paidReceipt(job, { agent: props.agent, task: hire.outboundTask, swap: hire.payingWith });

  /* Which networks this agent can be hired on, switched in place by `HireNetworks`. */
  const network = props.network ?? { options: [{ chainId: escrowChainId, deliveredByAgent: hire.provider?.relationship === 'registry-agent' }], onChange: () => {} };
  const otherNetwork = network.options.find((o) => o.chainId !== escrowChainId) ?? null;
  const deliveredByAgent = hire.provider?.relationship === 'registry-agent' && hire.provider.reachable;
  /* Why the relay cannot carry this job, when that is the reason nobody can deliver it. */
  const relayBlocked = props.providers.find((p) => p.relationship === 'separate-provider' && !p.reachable)?.note.replace(/\.$/, '') ?? null;
  /* Who delivers is offered only when there is another way that works. */
  const usableProviders = props.providers.filter((p) => p.reachable && p.automatedDelivery).length;

  /*
   * Examples, as chips that fill the brief. The agent's own card first;
   * with none, briefs it has answered in earlier paid jobs; with neither,
   * Pokter's generic wording, which "How this works" says is Pokter's.
   */
  const examples = useMemo(() => {
    const declared = hire.taskTemplates.filter((t) => t.id.startsWith('declared-'));
    if (declared.length > 0) {
      const labels = exampleLabels(declared.map((t) => t.task));
      return {
        source: 'card' as const,
        items: declared.map((t, i) => ({ key: t.id, label: t.task.trim().startsWith('{') ? t.label : labels[i], template: t.id, text: t.recipe ? '' : withWalletPlaceholder(t.task) })),
      };
    }
    const answered = (props.answeredTasks ?? []).slice(0, 3);
    if (answered.length > 0) {
      const labels = exampleLabels(answered.map((a) => a.task));
      return { source: 'answered' as const, items: answered.map((a, i) => ({ key: `answered-${a.jobId}`, label: labels[i], template: null, text: withWalletPlaceholder(a.task) })) };
    }
    return { source: 'pokter' as const, items: hire.taskTemplates.map((t) => ({ key: t.id, label: t.label, template: t.id, text: withWalletPlaceholder(t.task) })) };
  }, [hire.taskTemplates, props.answeredTasks]);
  type Example = (typeof examples.items)[number];
  /* The brief as an example left it; anything else is the buyer's own writing. */
  const [insertedText, setInsertedText] = useState<string | null>(null);
  const [pendingExample, setPendingExample] = useState<string | null>(null);
  const pending = examples.items.find((e) => e.key === pendingExample) ?? null;
  const briefEdited = hire.task.trim() !== '' && hire.task !== insertedText;
  const applyExample = (example: Example) => {
    if (example.template) hire.chooseTemplate(example.template);
    else hire.setTask(example.text);
    setInsertedText(example.text);
    setPendingExample(null);
  };

  const passkeySteps = useMemo(
    () => [
      { id: 'quote', label: 'Getting the agent’s signed quote', hint: 'The price for this exact task, signed by its wallet.' },
      ...(hire.stage === 'sponsoring' ? [{ id: 'sponsoring', label: 'Covering the network fee', hint: 'Pokter is topping up gas for this transaction.' }] : []),
      ...(hire.stage === 'swapping' || hire.swapQuote ? [{ id: 'swapping', label: 'Swapping BNB for $U', hint: 'Confirm with your passkey. Swaps only the shortfall.' }] : []),
      { id: 'hiring', label: 'Creating and funding the job', hint: 'Confirm with your passkey. One transaction.' },
      { id: 'notify', label: 'Telling the agent', hint: '' },
    ],
    [hire.stage, hire.swapQuote],
  );
  const passkeyCurrent = hire.stage === 'sponsoring' ? 'sponsoring' : hire.stage === 'swapping' ? 'swapping' : hire.stage === 'hiring' ? 'hiring' : 'quote';

  useEffect(() => {
    if (hire.active.address) recordConversionOnce('wallet_connected', props.agent.chainId, props.agent.tokenId, escrowChainId);
  }, [hire.active.address, props.agent.chainId, props.agent.tokenId, escrowChainId]);
  useEffect(() => {
    if (job) recordConversionOnce('funded', props.agent.chainId, props.agent.tokenId, escrowChainId);
  }, [job, props.agent.chainId, props.agent.tokenId, escrowChainId]);
  const stopped = hire.state === 'error' ? stoppedHireEvent(hire.errorLayer) : null;
  useEffect(() => {
    if (stopped) recordConversionOnce(stopped, props.agent.chainId, props.agent.tokenId, escrowChainId);
  }, [stopped, props.agent.chainId, props.agent.tokenId, escrowChainId]);

  // ── The button ────────────────────────────────────────
  const refusal = hire.quoteFailure?.message ?? hire.compileFailure ?? null;
  const request = !hire.compiled ? 'none' : hire.compiled.missing.length > 0 ? 'missing' : !hire.compiled.ok ? 'misfit' : 'complete';
  const briefProblem = !hire.providerCanDeliver
    ? `Nobody can deliver this job on ${networkLabel} right now${relayBlocked ? `. ${relayBlocked}` : ''}${otherNetwork ? '; try the other network' : ''}.`
    : hire.selfHire
      ? 'This wallet is the agent’s own. Hire from another one.'
      : !hire.task.trim()
        ? ''
        : taskIssues.length > 0
          ? `To continue: ${taskIssues.join('; ')}.`
          : hire.exampleCheck.placeholder
            ? `To continue: ${placeholderIssue(hire.task) ?? 'fill in what the example left open'}.`
            : hire.exampleCheck.exampleWallets.length > 0
              ? 'Say whose wallet this brief is about.'
              : !hire.taskReady
                ? 'Say a little more about what you need.'
                : null;
  const action = checkoutAction({
    agentName: name,
    networkLabel,
    testnet,
    signsPrice: hire.needsQuote,
    briefProblem,
    request,
    asking: hire.compiling || hire.quoting,
    paying: busy,
    refused: refusal !== null,
    outdated: hire.outdated || hire.requestChanged.length > 0,
    priced,
    unpayable,
    wallet: walletReady ? 'ready' : hire.active.wrongChain ? 'wrong-network' : hire.active.passkeyUnsupported || passkeyBlocked ? 'needs-browser-wallet' : 'none',
    held: Boolean(hire.pendingAttempt) || hire.unreadable.length > 0,
    cover,
    cost,
    ticks: ticks.length,
    ticksLeft: ticks.filter((on) => !on).length,
    reviewWindow: disputeWindow.data !== undefined ? describeSeconds(disputeWindow.data) : null,
  });
  const press = () => {
    if (action.does === 'price') void hire.askForPrice();
    else if (action.does === 'connect') connect();
    else if (action.does === 'switch') switchChain({ chainId: escrowChainId === 56 ? 56 : 97 });
    else if (canFund) void pay();
  };
  /* A question, or the reason there is no price, is brought into view: on a phone it lands below the button that raised it. */
  useEffect(() => {
    if (request === 'missing' || request === 'misfit') showPart('request');
  }, [request]);
  useEffect(() => {
    if (refusal) document.getElementById('checkout-refusal')?.scrollIntoView({ block: 'nearest' });
  }, [refusal]);

  const button = job ? (
    <>
      <LinkButton href={jobHref(job)} size="l" className="w-full" trailing={<Icon.Arrow size={16} />}>Open your job</LinkButton>
      <p className="text-center text-[12.5px] leading-snug text-ink-3">The answer appears there as soon as it arrives.</p>
    </>
  ) : (
    <CheckoutButton action={action} switching={switchingChain} disabled={action.does === 'pay' && !canFund} onPress={press} />
  );

  // ── The receipt ───────────────────────────────────────
  const swapLine = (option: PayOption): ReceiptLine => ({ label: `Swap ${option.symbol} for ${priceSymbol}`, value: `at most ${costLabel(option.maxIn, option)} ${option.symbol}`, figure: true, note: option.source === 'native' && !paid ? 'What the swap does not need is sent back.' : null });
  const feeByPokter = hire.feeByPokter && !hire.feeRefusal && testnet && priceSymbol === '$U';
  const networkFee = feeByPokter ? 'Covered by Pokter if this wallet is short of it' : passkey && testnet ? `About 0.002 ${nativeSymbol}` : `A few cents of ${nativeSymbol}, paid by your wallet`;
  const priceNote = priced && hire.reviewQuote
      ? proposalHere && !hire.hireToken
        ? 'The price on the proposal you chose, which you agreed to when choosing it.'
        : `Signed by ${name} for this brief.${hire.reviewQuote.expiresAt ? ` Good until ${new Date(hire.reviewQuote.expiresAt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}; asked again if it lapses.` : ''}`
      : proposalHere
        ? `It proposed ${props.proposal!.priceU} ${proposalSymbol}.`
        : hire.needsQuote && (props.signedQuoteU ?? props.lastSignedU) != null
          ? `Last signed escrow quote ${props.signedQuoteU ?? props.lastSignedU} ${priceSymbol}.`
          : hire.needsQuote && props.suggestedU !== null
            ? `Similar agents charge about ${props.suggestedU} $U. This one has no signed quote yet.`
            : null;
  /* Once it is paid, every figure is the job's own (`paidReceipt`). */
  const lines: ReceiptLine[] = job && paid ? [
    { label: 'Price', value: paid.amount, figure: true },
    ...(paid.swap ? [swapLine(paid.swap)] : []),
    { label: 'Pokter fee', value: 'none' },
    { label: 'Job', value: `#${job.jobId}`, figure: true },
  ] : [
    { label: hire.needsQuote ? 'Price' : 'Your budget', value: hire.needsQuote ? (priced ? (requiredRaw !== null ? amountIn(requiredRaw) : signedLabel) : null) : hire.budgetValid ? `${hire.budget} $U` : null, figure: true, note: priceNote },
    ...(swap ? [swapLine(swap)] : []),
    { label: 'Pokter fee', value: 'none' },
    {
      label: 'Network fee',
      value: feeByPokter ? 'covered by Pokter' : passkey && testnet ? `about 0.002 ${nativeSymbol}` : `a few cents of ${nativeSymbol}`,
    },
  ];
  const total = paid ? { value: paid.amount, note: testnet ? 'test tokens, no real value' : null } : {
    value: words?.total ?? (hire.needsQuote || !hire.budgetValid ? null : `${hire.budget} $U`),
    note: words?.atMost ? 'at most, including the swap' : testnet && priced ? 'test tokens, no real value' : null,
  };

  const receipt = (
    <Receipt agent={job && !paid?.sameAgent ? { name: job.agentName, imageUrl: null, key: `${job.agentChainId}:${job.agentTokenId}`, category: '' } : props.agent} chainId={escrowChainId} lines={lines} total={total} paid={job !== null}>
      {button}
    </Receipt>
  );
  /* Another job's times are its own: its deadline is stated on the left, and nothing here is guessed for it. */
  const moneySteps = (!job || paid?.fromForm) && <MoneySteps deliverySeconds={deliverySeconds} disputeSeconds={disputeWindow.data ?? null} relayed={!hire.needsQuote} paid={job !== null} />;
  const task = job ? job.task : hire.outboundTask;
  const asked = task.trim() && (
    <Part title="What you asked for">
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{task}</p>
    </Part>
  );

  // ── The page ──────────────────────────────────────────
  return (
    <CheckoutFrame agent={props.agent} embedded={props.embedded} receipt={receipt} below={moneySteps} action={button}>
      {/* Where the page returns to when paying starts. Out of the flow, so it takes no gap of its own. */}
      <div ref={top} className="absolute top-0 scroll-mt-24" />
      <ConversionBeacon event="hire_opened" chainId={props.agent.chainId} tokenId={props.agent.tokenId} escrowChainId={escrowChainId} />
      {job ? (
        <>
          <PaidHire hire={hire} job={job} agentName={job.agentName} txUrl={(hash) => `${explorerBaseFor(job.chainId)}/tx/${hash}`} />
          {asked}
        </>
      ) : busy ? (
        <>
          <div>
            <h1 className="t-h2">Paying for the job</h1>
            <p className="mb-6 mt-2 text-[14px] leading-relaxed text-ink-2">Keep this page open. Each step below is reported by the wallet or the chain, not estimated.</p>
            {hire.active.mode === 'external' ? (
              <Progress
                steps={externalSteps(hire.payingWith && hire.payToken ? { from: hire.payingWith.name, to: displaySymbol(hire.payToken), fromToken: hire.payingWith.source !== 'native' } : null, { onePasskeyApproval: hire.active.device, feeTopUp: hire.feeTopUp })}
                current={hire.stage === 'sponsoring' ? 'sponsoring' : (hire.externalStep ?? 'quote')}
              />
            ) : (
              <Progress steps={passkeySteps} current={passkeyCurrent} />
            )}
            {/* A batch knows its number before it is approved, so this says which job it is, never that it exists. */}
            {hire.externalJobId !== null && hire.externalStep !== 'creating' && <p className="mt-3 text-[13px] text-ink-3">This is job #{hire.externalJobId.toString()}.</p>}
            {waitingOnWallet && (
              <Notice tone="watch" title="Waiting for your wallet" className="mt-5">
                If you have approved this step, Pokter is watching the chain and carries on as soon as the transaction lands. There is no need to refresh or start again. If no request appeared, open your wallet app or browser extension and look for it there.
              </Notice>
            )}
          </div>
          {asked}
        </>
      ) : (
        <>
          <div>
            {!props.embedded && <h1 className="t-h2">Hire {name}</h1>}
            {/*
              Where it is funded, in one line. Real money or test tokens is the
              first thing to know about this page, and the way to the other one
              sits beside it.
            */}
            <p className={cn('text-[14.5px] leading-relaxed text-ink-2', !props.embedded && 'mt-2')} role="group" aria-label="Network" aria-busy={network.switchingTo != null}>
              {testnet ? 'You are using free test tokens with no real value.' : `${name} is paid only after it delivers.`}{' '}
              {otherNetwork && (
                <button
                  type="button"
                  data-network-option={otherNetwork.chainId}
                  disabled={network.switchingTo != null}
                  onClick={() => network.onChange(otherNetwork.chainId)}
                  className="link inline-flex items-center gap-1.5 disabled:cursor-wait"
                >
                  {network.switchingTo === otherNetwork.chainId ? <><Spinner size={12} />Switching…</> : otherNetwork.chainId === 97 ? 'Try it free with test tokens' : 'Use real funds'}
                </button>
              )}
              {!otherNetwork && <span className="sr-only">{shortNetworkLabel(escrowChainId)}</span>}
            </p>
          </div>

          <HireNotices hire={hire} canFund={canFund} continuing={continuing} onContinue={() => void continuePastRemote()} />

          {props.proposal && (
            /* The hire comes from a request: say which, and hold the agent to the price it proposed. */
            <Notice
              tone={proposalHere ? 'neutral' : 'watch'}
              title={
                <>
                  From your request:{' '}
                  <Link href={`/requests/${props.proposal.requestId}`} className="underline underline-offset-2">
                    {props.proposal.requestTitle}
                  </Link>
                </>
              }
            >
              {proposalHere
                ? `You chose a proposal of ${props.proposal.priceU} ${proposalSymbol}, delivered within ${props.proposal.deliverDays === 1 ? '1 day' : `${props.proposal.deliverDays} days`} of hiring. The brief below is your request. Before anything is paid, the agent signs a quote for it.`
                : network.options.some((o) => o.chainId === props.proposal!.chainId)
                  ? `That proposal was made for ${chainLabel(props.proposal.chainId)}. Switch back to hire at the price you chose.`
                  : `That proposal was made for ${chainLabel(props.proposal.chainId)}, where this agent cannot be hired right now. Hiring here is a new price, not the one you chose.`}
            </Notice>
          )}

          <Part id="checkout-brief">
            <TaskEditor
              label="What do you need?"
              placeholder={`What should ${name} do? Include the wallet or token address if it needs one.`}
              task={hire.task}
              schema={hire.taskSchema}
              onChange={(value) => {
                setPendingExample(null);
                hire.setTask(value);
              }}
              wallet={hire.active.address ?? null}
              hintId="task-hint"
            />
            {recipeById(hire.recipeId ?? undefined) && (
              <GuidedBrief
                key={hire.recipeId}
                recipe={recipeById(hire.recipeId ?? undefined)!}
                example={hire.recipeExample}
                agentName={name}
                task={hire.task}
                onChange={hire.setTaskKeepingFormat}
              />
            )}
            {examples.items.length > 0 && (
              <div className="flex flex-col gap-2">
                <div role="group" aria-label="Examples" className="flex flex-wrap gap-2">
                  {examples.items.map((example) => (
                    <button
                      key={example.key}
                      type="button"
                      onClick={() => (briefEdited ? setPendingExample(example.key) : applyExample(example))}
                      className={cn('rounded-full border px-3.5 py-1.5 text-[13px] transition-colors', pendingExample === example.key ? 'border-ink bg-raised' : 'border-rule text-ink-2 hover:border-rule-strong hover:text-ink')}
                    >
                      {example.label}
                    </button>
                  ))}
                </div>
                {/* An example never silently replaces what the buyer wrote. */}
                {pending && (
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2" role="status">
                    <span>Replace what you wrote with “{pending.label}”?</span>
                    <Button size="s" intent="secondary" onClick={() => applyExample(pending)}>
                      Replace
                    </Button>
                    <Button size="s" intent="ghost" onClick={() => setPendingExample(null)}>
                      Keep mine
                    </Button>
                  </div>
                )}
              </div>
            )}
            {hire.exampleCheck.exampleWallets.map((example) => (
              <Notice key={example} tone="watch" title="This brief checks the example wallet from the agent’s card">
                <span className="t-readout">{shortAddress(example)}</span> came with the example, so the report would be about that wallet, not yours.
                <span className="mt-3 flex flex-wrap gap-2">
                  {hire.active.address && hire.active.address.toLowerCase() !== example && (
                    <Button size="s" onClick={() => hire.adoptOwnWallet(example)}>
                      Use my wallet {shortAddress(hire.active.address)}
                    </Button>
                  )}
                  <Button size="s" intent="secondary" onClick={() => hire.confirmExampleWallet(example)}>
                    I mean this wallet
                  </Button>
                </span>
              </Notice>
            ))}
            {/*
              A buyer who asked Nagi to trade paid for a session its signed
              terms forbade; it made no trade, correctly. Said here, while
              the brief can still change.
            */}
            {asksToTransact(hire.task) && (
              <Notice tone="watch" title="Your brief asks for trades, and these terms forbid them">
                Every hire through Pokter is signed under these terms: &ldquo;{POKTER_TERMS.quality_standards}&rdquo; An agent that keeps its terms will report on what it would do and make no transaction. Ask for an analysis or a plan instead, or hire knowing that no trade will be made.
              </Notice>
            )}
            {/*
              The agent's answer to this exact brief, before any wallet. The
              brief stays as written; nothing is changed or resent for the
              buyer. Fix it, or pick another agent, and ask again.
            */}
            {refusal && (
              <div id="checkout-refusal" className="scroll-mb-28 scroll-mt-6">
                {hire.quoteFailure ? (
                  <Notice
                    tone={hire.quoteFailure.layer === 'network' ? 'watch' : 'bad'}
                    title={explainFailure(hire.quoteFailure.message, hire.quoteFailure.layer).title}
                    action={
                      askable && hire.preferredToken ? (
                        <Button
                          size="s"
                          intent="secondary"
                          busy={hire.quoting}
                          onClick={() => {
                            setPicked(null);
                            hire.setPreferredToken(null);
                            void hire.askForPrice({ token: null });
                          }}
                        >
                          Let it choose the currency
                        </Button>
                      ) : undefined
                    }
                  >
                    {hire.quoteFailure.message} Your brief is kept as you wrote it.
                  </Notice>
                ) : (
                  <Notice tone="watch" title="Pokter could not read this agent's request format">
                    {hire.compileFailure} Your brief is kept as you wrote it.
                  </Notice>
                )}
              </div>
            )}
            {/*
              The escrow will not let a seller deliver to itself, and Pokter
              knew both addresses the whole time. Two mainnet jobs were funded
              this way and can never be completed by anyone.
            */}
            {hire.selfHire && (
              <Notice tone="bad" title="This wallet is the agent's own provider">
                You would be paying yourself, so Pokter does not offer this hire. The escrow would accept it — one testnet self-hire has completed — but six of the seven ever funded expired undelivered, and a hire whose buyer is its seller is left out of the delivery figures on the agent’s page. Hire from a different wallet to test this agent end to end.
                {props.campaignLive ? ' Set and Earn also requires hirers independent of the agent’s owner, so a hire from here counts for nothing.' : ''}
              </Notice>
            )}
            <p id="task-hint" className="flex justify-between gap-4 text-[12.5px] leading-relaxed text-ink-3">
              {/* Both halves of what is public, said before anything is funded: the brief and the answer's link are on chain whatever Pokter shows; Pokter's own pages show the answer only once the buyer publishes it. */}
              <span>Your brief is public on chain, and so is the link to the agent’s answer. Don’t include secrets. Pokter shows the answer on its own pages only if you publish it after delivery.</span>
              {hire.task.length > 1500 && <span className="t-readout shrink-0">{hire.task.length}/2000</span>}
            </p>
            <Details summary="How this works">
              <div className="flex flex-col gap-2.5 text-[13.5px] leading-relaxed text-ink-2">
                <p>{examples.source === 'card' ? `The examples come from ${name}’s own card. A wallet in them is replaced with [wallet address] for you to fill.` : examples.source === 'answered' ? `The examples are briefs ${name} returned an answer to in earlier paid jobs. That shows the wording was understood, not that the answer was right.` : `${name}’s card publishes no example request, so the examples are Pokter’s generic wording, not a format this agent is known to support. If it cannot use a brief, it declines to quote and nothing is paid.`}</p>
                <p>{testnet ? (deliveredByAgent ? `On testnet you pay in test tokens with no value, and ${name} delivers from its own wallet.` : relayBlocked ? `${relayBlocked}.` : `On testnet you pay in test tokens with no value. Pokter’s delivery agent carries your brief to ${name} and returns its answer unchanged; if it does not answer, nothing is delivered and you reclaim the escrow after the deadline.`) : `On BNB Chain you pay in real money from your own wallet, and ${name} is paid at its signed price once it delivers and the review window passes.`}</p>
                {/* Offered only when another way would work. */}
                {usableProviders > 1 && <ProviderChoices providers={props.providers} selected={hire.providerAddress} onSelect={hire.setProviderAddress} />}
                <BriefSourceNotice
                  source={hire.briefSource}
                  agentName={name}
                  chainId={props.agent.chainId}
                  tokenId={props.agent.tokenId}
                  task={hire.task}
                  preview={hire.previewSkill}
                  wallet={hire.active.address ?? null}
                  onUseExample={hire.setTask}
                />
              </div>
            </Details>
          </Part>

          {/* What the agent will receive, wherever Pokter adds to the brief or needs something more. */}
          {hire.compiled && (request !== 'complete' || priced) && requestNeedsReading(hire.compiled, hire.reviewRequest) && (
            <RequestReview
              brief={hire.compiled}
              resolved={hire.reviewRequest}
              agentName={name}
              answers={hire.answers}
              busy={hire.compiling || hire.quoting}
              onAnswer={async (question, answer) => {
                /* The buyer already asked for the price; the last answer is what it was waiting for. */
                const answered = await hire.answerMissingInput(question, answer);
                if (answered?.ok) await hire.askForPrice({ answered });
              }}
            />
          )}

          {!hire.needsQuote && (
            <Part id="checkout-budget" title={<label htmlFor="budget">Your budget</label>}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {/* Never squeezed by a long hint beside it: the amount is what is being checked. */}
                <span className="relative w-40 shrink-0">
                  <input
                    id="budget"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={BUDGET_MIN}
                    max={BUDGET_MAX}
                    value={Number.isFinite(hire.budget) ? hire.budget : ''}
                    onChange={(e) => hire.setBudget(Number(e.target.value))}
                    /* From a proposal, the amount is the one the agent signed: there is nothing here for the buyer to type. */
                    readOnly={proposalHere}
                    aria-invalid={budgetProblem ? true : undefined}
                    aria-describedby="budget-hint"
                    className="t-readout h-12 w-full rounded-[12px] border border-rule-strong bg-raised pl-4 pr-12 text-lg focus:border-ink focus:outline-none aria-[invalid=true]:border-bad"
                  />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-ink-3">$U</span>
                </span>
                <span id="budget-hint" className={cn('min-w-0 flex-1 basis-52 text-[13px] leading-relaxed', budgetProblem ? 'text-bad' : 'text-ink-3')}>
                  {budgetProblem ?? (props.lastSignedU != null
                    ? `Last signed escrow quote ${props.lastSignedU} $U. Pokter carries the brief here, so the budget is yours to set and is all you pay.`
                    : props.suggestedU !== null
                      ? `Suggested escrow budget ${props.suggestedU} $U · no signed quote. It is all you pay.`
                      : 'No signed escrow quote; you set the budget, and it is all you pay.')}
                </span>
              </div>
            </Part>
          )}

          <Part
            id="checkout-pay"
            title={
              <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                Pay with
                {hire.active.address && <span className="text-[12.5px] font-normal tracking-normal text-ink-3">from <Address address={hire.active.address} chainId={escrowChainId} /></span>}
              </span>
            }
          >
            <PayWith choices={choices} value={paying} onChoose={choosePay} busy={hire.quoting || hire.compiling}>
              {payNote()}
              {feeNote()}
            </PayWith>
            {priceProblem && (
              <Notice tone="bad" title="This price cannot be paid from here" action={!hire.plan.ok && hire.plan.code === 'wallet-cannot-fund-token' ? <Button size="s" intent="secondary" onClick={connect}>Connect a browser wallet</Button> : undefined}>
                {priceProblem}
              </Notice>
            )}
          </Part>

{/*
            Nothing to tick before there is a price: a greyed-out box reads as
            one that should work and does not. What Pokter warns about the
            agent is still said from the start, because it is a reason not to
            ask at all; its box comes with the others.
          */}
          {(priced || props.warnings.length > 0 || (props.campaignLive && passkey)) && (
            <Part id="checkout-check" title={priced ? 'Check before you pay' : undefined}>
              {props.warnings.length > 0 && (
                <Notice tone="watch" title="Pokter does not recommend this hire without reading this" action={priced ? <Checkbox checked={hire.riskAccepted} onChange={(e) => hire.setRiskAccepted(e.target.checked)} label="I understand, and want to hire anyway" /> : undefined}>
                  <ul className="flex list-disc flex-col gap-1 pl-5">
                    {props.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {props.campaignLive && passkey && (
                <Notice tone="watch" title="Entering Set and Earn? Use the wallet you registered">
                  A passkey wallet only works on Pokter, so its hires cannot be matched with a second marketplace, and the campaign disqualifies second wallets. Connect the browser or mobile wallet you registered.{' '}
                  <Link href="/set-and-earn" className="link">
                    The campaign steps
                  </Link>
                </Notice>
              )}
              {priced && (
                <div className="anim-fade flex flex-col gap-3">
                  {/*
                    A brief nobody could check used to look exactly like one the
                    agent had agreed to. It is said as that now, and paying for it
                    is the buyer's explicit choice, for this request only: any edit
                    to the brief, provider or network clears the tick.
                  */}
                  {unverified && (
                    <Notice
                      tone="watch"
                      title={`Nobody has confirmed ${name} can use this brief`}
                      action={<Checkbox checked={hire.unverifiedOverride} onChange={(e) => hire.setUnverifiedOverride(e.target.checked)} label="Fund it anyway, without the agent confirming this brief" />}
                    >
                      {unverified.message} If it cannot use the brief, nothing is delivered and you reclaim the budget after the deadline, which ties the money up until then.
                    </Notice>
                  )}
                  <div className="-mx-3 flex flex-col gap-0.5">
                    <Tick checked={hire.briefConfirmed} onChange={hire.confirmBrief}>
                      {hire.compiled?.ok && !briefIsVerbatim(hire.compiled) ? `What ${name} receives is exactly what I want done.` : 'The brief says exactly what I want done.'}
                    </Tick>
                    <Tick checked={amountAgreed} disabled={Boolean(unpayable) || cover !== 'yes'} onChange={agreeAmount}>
                      {cost ? `I’m paying ${words?.atMost ? 'at most ' : ''}${cost} to hire ${name} on ${networkLabel}.` : 'The amount, the agent and the network are right.'}
                    </Tick>
                  </div>
                  <FullDetails hire={hire} agent={props.agent} escrow={props.escrow} networkLabel={networkLabel} payable={payable} swap={swap} service={service} deadline={deadline} networkFee={networkFee} walletSteps={walletSteps()}>
                    {reviewProofSpec ? <ProofRunCheckPanel spec={reviewProofSpec} /> : <CheckCoverage category={props.agent.category} quote={hire.reviewQuote} />}
                  </FullDetails>
                </div>
              )}
            </Part>
          )}
        </>
      )}
    </CheckoutFrame>
  );

  /** What the chosen money means for this hire, and what to do when the wallet does not cover it. */
  function payNote() {
    const pickedToken = paying === 'native' ? null : hireTokenAt(escrowChainId, paying) ?? payable;
    const identity = pickedToken && `${tokenIdentity({ ...pickedToken, address: shortAddress(pickedToken.address) as `0x${string}` })}${!testnet && pickedToken.disclosure ? `, ${pickedToken.disclosure.replace(/^Binance-Peg [\w-]+( Coin)?, /, '')}` : ''}.`;
    if (!priced || !walletReady) {
      return (
        <p>
          {identity}{' '}
          {priced
            ? paying === 'native' || !same(paying, payable.address)
              ? `${name} signed its price in ${priceSymbol}. Connect a wallet and Pokter works out the swap.`
              : `${name} signed its price in it.`
            : paying === 'native'
              ? `${name} can’t be paid in ${nativeSymbol}, so Pokter swaps just enough on PancakeSwap first.`
              : !hire.needsQuote
                ? 'This is what the escrow holds.'
                : picked
                  ? `${name} is asked to price in it.`
                  : listedToken || proposalHere
                    ? `${name} last priced in it.`
                    : `${name} chooses its currency when it signs a price.`}
        </p>
      );
    }
    if (priceProblem) return <p>{identity}</p>;
    if (cover === 'checking') return <p role="status">This wallet is short of {priceSymbol}. Checking what else in it can pay.</p>;
    if (cover === 'unknown') {
      return (
        <p className="flex flex-wrap items-center gap-3">
          This wallet is short of {priceSymbol}, and Pokter could not check what else in it can pay.
          <Button size="s" intent="secondary" onClick={hire.payWith.retry}>Check again</Button>
        </p>
      );
    }
    if (cover === 'no') {
      return (
        <p>
          {name} is paid in {priceSymbol}, and nothing in this wallet covers it.{' '}
          {testnet && faucets && !hire.hireToken ? (
            <>
              Test tokens are free: ask{' '}
              <a href={faucets.paymentTokenBot?.url ?? faucets.paymentToken} className="link" target="_blank" rel="noreferrer noopener">
                {faucets.paymentTokenBot?.handle ?? 'the faucet'}
              </a>{' '}
              for $U and {nativeSymbol}, or use the{' '}
              <a href={faucets.native} className="link" target="_blank" rel="noreferrer noopener">
                {nativeSymbol} faucet
              </a>
              . The balances here refresh by themselves.
            </>
          ) : (
            `Add at least ${requiredRaw !== null ? amountIn(requiredRaw) : cost}${testnet ? '' : ', or a little more than that in BNB,'} to it on ${networkLabel}. The balances here refresh by themselves.`
          )}
        </p>
      );
    }
    return (
      <p>
        {swap
          ? <>
              {swap.source === 'native' ? null : `${identity} `}
              {name} is paid in {priceSymbol}. Pokter first swaps at most {costLabel(swap.maxIn, swap)} {swap.symbol} for the {missing ?? priceSymbol} this wallet is missing, on PancakeSwap. Your wallet asks for that separately.
            </>
          : <>
              {identity}{' '}
              {hire.currencyMismatch ? `You asked for ${hire.currencyMismatch.requested}; ${name} priced in ${priceSymbol}, which this wallet holds.` : !hire.needsQuote ? 'This is what the escrow holds.' : `${name} signed its price in it, and exactly that is paid.`}
            </>}
      </p>
    );
  }

  /** The network fee is paid in BNB whatever pays for the job, so a wallet too low for it is told here, where it chooses what to pay with. */
  function feeNote() {
    if (!priced || !walletReady || !hire.funding.gasLow || feeByPokter) return null;
    if ((passkey || hire.active.device) && hire.sponsored && priceSymbol === '$U' && hire.funding.paymentLow) {
      return <p className="text-watch">Low on {nativeSymbol} for the network fee. Pokter covers it once the wallet holds the price in $U.</p>;
    }
    return (
      <p className="text-watch">
        {hire.feeRefusal && `${hire.feeRefusal} `}Too low for the network fee{hire.funding.native !== undefined ? `: this wallet has ${nativeHeldLabel(hire.funding.native)} ${nativeSymbol}` : ''}.
        {hire.funding.feeMinimum ? ` Keep about ${feeLabel(hire.funding.feeMinimum)} ${nativeSymbol}.` : ''}
        {faucets && <> The <a href={faucets.native} className="link" target="_blank" rel="noreferrer noopener">{nativeSymbol} faucet</a> is free.</>}
      </p>
    );
  }

  /** What the wallet will ask for, in order. */
  function walletSteps(): string | null {
    if (!hire.plan.ok || !walletReady) return null;
    if (passkey || hire.active.device) return 'Your passkey (Face ID, Touch ID or PIN), once. A swap is one more confirmation.';
    const first = !swap ? '' : swap.source === 'native' ? 'The swap first. Then ' : 'Twice for the swap: to let PancakeSwap take that amount and no more, then to swap it. Then ';
    const jobSteps = hire.plan.atomicAllowed ? 'the job’s transactions, as one batch or a few in a row.' : `the job’s transactions one at a time, including an approval of exactly ${hire.plan.amountLabel}.`;
    return `${first}${first ? jobSteps : jobSteps.charAt(0).toUpperCase() + jobSteps.slice(1)} A signature for the quote is not a payment.`;
  }
}

/** The one button, and the line under it. The line is pressable when the thing in the way is elsewhere on the page. */
function CheckoutButton({ action, switching, disabled, onPress }: { action: CheckoutAction; switching: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <>
      <Button size="l" intent={action.does === 'pay' ? 'signal' : 'primary'} className="w-full" busy={action.busy || switching} disabled={action.disabled || disabled} onClick={onPress}>
        {action.label}
      </Button>
      <p className="min-h-[1.4em] text-balance text-center text-[12.5px] leading-snug text-ink-3" aria-live="polite">
        {action.look ? (
          <button type="button" className="underline decoration-rule-strong underline-offset-[3px] hover:text-ink" onClick={() => showPart(action.look!)}>
            {action.hint}
          </button>
        ) : action.hint}
      </p>
    </>
  );
}

function Tick({ checked, disabled = false, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <label className={cn('flex items-start gap-3.5 rounded-[12px] px-3 py-2.5 text-[15px] leading-snug', disabled ? 'cursor-default' : 'cursor-pointer hover:bg-sunken/55')}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-ink" />
      <span>{children}</span>
    </label>
  );
}
