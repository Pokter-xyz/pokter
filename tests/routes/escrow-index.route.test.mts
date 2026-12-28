import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import type { HiredJob } from '../../src/lib/erc8183/types';

/*
 * The escrow index behind agents' records, against a stand-in chain: it
 * reaches back to job 1, re-reads the jobs that can still move, keeps one
 * wallet row per agent, and the campaign tracker still counts only its
 * window. Server conditions, because the stores are `server-only`.
 */

const dir = mkdtempSync(join(tmpdir(), 'pokter-escrow-index-'));
process.env.QUEST_DB_PATH = join(dir, 'quest.db');
process.env.JOB_DB_PATH = join(dir, 'jobs.db');

const { indexEscrowJobs, backfillEscrowJobs, refreshEscrowStatuses } = await import('../../src/lib/quest/indexer');
const { getQuestStore } = await import('../../src/lib/quest/store');
const { getJobStore } = await import('../../src/lib/erc8183/store');
const { agentRecordJobs } = await import('../../src/lib/agent/record-jobs');
const { inCampaignWindow } = await import('../../src/lib/quest/lookup');

const W1 = '0x00000000000000000000000000000000000000a1';
const SHARED = '0x00000000000000000000000000000000000000a2';
const STRANGER = '0x00000000000000000000000000000000000000ff';
const ZERO = '0x0000000000000000000000000000000000000000';
const U = '0xc70B8741B8B07A6d61E54fd4B20f22Fa648E5565';
const NOW = Date.now();
const s = (ms: number) => BigInt(Math.floor(ms / 1000));
const SEPTEMBER = Date.parse('2026-09-15T00:00:00Z');

type Job = { client: string; provider: string; status: number; expiredAt: bigint; submittedAt: bigint };
/* Jobs 1–5 fell before the campaign opened; 6–10 after. */
const chain: Record<number, Job> = {
  1: { client: STRANGER, provider: W1, status: 3, expiredAt: s(SEPTEMBER), submittedAt: s(SEPTEMBER - 60_000) },
  2: { client: STRANGER, provider: SHARED, status: 3, expiredAt: s(SEPTEMBER), submittedAt: s(SEPTEMBER - 60_000) },
  3: { client: STRANGER, provider: STRANGER, status: 0, expiredAt: s(SEPTEMBER), submittedAt: 0n },
  4: { client: STRANGER, provider: STRANGER, status: 0, expiredAt: s(SEPTEMBER), submittedAt: 0n },
  5: { client: STRANGER, provider: STRANGER, status: 0, expiredAt: s(SEPTEMBER), submittedAt: 0n },
  /* Open, and its deadline already passed when it was read: never funded. */
  6: { client: STRANGER, provider: W1, status: 0, expiredAt: s(NOW - 3_600_000), submittedAt: 0n },
  7: { client: '0x00000000000000000000000000000000000000c7', provider: W1, status: 3, expiredAt: s(NOW + 3_600_000), submittedAt: s(NOW - 60_000) },
  /* Read open between creation and funding; funded, delivered and paid after. */
  8: { client: '0x00000000000000000000000000000000000000c8', provider: W1, status: 0, expiredAt: s(NOW + 3_600_000), submittedAt: 0n },
  9: { client: STRANGER, provider: STRANGER, status: 0, expiredAt: s(NOW + 3_600_000), submittedAt: 0n },
  10: { client: '0x00000000000000000000000000000000000000ca', provider: W1, status: 1, expiredAt: s(NOW + 3_600_000), submittedAt: 0n },
};

const reads: number[] = [];
const reader = {
  readContract: async ({ functionName, args }: { functionName: string; args?: readonly bigint[] }) => {
    if (functionName === 'jobCounter') return 10n;
    const id = Number(args![0]);
    if (functionName === 'jobPaymentToken') return U;
    reads.push(id);
    const j = chain[id];
    return { id: BigInt(id), client: j.client, provider: j.provider, evaluator: ZERO, description: '', budget: 10n ** 16n, expiredAt: j.expiredAt, status: j.status, hook: ZERO, submittedAt: j.submittedAt, deliverable: `0x${'0'.repeat(64)}` };
  },
} as never;

test('the index starts at the campaign, then reaches back to job 1 without losing its place', async () => {
  const forward = await indexEscrowJobs(97, { client: reader });
  assert.deepEqual(forward, { chainId: 97, indexed: 5, nextJob: 11, counter: 10, caughtUp: true });
  assert.equal(getQuestStore().cursor(97)?.firstJob, 6);

  const back = await backfillEscrowJobs(97, { client: reader, maxBatches: 5 });
  assert.deepEqual(back, { chainId: 97, indexed: 5, firstJob: 1, complete: true });
  assert.deepEqual({ ...getQuestStore().cursor(97), updatedAt: null }, { chainId: 97, firstJob: 1, nextJob: 11, updatedAt: null });
  assert.deepEqual((await backfillEscrowJobs(97, { client: reader })).indexed, 0, 'nothing left to read');

  /* The campaign tracker counts the window it always counted. */
  assert.deepEqual(inCampaignWindow(getQuestStore().byClient(STRANGER)).map((job) => job.jobId), [6, 9]);
});

