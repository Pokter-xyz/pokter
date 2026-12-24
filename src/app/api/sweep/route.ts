import { NextResponse } from 'next/server';

import { jobPaymentTokenOnChain } from '@/lib/erc8183/job-onchain';

import { runDiscovery, runRegistryBackfill, runSweep } from '@/lib/history/sweep';
import { runBudget } from '@/lib/history/budget';
import { mapWithConcurrency } from '@/lib/concurrency';
import { noteRunStarted } from '@/lib/health/vitals';
import { BSC_MAINNET, BSC_TESTNET } from '@/lib/scan/types';
import { checkForNewHires } from '@/lib/alerts/hires';
import { alertChannels, sendOperatorAlert } from '@/lib/alerts/operator';
import { retryStuckDeliveries } from '@/lib/erc8183/delivery-retry';
import { noticeUnansweredJobs } from '@/lib/erc8183/notice-sweep';
import { checkAnsweredTasks } from '@/lib/agent/answered-tasks-sweep';
import { alertStuckJobs } from '@/lib/erc8183/stuck-alert';
import { runKeeper } from '@/lib/erc8183/keeper';
import { bearerTokenMatches } from '@/lib/security/bearer';
import { attributeRecentJobs } from '@/lib/erc8183/attribute-owners';
import { probeUnknownRelays } from '@/lib/erc8183/relay-probe';
import { relayStatus } from '@/lib/erc8183/relay-refusal';
import { CAMPAIGN_ENDS_AT, isCampaignLive } from '@/lib/campaign/window';
import { campaignHires } from '@/lib/campaign/progress-server';
import { POKTER_MARKETPLACE } from '@/lib/quest/progress';
import { getErc8183Job } from '@/lib/erc8183/job-read';
import { correctedErc8183Addresses } from '@/lib/erc8183/addresses';
import { deliverableUrlForIndex, findDeliverableUrl } from '@/lib/erc8183/deliverable-url';
import { historyClient } from '@/lib/erc8183/history-client';
import { altanaNetworkFor } from '@/lib/altana/client';
import { followedAgents, notifyBuilderJobEvent, notifyCampaignReminders, notifyFollowers, notifyJobEvent, notifyReleaseReminder, notifyLoanWatches, notifyTradingAlerts, subscribedJobs } from '@/lib/notifications/server';
import { readLoan } from '@/lib/loan-watch/read';
import { scanTradingWallets, TRADING_SCAN_BUDGET_MS } from '@/lib/trading/read';
import { coverage } from '@/lib/trading/coverage';
import { getTradingStore } from '@/lib/trading/store';
import { DELEGATED_TRADERS } from '@/lib/trading/agents';
import type { FollowedAgentState } from '@/lib/notifications/agent-changes';
import { getJobStore } from '@/lib/erc8183/store';
import { getAgent } from '@/lib/scan/client';
import { refreshFunders } from '@/lib/funding/store';
import { refreshReviewerFunders } from '@/lib/proof/reviewer-funders';
import { runDueHealthFactorChecks } from '@/lib/assay/run';
import { runDueStaticCategoryChecks } from '@/lib/assay/static-run';
import { gradeDuePaidChecks, gradeDuePaidHfChecks, gradeDuePaidV3Checks } from '@/lib/assay/paid-run';
import { captureFixtureDeliverables } from '@/lib/assay/capture';
import { reconcileJobIndex } from '@/lib/erc8183/reconcile';
import { publishSeal } from '@/lib/seals/run';
import { backfillEscrowJobs, indexEscrowJobs, refreshAgentWallets, refreshEscrowStatuses } from '@/lib/quest/indexer';
import { indexBoardActivity } from '@/lib/board/activity-server';
import { refreshBoardRatings } from '@/lib/board/ratings';
import { getQuestStore } from '@/lib/quest/store';
import { refreshWalletActivity } from '@/lib/activity/store';
import { refreshCapability } from '@/lib/capability/store';
import { JOB_ACTIONS } from '@/lib/capability/match';
import { classify } from '@/lib/agents/categories';
import { listMarketplaceWithStatus, listSearchableWithStatus } from '@/lib/marketplace';
import type { ChainId } from '@/lib/scan/types';
import { getProbeStore } from '@/lib/history/store';
import { SWEEP_BUDGET_MS, SWEEP_CRITICAL_RESERVE_MS, SWEEP_CRITICAL_STEP_MS, SWEEP_RUN_BUDGET_MS, sweepRecent } from '@/lib/history/schedule';
import { getMaintenanceStore } from '@/lib/history/maintenance-store';
import { persistStageOutcomes } from '@/lib/history/stage-outcomes';
import { CRITICAL_LOOP_SLACK_MS, RECONCILE_DEADLINE_SLACK_MS, afterAttempt, classifyAttempt, dueForReconcile } from '@/lib/history/reconcile-schedule';
import { disputeWindowSeconds } from '@/lib/erc8183/dispute-window';
import { releaseReminderDue } from '@/lib/jobs/release-reminder';
import { sendPendingRequestAlerts } from '@/lib/telegram/request-alerts';
import { sweepHouseChecks } from '@/lib/house/free-checks-server';
import { sweepHouseProposals } from '@/lib/house/proposals-server';
import { POST as placeBid } from '@/app/api/briefs/[id]/bids/route';

export const dynamic = 'force-dynamic';
/** The platform's ceiling. The run's own budget is below it, deliberately. */
export const maxDuration = 300;

/** Testnet probes a shallower roster, so it takes the smaller share. */
const TESTNET_BUDGET_MS = 45_000;
/* Discovery's share of a run: a couple of registry pages and a handful of card reads per chain. */
const DISCOVERY_STEP_MS = 25_000;
/* Position-range grading reads one mainnet node and normally takes seconds; a slow node costs this share, not the run's. */
const PAID_V3_STEP_MS = 20_000;
/* Answered-task checks read the chain and sellers' delivery hosts for a few jobs; what does not fit waits for the next run. */
const ANSWERED_TASKS_STEP_MS = 30_000;
/* Re-reading agents' escrow jobs that can still move: a few hundred reads at most. */
const ESCROW_STATUS_STEP_MS = 15_000;
/* PokterBoard's ratings: a few multicalls, once an hour. */
const BOARD_RATINGS_STEP_MS = 10_000;
/* Scanning PokterBoard's events: after the first catch-up, one short range per run. */
const BOARD_ACTIVITY_STEP_MS = 10_000;
/* The escrow's jobs from before the index began, a share per run until job 1; what does not fit waits. */
const ESCROW_HISTORY_STEP_MS = 20_000;
/* Older registrations, tried once each: a registry page now and then, a couple of dozen lookups and a few probes per chain. */
const REGISTRY_BACKFILL_STEP_MS = 20_000;
/* House proposals: up to three quotes from Pokter's own endpoint and three placed proposals; what does not fit waits. */
const HOUSE_PROPOSALS_STEP_MS = 40_000;
/* Free checks: up to five of Touchstone's read-only checks, a few seconds of chain reads each; what does not fit waits. */
const HOUSE_CHECKS_STEP_MS = 40_000;

/* One row per wallet: agents that share a wallet would otherwise have it read once for each of them. */
function oncePerWallet<T>(rows: T[], key: (row: T) => string): T[] {
  return [...new Map(rows.map((row) => [key(row).toLowerCase(), row])).values()];
}

/** Held while a sweep runs in this process (there is one machine). */
let sweepRunning = false;