test('one wallet row per agent, so a shared wallet names every agent on it', () => {
  const store = getQuestStore();
  store.saveAgentWallets([
    { wallet: W1, chainId: 97, tokenId: '1', name: 'One' },
    { wallet: SHARED, chainId: 97, tokenId: '2', name: 'Two' },
    { wallet: SHARED, chainId: 97, tokenId: '3', name: 'Three' },
  ]);
  assert.equal(store.allAgentWallets().length, 3);
  assert.deepEqual(store.agentsOnWallet(97, SHARED.toUpperCase().replace('0X', '0x')).map((a) => a.tokenId).sort(), ['2', '3']);
  assert.equal(store.walletOf(97, '1'), W1);
  assert.equal(store.walletOf(56, '1'), null);
});

test('agents’ jobs that can still move are read again hourly, and a stranger’s once more after its deadline', async () => {
  chain[8] = { ...chain[8], status: 3, submittedAt: s(NOW + 600_000) };
  chain[10] = { ...chain[10], status: 2, submittedAt: s(NOW + 600_000) };
  reads.length = 0;
  const later = () => NOW + 2 * 3_600_000;
  const first = await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: later });
  assert.deepEqual(reads.sort((a, b) => a - b), [8, 9, 10], 'open before its deadline, whoever sells, and funded; not 6, nor a stranger’s 3 to 5, open past it');
  assert.deepEqual(first, { read: 3, changed: 2, failed: 0 });
  const rows = new Map(getQuestStore().byProvider(97, W1).map((job) => [job.jobId, job]));
  assert.equal(rows.get(8)?.status, 3);
  assert.equal(rows.get(10)?.status, 2);

  reads.length = 0;
  await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: () => later() + 60_000 });
  assert.deepEqual(reads, [], 'within the hour nothing is read twice');
  await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: () => later() + 3_660_000 });
  assert.deepEqual(reads, [10], 'an hour on, the delivered job awaiting settlement is; settled 8 and a stranger’s 9, past its deadline, are not read again');
});

test('a delivery by a seller Pokter does not list is learned, and counted with the rest', async () => {
  const store = getQuestStore();
  const buyer = '0x00000000000000000000000000000000000000cc';
  const funded = { client: buyer, provider: STRANGER, status: 1, expiredAt: s(NOW + 3_600_000), submittedAt: 0n };
  const stored = { chainId: 97, client: buyer, provider: STRANGER, budget: String(10n ** 16n), expiredAt: Number(funded.expiredAt), status: 1, description: '', submittedAt: 0 };
  store.advance(97, [{ ...stored, jobId: 20 }, { ...stored, jobId: 21, budget: '0', status: 0 }], 1, 22, new Date(NOW).toISOString());
  const buyers = () => store.deliveredHires(97, SHARED).map((hire) => hire.client);
  assert.ok(!buyers().includes(buyer), 'funded, not delivered yet');

  chain[20] = { ...funded, status: 2, submittedAt: s(NOW + 600_000) };
  chain[21] = { ...funded, status: 0 };
  await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: () => NOW + 3 * 3_600_000 });
  const hires = store.deliveredHires(97, SHARED);
  assert.deepEqual(hires.filter((hire) => hire.client === buyer), [{ client: buyer, provider: STRANGER, submittedAt: Number(s(NOW + 600_000)) }]);
  assert.ok(hires.every((hire, i) => i === 0 || hires[i - 1].submittedAt <= hire.submittedAt), 'oldest first');
  assert.ok(!hires.some((hire) => hire.provider === SHARED), 'the seller left out');
  assert.ok(store.deliveredHires(97, STRANGER).some((hire) => hire.provider === SHARED));
});