/**
 * Scheduled sweep endpoint, for a platform cron (Vercel Cron, GitHub Actions, or
 * plain curl from a host crontab).
 *
 * Guarded by a shared secret: sweeps make outbound requests to third-party
 * agent endpoints, so an open trigger would let anyone use this deployment to
 * generate traffic against them.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const secret = process.env.SWEEP_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: 'SWEEP_SECRET is not configured; refusing to run an unguarded sweep.' },
      { status: 503 },
    );
  }

  // The scheduler and the backup workflow send the secret as a bearer token.
  if (!bearerTokenMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  /*
   * Prove the alert path works without waiting for the event it watches for.
   *
   * There was no way to tell a configured channel from a dead one except by
   * having somebody outside the team hire an agent and seeing whether a
   * message arrived. That is a poor test: it is rare, it cannot be repeated,
   * and the first time it ran, it failed silently.
   *
   * Behind the same secret as the sweep, because it sends a real message.
   * It runs no sweep, writes no cursor and touches no store, so it is safe
   * to call against production as often as needed.
   */
  if (new URL(request.url).searchParams.get('test') === 'alert') {
    const configured = alertChannels();
    const delivery = await sendOperatorAlert({
      subject: 'Pokter: alert channel test',
      body:
        'This is a test of the operator alert channel, triggered deliberately.\n\n' +
        'If you are reading it, a real hire from outside the team would reach ' +
        'you the same way. No sweep ran and nothing was recorded.',
    });
    return NextResponse.json({
      test: 'alert',
      configured,
      delivery,
      reached: delivery.telegram === 'sent' || delivery.email === 'sent',
    });
  }

  /*
   * One sweep at a time, and none straight after another. The server now
   * schedules its own sweeps (src/lib/history/scheduler.ts) and GitHub's
   * cron remains as a backup, so two triggers can arrive together; a second
   * sweep would double the calls to every third-party endpoint for no new
   * evidence. `?force=1` runs one regardless of the last, never alongside one.
   */
  if (sweepRunning) {
    // `standDown`, not `skipped`: a completed sweep already reports `skipped`, the agents it could not probe.
    return NextResponse.json({ standDown: 'running', note: 'A sweep is already running.' }, { status: 409 });
  }
  const last = getProbeStore().lastSweep();
  if (new URL(request.url).searchParams.get('force') !== '1' && sweepRecent(last?.finishedAt ?? null, Date.now())) {
    return NextResponse.json({ standDown: 'recent', lastFinishedAt: last?.finishedAt ?? null });
  }

  sweepRunning = true;
  try {
    /*
     * One clock for the whole run, and one signal.
     *
     * The budget is what makes this a run with an end: every step below asks
     * it for permission, and the slow optional ones at the bottom are the
     * first to be refused. See `SWEEP_RUN_BUDGET_MS`.
     *
     * The signal is the request's, or the budget's, whichever fires first.
     * The route is reached from the in-process scheduler and from GitHub's
     * cron, and either caller can go away mid-run — the scheduler on its own
     * timeout, the cron when the connection drops. Until now the work carried
     * on regardless, against third-party endpoints, on the one CPU the site
     * is served from.
     */
    const budget = runBudget(SWEEP_RUN_BUDGET_MS, Date.now, SWEEP_CRITICAL_RESERVE_MS);
    /* Every run comes through here, whichever trigger sent it, so this is
       where a run's start is worth recording for `/api/health` to report. */
    noteRunStarted(new Date().toISOString());
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(SWEEP_RUN_BUDGET_MS)]);

    /*
     * The measurement is not optional, so it is not a budgeted step: it runs
     * first, there is always time for it, and if it throws the run reports a
     * failure rather than an empty success. Everything after it is optional
     * by design — that is what every `.catch(() => null)` below already says.
     */
    const outcome = await runSweep({
      signal,
      budgetMs: Math.min(SWEEP_BUDGET_MS, budget.remaining()),
    });

    /*
     * Testnet, measured in parallel with mainnet and listed from neither.
     *
     * Every agent in the catalogue is registered on mainnet while escrow
     * settles on testnet, so none of them can see a job exists and Pokter's
     * own seller performs all of them. Agents registered on the escrow
     * chain could deliver for themselves — but a marketplace cannot switch
     * to them on the day it decides to, because the product is the track
     * record and theirs would be empty.
     *
     * So the record starts accruing now, before any decision. Nothing is
     * listed from it and no public figure counts it: `stats()` is scoped to
     * one chain for exactly this reason.
     *
     * Shallower than the mainnet pass, deliberately. Testnet agents are far
     * more likely to publish a reachable endpoint — 43 in a sample of 100
     * against 7 on mainnet — so the same roster size costs several times
     * the outbound calls and the whole sweep shares one 300s budget.
     *
     * Wrapped so it cannot fail the run. A measurement already taken must
     * not be lost to an experiment running after it.
     */
    const testnetSweep = await budget.step('testnetSweep', () =>
      runSweep({
        chainId: BSC_TESTNET,
        perCategory: 6,
        registryDepth: 50,
        // A smaller share of the run than mainnet, for the reason above: a
        // testnet agent is far likelier to answer, so each one costs more.
        maxAgents: 20,
        budgetMs: Math.min(TESTNET_BUDGET_MS, budget.remaining()),
        signal,
      }),
    );
    /*
     * One escrow read per subscribed job, a few at a time.
     *
     * This was `Promise.allSettled` over the whole subscription list, which
     * is the shape `lib/net/bounded.ts` warns about: a fan-out that grows
     * with the product until the day it does not fit. Every subscriber added
     * one more simultaneous RPC call, on the one CPU the site is served from.
     * The cap is the same four the sweep itself probes at.
     *
     * The task catches its own failure, because `mapWithConcurrency` rejects
     * on an uncaught throw — and a notification that could not be sent must
     * not cost the measurements this run already took.
     */
    const notificationResults = await budget.step('notifications', () =>
      mapWithConcurrency(subscribedJobs(), 4, async ({ chainId, jobId }) => {
        try {
          // Every escrow Pokter has funded hires on, not only the default.
          if (chainId !== 56 && chainId !== 97) return { sent: 0, failed: false };
          const job = await getErc8183Job(altanaNetworkFor(chainId), BigInt(jobId));
          const agentName = getJobStore().byId(`${chainId}:${jobId}`)?.agentName;
          const { sent } = await notifyJobEvent({ chainId, jobId, status: job.statusName, agentName });
          /* A delivered job whose release window is open, or about to close unreleased: the reminder (lib/jobs/release-reminder.ts). Uses the escrow read above and a cached window. */
          const due = job.statusName === 'SUBMITTED'
            ? releaseReminderDue({ status: job.statusName, submittedAt: Number(job.submittedAt), disputeWindowSeconds: await disputeWindowSeconds(chainId), expiredAt: Number(job.expiredAt), now: Date.now() })
            : null;
          const reminded = due ? (await notifyReleaseReminder({ chainId, jobId, event: due.event, closesAt: due.closesAt, agentName })).sent : 0;
          return { sent: sent + reminded, failed: false };
        } catch {
          return { sent: 0, failed: true };
        }
      }),
    );
    const notifications = (notificationResults ?? []).reduce((sum, result) => sum + result.sent, 0);
    const notificationFailures = (notificationResults ?? []).filter((result) => result.failed).length;
    /*
     * Job reconciliation, a few at a time, for the same reason.
     *
     * The heaviest fan-out in the run: every row costs an escrow read, often
     * a deliverable read, and for a row with a registry owner a lookup and a
     * mail send as well. It was every job Pokter has ever brokered, at once.
     */
    /*
     * A bounded batch, least recently attempted first.
     *
     * This was every job on the escrow chains, every run. The cost grows
     * with the job count for ever, and on 21 October it took the run's whole
     * remaining budget. `dueForReconcile` takes a batch and orders it by
     * when each job was last *attempted*, so a job that cannot succeed goes
     * to the back like any other and the queue drains — ordering by last
     * success would park a broken row at the head permanently.
     *
     * The deadline is read inside the task rather than around the batch, so
     * a run that is nearly out of time stops doing work instead of being cut
     * off mid-job. The workers still walk the remaining items, which is
     * cheap once the batch is bounded.
     */
    const reconcileAttempts = getMaintenanceStore().jobAttempts();
    const reconcileDeadline = Date.now() + Math.max(0, budget.spendable() - RECONCILE_DEADLINE_SLACK_MS);
    const reconcileBatch = dueForReconcile(
      getJobStore().all().filter((job) => job.chainId === 56 || job.chainId === 97),
      (job) => `${job.chainId}:${job.jobId}`,
      reconcileAttempts,
      Date.now(),
    );
    const builderResults = await budget.step('reconcileJobs', () =>
      mapWithConcurrency(
        reconcileBatch,
        4,
        async (job) => {
          /*
           * Nothing started after the deadline. Returning null rather than a
           * result is what tells the caller this job was never attempted, so
           * it keeps its place at the front of the queue.
           */
          if (Date.now() >= reconcileDeadline) return null;
          const jobKey = `${job.chainId}:${job.jobId}`;
          /*
           * Stamped before the first await, not when the work settles.
           *
           * The store rejects a write older than the one already recorded,
           * which is what stops an abandoned worker from clobbering a later
           * run. Stamping at completion defeats exactly that: a run that
           * started at 12:00 and settles at 12:15 writes 12:15, which is
           * newer than the 12:10 attempt the next run recorded, so the stale
           * result wins and the job loses its place. The attempt's identity
           * is when it began.
           */
          const attemptedAt = new Date().toISOString();
          /*
           * The attempt is recorded by the worker, as soon as this job
           * settles — not after the batch.
           *
           * Recording afterwards loses everything when the batch times out:
           * `budget.step` returns null, the results array is gone, and the
           * jobs that genuinely reconciled before the deadline look
           * untouched. They would be attempted again next run while the jobs
           * behind them keep waiting, which is the starvation this change
           * exists to remove, reintroduced one level down.
           */
          const record = (result: Parameters<typeof classifyAttempt>[0]) => {
            const outcome = classifyAttempt(result);
            if (outcome === 'not-attempted') return;
            try {
              getMaintenanceStore().noteJobAttempt(jobKey, afterAttempt(reconcileAttempts.get(jobKey), outcome, attemptedAt));
            } catch (error) {
              /* A lost bookkeeping row costs this job a turn's memory, never
                 the reconciliation it just did. */
              console.warn(`[sweep] could not record reconcile attempt for ${jobKey}: ${(error as Error).message}`);
            }
          };
          /*
           * The escrow read, caught here rather than by the caller.
           *
           * `Promise.allSettled` used to absorb this; `mapWithConcurrency`
           * rejects on an uncaught throw, which would turn one unreadable job
           * into a lost reconciliation pass for every other job in the list.
           */
          try {
            const network = altanaNetworkFor(job.chainId);
            const onchain = await getErc8183Job(network, BigInt(job.jobId));
            /*
             * Looked up once, near the block it was submitted in.
             *
             * This was `getErc8183DeliverableUrl` with its default reach, for
             * every delivered job in the batch, every run: a backward scan of
             * up to 200 windows from the chain head. Measured on 21 October,
             * 74s for a job delivered the day before (and nothing found, it
             * was out of reach), 9s for one delivered that afternoon. With
             * four jobs at a time, one such scan held the step for its whole
             * length, which is the 86s reconcileJobs took in every run. A
             * submission's URL never changes, so a stored one is kept; an
             * unknown one is found where the verify route finds it, about a
             * second either way.
             */
            const deliverableUrl = await deliverableUrlForIndex({
              stored: job.deliverableUrl,
              status: onchain.statusName,
              lookup: () => findDeliverableUrl(historyClient(job.chainId === 56 ? 56 : 97), correctedErc8183Addresses(job.chainId).policy, BigInt(job.jobId), onchain.submittedAt),
            });
            // The local row is only an index. Repair it from ERC-8183 during every
            // sweep so Activity and Builder never depend on somebody opening a
            // card to refresh a stale status.
            /* The job's token, once, while it is unknown; a failed read leaves it for the next sweep. */
            const paymentToken = job.paymentToken ?? (await jobPaymentTokenOnChain(job.chainId, job.jobId));
            getJobStore().record({
              ...job,
              client: onchain.client,
              provider: onchain.provider,
              budgetRaw: onchain.budget.toString(),
              paymentToken,
              expiredAt: new Date(Number(onchain.expiredAt) * 1000).toISOString(),
              status: onchain.statusName,
              statusCheckedAt: new Date().toISOString(),
              deliverableUrl: deliverableUrl ?? job.deliverableUrl,
            });

            // Historical demo jobs predate ERC-8004 linkage and use a descriptive
            // slug instead of a token id. Their ERC-8183 state is still valid and
            // must be reconciled, but there is no registry owner to notify.
            if (!/^\d+$/.test(job.agentTokenId)) {
              const demo = { sent: 0, reconciled: true, notificationSkipped: true, notificationFailed: false };
              record(demo);
              return demo;
            }

            try {
              const agent = await getAgent((job.agentChainId ?? 56) as ChainId, job.agentTokenId);
              const email = await notifyBuilderJobEvent({
                owner: agent.owner_address, chainId: job.chainId, jobId: job.jobId,
                agentName: job.agentName, status: onchain.statusName, expiredAt: onchain.expiredAt,
              });
              const done = { sent: email.sent, reconciled: true, notificationSkipped: false, notificationFailed: false };
              record(done);
              return done;
            } catch {
              // A temporary registry or mail-path failure must never roll back a
              // successful read of the canonical ERC-8183 job state.
              const partial = { sent: 0, reconciled: true, notificationSkipped: false, notificationFailed: true };
              record(partial);
              return partial;
            }
          } catch {
            // Could not read the job at all: nothing was reconciled, and the
            // run says so rather than counting it as repaired.
            const unreadable = { sent: 0, reconciled: false, notificationSkipped: false, notificationFailed: false, unreadable: true };
            record(unreadable);
            return unreadable;
          }
        },
      ),
    );
    /*
     * Null means the deadline passed before this job was started, which is
     * different from a job that was tried and could not be read. Only the
     * tried ones get an attempt recorded, so a job the run never reached
     * keeps its place at the front of the queue for next time.
     */
    const reconcileResults = (builderResults ?? []).filter((result): result is NonNullable<typeof result> => result !== null);
    const builderEmails = reconcileResults.reduce((sum, result) => sum + (result?.sent ?? 0), 0);
    /*
     * Hire watching rides the sweep because the sweep is already scheduled,
     * already secret-guarded, and already the thing that runs when nobody is
     * watching. A second cron would be a second thing to notice had stopped.
     *
     * Settled rather than awaited bare: a watcher failure must not fail the
     * sweep, which has already done the measuring by this point.
     */
    const hireWatch = await budget.step('hireWatch', () => checkForNewHires({ deadlineAt: Date.now() + SWEEP_CRITICAL_STEP_MS - CRITICAL_LOOP_SLACK_MS }), { critical: true, maxMs: SWEEP_CRITICAL_STEP_MS });

    /*
     * Deliver anything whose notification never arrived. Runs after the
     * reconciliation above, so the statuses it reads are the ones this sweep
     * just refreshed, and caught like the watcher because a retry failing
     * must not cost us the measurement the sweep already did.
     */
    const deliveryRetries = await budget.step(
      'deliveryRetries',
      () => retryStuckDeliveries({ deadlineAt: Date.now() + SWEEP_CRITICAL_STEP_MS - CRITICAL_LOOP_SLACK_MS }),
      { critical: true, maxMs: SWEEP_CRITICAL_STEP_MS },
    );

    /*
     * Outside sellers, on every escrow chain: tell any that were never told
     * their job is funded (a buyer who closed the tab first), and keep what
     * they answer. The retry above only ever covered Pokter's own seller.
     */
    const sellerNotices = await budget.step('sellerNotices', () => noticeUnansweredJobs({ deadlineAt: Date.now() + SWEEP_CRITICAL_STEP_MS - CRITICAL_LOOP_SLACK_MS }), { critical: true, maxMs: SWEEP_CRITICAL_STEP_MS });

    /*
     * After the retry, not instead of it. What matters is the jobs still
     * unmoved once the automatic attempt has had its go — the retry trying
     * and failing used to look identical to the retry succeeding, because
     * neither said anything.
     */
    const stuckJobs = await budget.step('stuckJobs', () => alertStuckJobs({ deadlineAt: Date.now() + SWEEP_CRITICAL_STEP_MS - CRITICAL_LOOP_SLACK_MS }), { critical: true, maxMs: SWEEP_CRITICAL_STEP_MS });

    /*
     * Settle what the escrow owes and refund what was never delivered, once
     * each is due (lib/erc8183/keeper.ts). After the reconciliation, so it
     * starts from statuses this run refreshed, though it reads every job
     * from chain again before acting on it. Off unless KEEPER says so.
     */
    const keeper = await budget.step('keeper', () => runKeeper({ deadlineAt: Date.now() + SWEEP_CRITICAL_STEP_MS - CRITICAL_LOOP_SLACK_MS }), { critical: true, maxMs: SWEEP_CRITICAL_STEP_MS });

    /*
     * Who owned each newly funded job's agent, read while the funding is
     * still recent enough to say. A job this misses stays unattributed;
     * a later run never fills it in with whoever owns the agent by then.
     */
    const jobOwners = await budget.step('jobOwners', () => attributeRecentJobs());

    /* Set and Earn reminders: deadline emails as they come due, and a note when a watched wallet hires another agent. */
    /* Venus liquidation alerts: every confirmed watch read once per sweep, emailed only when the alert policy says so. */
    const loanWatches = await budget.step('loanWatches', () =>
      notifyLoanWatches({
        nowMs: Date.now(),
        read: async (wallet) => {
          const r = await readLoan(wallet as `0x${string}`);
          return { healthFactor: r.healthFactor, borrowUsd: r.borrowUsd, drop: r.drop, block: r.block };
        },
      }),
    );

    /* Watched trading wallets: the blocks since the last sweep, every token that left judged by whether it came back. Public RPC serves about an hour of logs, so this cannot be caught up later. Capped at 15s of the run (about 32s worst case with wallets in flight), and 25 transactions a wallet (lib/trading/bound.ts), so a busy wallet cannot starve the maintenance below. */
    const tradingScan = await budget.step('tradingScan', () => scanTradingWallets(20, Math.min(TRADING_SCAN_BUDGET_MS, budget.remaining())));
    /* Then the alerts on what it found: a transaction where nothing came back, or blocks it could not check. */
    const tradingAlerts = await budget.step('tradingAlerts', () =>
      notifyTradingAlerts({
        flowsAfter: (wallet, block) => getTradingStore().flowsAfter(wallet, block),
        gapsAfter: (wallet, at) => getTradingStore().gapsAfter(wallet, at),
        revokeHelp: (wallet) => {
          const key = getTradingStore().get(wallet)?.agentKey;
          return key ? (DELEGATED_TRADERS[key]?.controls.revoke ?? null) : null;
        },
        /* The head from the scan above, not a fresh call: `coverage` can only
           answer 'behind' when it is given one, and without it this passed
           'current' for a wallet the capped scan had not caught up with. A
           busy wallet is exactly what `bound.ts` caps and exactly what people
           watch, so "not being checked" never reached the subscriber whose
           alerts were running late. Null when no scan read a height this run,
           and then nothing is called behind on a guess. */
        coverageOf: (wallet) => coverage(getTradingStore().get(wallet), Date.now(), tradingScan?.head ?? undefined).state,
      }),
    );

    const campaignReminders = await budget.step('campaignReminders', () =>
      isCampaignLive()
        ? notifyCampaignReminders({
            nowMs: Date.now(),
            endsAtMs: CAMPAIGN_ENDS_AT.getTime(),
            hiresOf: async (wallet) => {
              const { summary } = await campaignHires(wallet);
              return { distinctAgents: summary.distinctAgents, marketplaces: summary.namedMarketplaces.map((m) => (m === POKTER_MARKETPLACE ? 'Pokter' : m)) };
            },
          })
        : Promise.resolve({ checked: 0, sent: 0 }),
    );

    /* Only opted-in private chats; queued on new public requests, retried on the sweep. */
    const scoutRequestAlerts = await budget.step('scoutRequestAlerts', () => sendPendingRequestAlerts(3), { maxMs: 14_000 });

    /*
     * Free token checks for Agent ID holders: Pokter runs Touchstone's
     * read-only check on requests posted on PokterBoard that it can do, and
     * publishes the result on the request, labelled as free and as Pokter's.
     * No job, no escrow, no transaction. Before the proposals, so Touchstone
     * never proposes a paid check on a request it has just checked free.
     * Not critical: a request missed this run is looked at on the next.
     */
    const houseChecks = await budget.step(
      'houseChecks',
      () => sweepHouseChecks({ deadlineAt: Date.now() + Math.min(HOUSE_CHECKS_STEP_MS, budget.spendable()) - 2_000 }),
      { maxMs: HOUSE_CHECKS_STEP_MS },
    );

    /*
     * Pokter's own agents propose on open requests they can genuinely do,
     * signed with their own keys and placed through the proposal route, so a
     * person who posts one hears back. Labelled as Pokter's on the request.
     * Not critical: a request missed this run is looked at on the next.
     */
    const houseProposals = await budget.step(
      'houseProposals',
      () => sweepHouseProposals({ deadlineAt: Date.now() + Math.min(HOUSE_PROPOSALS_STEP_MS, budget.spendable()) - 2_000, placeBid }),
      { maxMs: HOUSE_PROPOSALS_STEP_MS },
    );

    /*
     * Followed agents: what each looks like now, compared with what its
     * followers last heard. Only read when someone follows something.
     *
     * Here, with the other email people asked for, and ahead of the optional
     * measurement below: it was the last step of the run, so a run squeezed
     * for time dropped the alerts people had opted into before anything else.
     */
    const follows = followedAgents();
    const followerAlerts = follows.length
      ? await budget.step('followerAlerts', () =>
          listSearchableWithStatus({ limit: 400 }).then(({ entries }) => {
            const wanted = new Set(follows.map((f) => `${f.chainId}:${f.tokenId}`));
            const states = new Map<string, { name: string; state: FollowedAgentState }>();
            for (const entry of entries) {
              const key = `${entry.listing.agent.chain_id}:${entry.listing.agent.token_id}`;
              if (!wanted.has(key)) continue;
              const day = entry.record.windows.find((w) => w.label === '24h');
              const quote = entry.listing.quote;
              const current = quote && !(quote.expiresAt && Date.parse(quote.expiresAt) <= Date.now());
              states.set(key, {
                name: entry.listing.agent.name,
                state: {
                  answering: day && day.probes > 0 ? (day.ratio ?? 0) > 0 : null,
                  priceU: current ? Number(quote.priceU) : null,
                  currency: current ? quote.currency : null,
                  delivered: entry.history?.delivered ?? 0,
                  missed: entry.history?.missed ?? 0,
                },
              });
            }
            return notifyFollowers(states);
          }),
        )
      : null;

    /*
     * Who first funded each mainnet owner wallet, so agents run from
     * several wallets count as one operator in "Most reliable". Bounded per
     * run and off without NODEREAL_API_KEY; last, because nothing above
     * depends on it and a slow lookup must not cost the measurements.
     */
    const listings = await budget.step('listings', () =>
      listMarketplaceWithStatus({ limit: 400 }).then(({ sections }) =>
        sections.flatMap(({ listings: l }) => l),
      ),
    );
    const funders = listings
      ? await budget.step('funders', () =>
          refreshFunders(listings.filter((l) => l.agent.chain_id === 56).map((l) => l.agent.owner_address)),
        )
      : null;
    // The same lookup for the wallets that reviewed listed agents, for the review-pattern check.
    const reviewerFunders = listings
      ? await budget.step('reviewerFunders', () => refreshReviewerFunders(listings.map((l) => l.agent)))
      : null;

    /*
     * Health factor checks: a few listed health-factor agents per run, each
     * asked about real Venus positions and compared with Pokter's own
     * reading. Last and caught, like the funders, so a slow agent cannot
     * cost the measurements above.
     */
    const healthFactorChecks = listings
      ? await budget.step('healthFactorChecks', () =>
          runDueHealthFactorChecks(
            listings.filter((l) => l.category === 'health-factor').map((l) => ({ chainId: l.agent.chain_id, tokenId: l.agent.token_id })),
          ),
        )
      : null;

    /*
     * Deterministic category checks for the other four categories. These
     * use published fixed scenarios, not live market data, and their UI says
     * so. Two agents at most per sweep bounds this work, and failure is
     * isolated so it cannot erase the availability measurements already made.
     */
    const categoryChecks = listings
      ? await budget.step('categoryChecks', () =>
          runDueStaticCategoryChecks(
            listings.map((listing) => ({ chainId: listing.agent.chain_id, tokenId: listing.agent.token_id, category: listing.category })),
          ),
        )
      : null;

    /*
     * Fixture hires that have since been delivered, graded against the
     * published scenario they were asked. A fixture is funded in one
     * request and delivered later, so nothing that triggers a hire can
     * assemble its own result. Local reads and arithmetic only — no
     * network — so it runs every pass and a check finishes itself once the
     * last delivery lands.
     */
    // Outside agents' deliveries live at their own URLs: fetched and checked
    // against the on-chain hash first, so the graders below can read them.
    const capturedDeliverables = await budget.step('capturedDeliverables', () => captureFixtureDeliverables());
    const paidChecks = await budget.step('paidChecks', () => gradeDuePaidChecks());
    // Health factor fixtures read Venus, so they are graded separately and
    // caught: a slow or failing RPC must not cost the measurements above.
    const paidHfChecks = await budget.step('paidHfChecks', () => gradeDuePaidHfChecks());
    // Position ranges read different contracts, and fail independently.
    const paidV3Checks = await budget.step(
      'paidV3Checks',
      () => gradeDuePaidV3Checks({ deadlineAt: Date.now() + Math.min(PAID_V3_STEP_MS, budget.spendable()) - 2_000 }),
      { maxMs: PAID_V3_STEP_MS },
    );

    /*
     * The Set and Earn tracker's index: new escrow jobs on both chains by
     * id, and listed agents' registered wallets, so any wallet's hires on
     * any marketplace can be read without scanning the chain per request.
     */
    const questIndex = await budget.step('questIndex', () =>
      // Both chains, one at a time: each walks an escrow's jobs, and the
      // pair ran together on the one CPU that also serves the site.
      mapWithConcurrency([56, 97] as const, 1, (chain) => indexEscrowJobs(chain).catch(() => null)),
    );
    /*
     * Agents' jobs in that index that can still move, read again, so a job
     * indexed as funded is not shown as funded after it was delivered and
     * paid (`refreshEscrowStatuses`). Agents' records read these statuses.
     */
    const escrowStatuses = await budget.step(
      'escrowStatuses',
      () => refreshEscrowStatuses({ deadlineAt: Date.now() + Math.min(ESCROW_STATUS_STEP_MS, budget.spendable()) - 2_000 }),
      { maxMs: ESCROW_STATUS_STEP_MS },
    );
    /*
     * Every listed agent wallet's rating on PokterBoard, read from the
     * contract's own totals at most hourly (`refreshBoardRatings`). Off
     * until a board is set.
     */
    const boardRatings = await budget.step(
      'boardRatings',
      () => refreshBoardRatings({ deadlineAt: Date.now() + Math.min(BOARD_RATINGS_STEP_MS, budget.spendable()) - 2_000 }),
      { maxMs: BOARD_RATINGS_STEP_MS },
    );
    /* PokterBoard's events, for its public page: who posted and reviewed there, read from the board itself. Off without a board. */
    const boardActivity = await budget.step(
      'boardActivity',
      () => indexBoardActivity({ deadlineAt: Date.now() + Math.min(BOARD_ACTIVITY_STEP_MS, budget.spendable()) - 2_000 }),
      { maxMs: BOARD_ACTIVITY_STEP_MS },
    );
    // After the index, so the newest jobs are there to be judged.
    const answeredTasks = await budget.step(
      'answeredTasks',
      () => checkAnsweredTasks({ budgetMs: Math.max(0, Math.min(ANSWERED_TASKS_STEP_MS, budget.spendable()) - 2_000) }),
      { maxMs: ANSWERED_TASKS_STEP_MS },
    );

    /*
     * New registrations (lib/history/discovery.ts): read what was
     * registered since the last run on each chain, queue what declares A2A
     * or MCP, and try a few. Optional and late, after everything that
     * sends someone an alert; a run without time for it says so in the
     * budget report, and the stored cursor means the next run reads what
     * this one did not. Bounded by its own deadline so it ends rather than
     * being abandoned when the step's time is up.
     */
    const discovery = await budget.step(
      'discovery',
      () => {
        const deadlineAt = Date.now() + Math.min(DISCOVERY_STEP_MS, budget.remaining()) - 2_000;
        return mapWithConcurrency([BSC_MAINNET, BSC_TESTNET] as const, 1, (chain) => runDiscovery(chain, { deadlineAt, signal }).catch(() => null));
      },
      { maxMs: DISCOVERY_STEP_MS },
    );

    /*
     * The escrow's jobs from before the index began, newest first, a share
     * per run until job 1 on each chain, so an agent's record reaches back
     * to its first job (`backfillEscrowJobs`). Late and bounded, because
     * nothing waits on it; testnet first, as it is the shorter walk.
     */
    const escrowHistory = await budget.step(
      'escrowHistory',
      () => {
        const deadlineAt = Date.now() + Math.min(ESCROW_HISTORY_STEP_MS, budget.spendable()) - 2_000;
        return mapWithConcurrency([97, 56] as const, 1, (chain) => backfillEscrowJobs(chain, { deadlineAt }).catch(() => null));
      },
      { maxMs: ESCROW_HISTORY_STEP_MS },
    );

    /*
     * Recover any job Pokter brokered that never reached its own index.
     *
     * The index was written from the browser, so a hire whose wallet
     * returned no receipt hash — which `wallet_sendCalls` routinely does —
     * or whose tab closed at the wrong moment, simply never arrived.
     * Mainnet job 56980 sat funded on chain while /api/v1/activity
     * reported no mainnet jobs at all. Reading the escrow needs no
     * cooperation from any browser, and it is what makes the published
     * counts checkable rather than asserted.
     */
    const reconciled = await budget.step('reconciled', () => reconcileJobIndex());

    /*
     * Seal what Pokter currently claims, after the sweep has refreshed it
     * and before anyone acts on it.
     *
     * Order matters: sealing first would commit to yesterday's numbers
     * and date them today. A failed seal is swallowed like the rest of
     * the sweep's steps — a missing seal is a gap a reader can see, while
     * a thrown error would lose the probe results this run just gathered.
     */
    const sealed = await budget.step('sealed', () => publishSeal());
    /*
     * Every agent the catalogue lists, not only the category sections read
     * above: signed agents outside the five categories, and signed agents
     * the registry's category search does not return, are listed too.
     * Without their wallets, a hire of one showed on /quest as "Not matched
     * to a listed agent".
     */
    const agentWallets = listings
      ? await budget.step('agentWallets', async () => {
          const catalogue = await listSearchableWithStatus({ limit: 400 }).then(({ entries }) => entries.map((entry) => entry.listing.agent)).catch(() => []);
          const agents = new Map<string, { chainId: number; tokenId: string; name: string | null }>();
          for (const agent of [...listings.map((l) => l.agent), ...catalogue]) {
            agents.set(`${agent.chain_id}:${agent.token_id}`, { chainId: agent.chain_id, tokenId: agent.token_id, name: agent.name ?? null });
          }
          return refreshAgentWallets([...agents.values()]);
        })
      : null;
    /*
     * What listed agents' wallets have done on chain: transactions sent, and
     * whether each is a contract wallet. Read once a day per wallet and
     * bounded per pass; after the wallets themselves, which it reads from.
     */
    const listed = new Set((listings ?? []).map((l) => `${l.agent.chain_id}:${l.agent.token_id}`));
    const walletActivity = listings
      ? await budget.step('walletActivity', () =>
          refreshWalletActivity(
            oncePerWallet(
              getQuestStore()
                .allAgentWallets()
                .filter((w) => listed.has(`${w.chainId}:${w.tokenId}`))
                .map((w) => ({ chainId: w.chainId, agentWallet: w.wallet })),
              (w) => `${w.chainId}:${w.agentWallet}`,
            ),
          ),
        )
      : null;

    /*
     * Whether listed agents were seen doing their job on chain: Venus
     * lending calls and PancakeSwap swaps from their agent wallet, for the
     * categories whose job can happen on chain. Their own descriptions only
     * shape the wording; the wallet is the evidence. Daily per wallet,
     * bounded per pass, and off without NODEREAL_API_KEY.
     */
    /* Relay tests: a few untested mainnet agents per run, so testnet is offered only where the relay is known to reach the agent. */
    const relayTests = await budget.step('relayTests', () =>
      probeUnknownRelays(
        (listings ?? []).map((l) => ({ chainId: l.agent.chain_id, tokenId: l.agent.token_id, category: classify(l.agent) })),
        relayStatus,
      ),
    );

    const onChainJobs = new Set((listings ?? []).filter((l) => JOB_ACTIONS[classify(l.agent)]).map((l) => `${l.agent.chain_id}:${l.agent.token_id}`));
    const capability = onChainJobs.size
      ? await budget.step('capability', () =>
          refreshCapability(
            oncePerWallet(
              getQuestStore()
                .allAgentWallets()
                .filter((w) => onChainJobs.has(`${w.chainId}:${w.tokenId}`))
                .map((w) => ({ chainId: w.chainId, wallet: w.wallet })),
              (w) => `${w.chainId}:${w.wallet}`,
            ),
          ),
        )
      : null;

    /*
     * Registrations from before discovery began (`runRegistryBackfill` in
     * lib/history/sweep.ts), oldest first, each tried once, until every
     * one with an A2A or MCP address has been seen. Last of all and from
     * what the run has spare, because nothing waits on it: a run short of
     * time sheds it, and the stored cursor and queue carry on next time.
     * Testnet first, the shorter walk.
     */
    const registryBackfill = await budget.step(
      'registryBackfill',
      () => {
        const deadlineAt = Date.now() + Math.min(REGISTRY_BACKFILL_STEP_MS, budget.spendable()) - 2_000;
        return mapWithConcurrency([BSC_TESTNET, BSC_MAINNET] as const, 1, (chain) => runRegistryBackfill(chain, { deadlineAt, signal }).catch(() => null));
      },
      { maxMs: REGISTRY_BACKFILL_STEP_MS },
    );

    return NextResponse.json({
      ...outcome,
      /*
       * What the run spent and what it shed, so a tail that never gets a
       * turn is visible. `skipped` growing every run means the budget needs
       * raising or a step needs moving out of the web process — not that the
       * step quietly stopped working.
       */
      /*
       * Written down as well as returned. The report dies with the response
       * and the log line holds minutes; on 21 October that meant eighteen
       * skipped steps left no trace by the time anyone looked. `stage_runs`
       * keeps the last attempt and the last *success* apart, so a stage that
       * has been failing for a day cannot look recent.
       */
      /*
       * Written down as well as returned, and classified before it is.
       * The report dies with the response and the log line holds minutes; on
       * 21 October that meant eighteen skipped steps left no trace. The
       * classification matters as much: a stage whose every delivery retry
       * failed returns normally, and recording that as a success would be
       * the same false green one level down.
       */
      budget: persistStageOutcomes(budget.report(), { deliveryRetries, hireWatch, sellerNotices, stuckJobs, keeper }),
      notifications, notificationFailures,
      hireWatch,
      deliveryRetries,
      sellerNotices,
      stuckJobs,
      keeper,
      jobOwners,
      campaignReminders,
      loanWatches,
      tradingScan,
      tradingAlerts,
      relayTests,
      discovery,
      registryBackfill,
      funders,
      healthFactorChecks,
      categoryChecks,
      paidChecks,
      paidHfChecks,
      paidV3Checks,
      capturedDeliverables,
      walletActivity,
      reviewerFunders,
      capability,
      questIndex,
      escrowStatuses,
      boardRatings,
      boardActivity,
      escrowHistory,
      answeredTasks,
      reconciled,
      sealed,
      followerAlerts,
      scoutRequestAlerts,
      houseChecks,
      houseProposals,
      agentWallets,
      testnetSweep,
      builderNotifications: reconcileResults.length,
      builderEmails,
      reconciledJobs: reconcileResults.filter((result) => result.reconciled).length,
      builderNotificationsSkipped: reconcileResults.filter((result) => result.notificationSkipped).length,
      builderNotificationFailures: reconcileResults.filter((result) => result.notificationFailed).length,
      // A job whose escrow could not be read at all, rather than one whose
      // notification failed after a successful read.
      jobReconciliationFailures: reconcileResults.filter(
        (result) => 'unreadable' in result && result.unreadable,
      ).length,
    });
  } catch (error) {
    return NextResponse.json(
      { error: `Sweep failed: ${(error as Error).message}` },
      { status: 500 },
    );
  } finally {
    sweepRunning = false;
  }
}