test('an agent’s record is Pokter’s jobs and its wallet’s others, each once; a shared wallet’s are said, not counted', () => {
  const pokter: HiredJob = {
    id: '97:10', jobId: '10', chainId: 97, isTestnet: true, agentChainId: 97, agentTokenId: '1', agentName: 'One',
    provider: W1 as `0x${string}`, client: '0x00000000000000000000000000000000000000ca', task: 'brief', budgetRaw: '10000000000000000',
    expiredAt: new Date(NOW + 3_600_000).toISOString(), hiredAt: new Date(NOW).toISOString(), hireTxHash: null, status: 'SUBMITTED',
    statusCheckedAt: new Date(NOW).toISOString(), deliverableUrl: null, settleTxHash: null,
  };
  getJobStore().record(pokter);

  const one = agentRecordJobs({ chain_id: 97, token_id: '1', name: 'One', agent_wallet: null });
  assert.deepEqual(one.jobs.map((job) => [job.jobId, job.origin ?? 'pokter']).sort(), [['1', 'elsewhere'], ['10', 'pokter'], ['7', 'elsewhere'], ['8', 'elsewhere']]);
  assert.deepEqual(one.elsewhere, { counted: 3, pokterOutsideFlow: 0, selfPaid: 0, shared: null });

  const two = agentRecordJobs({ chain_id: 97, token_id: '2', name: 'Two', agent_wallet: null });
  assert.deepEqual(two.jobs, []);
  assert.deepEqual(two.elsewhere, { counted: 0, pokterOutsideFlow: 0, selfPaid: 0, shared: { jobs: 1, agents: 2 } });

  /* A wallet the sweep has not read yet: the listing's, shared or not by what the table knows. */
  const fresh = agentRecordJobs({ chain_id: 97, token_id: '4', name: 'Four', agent_wallet: SHARED });
  assert.deepEqual(fresh.elsewhere.shared, { jobs: 1, agents: 3 });
});

test('a job stored before its budget and provider were set is read again in full, and so is an older row', async () => {
  const store = getQuestStore();
  /* Stored as created: open, no provider named yet, no budget. */
  const created = { client: '0x00000000000000000000000000000000000000cb', provider: ZERO, status: 0, expiredAt: s(NOW + 3_600_000), submittedAt: 0n };
  chain[11] = created;
  store.advance(97, [{ chainId: 97, jobId: 11, client: created.client, provider: ZERO, budget: '0', expiredAt: Number(created.expiredAt), status: 0, description: '' }], 1, 12, new Date(NOW).toISOString());
  /* Then the buyer named this agent, set the budget and funded it, and it was delivered and paid. */
  chain[11] = { ...created, provider: W1, status: 3, submittedAt: s(NOW + 600_000) };

  /* A row stored before budgets and tokens were re-read: budget stale, token unread. */
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.QUEST_DB_PATH!);
  db.prepare("UPDATE escrow_jobs SET budget = '0', payment_token = NULL, fields_read_at = NULL WHERE chain_id = 97 AND job_id = 7").run();
  db.close();

  reads.length = 0;
  await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: () => NOW + 5 * 3_600_000 });
  assert.ok(reads.includes(11) && reads.includes(7), `read ${reads.join(', ')}`);
  const rows = new Map(store.byProvider(97, W1).map((job) => [job.jobId, job]));
  assert.deepEqual([rows.get(11)?.status, rows.get(11)?.budget], [3, String(10n ** 16n)], 'named as provider, funded and paid');
  assert.deepEqual([rows.get(7)?.budget, rows.get(7)?.paymentToken], [String(10n ** 16n), U.toLowerCase()], 'its budget and its token, so the row reads 0.01 $U, not base units');
  assert.ok(agentRecordJobs({ chain_id: 97, token_id: '1', name: 'One', agent_wallet: null }).jobs.some((job) => job.jobId === '11' && job.budgetRaw === String(10n ** 16n)));

  reads.length = 0;
  await refreshEscrowStatuses({ clients: { 56: reader, 97: reader }, now: () => NOW + 7 * 3_600_000 });
  assert.ok(!reads.includes(11) && !reads.includes(7), 'settled, and read in full: not read again');
});

test('a job the index passed without storing is read and kept, wherever the gap is', async () => {
  const store = getQuestStore();
  const row = (jobId: number) => ({
    chainId: 56, jobId, client: STRANGER, provider: STRANGER, budget: '1', expiredAt: Number(s(SEPTEMBER)), status: 3, description: '', paymentToken: U, submittedAt: 1,
  });
  assert.deepEqual(store.missingJobs(56, 100), [], 'no index yet');
  /* An index of jobs 3 to 9 that stored three of them: gaps at its start, middle and end. */
  store.advance(56, [row(4), row(5), row(8)], 3, 10);
  assert.deepEqual(store.missingJobs(56, 100), [3, 6, 7, 9]);
  assert.deepEqual(store.missingJobs(56, 2), [3, 6]);

  reads.length = 0;
  assert.deepEqual(await backfillEscrowJobs(56, { client: reader, maxBatches: 1 }), { chainId: 56, indexed: 2, firstJob: 1, complete: true });
  assert.deepEqual(reads, [2, 1], 'the history first, within the same allowance');
  assert.equal((await backfillEscrowJobs(56, { client: reader })).indexed, 4);
  assert.deepEqual(reads.slice(2), [3, 6, 7, 9], 'only what was missing');
  assert.deepEqual({ ...store.cursor(56), updatedAt: null }, { chainId: 56, firstJob: 1, nextJob: 10, updatedAt: null }, 'the forward index keeps its place');
  assert.equal(store.byClient('0x00000000000000000000000000000000000000c7').filter((job) => job.chainId === 56).length, 1, 'and it counts');
  assert.equal((await backfillEscrowJobs(56, { client: reader })).indexed, 0);
});
