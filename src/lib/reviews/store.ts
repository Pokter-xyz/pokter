import 'server-only';

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import type { BoardEvent } from '@/lib/board/activity';

import type { ReviewContent, ReviewReportReason, VerifiedReview } from './model';

export interface ReviewReport {
  id: number;
  chainId: number;
  jobId: string;
  reason: ReviewReportReason;
  detail: string;
  createdAt: string;
  status: 'open' | 'dismissed' | 'actioned';
}

const DB_PATH = process.env.REVIEW_DB_PATH ?? './data/reviews.db';

class ReviewStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS reviews (
        chain_id INTEGER NOT NULL,
        job_id TEXT NOT NULL,
        agent_chain_id INTEGER NOT NULL,
        agent_token_id TEXT NOT NULL,
        buyer TEXT NOT NULL,
        rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        delivered_as_promised INTEGER NOT NULL,
        speed TEXT NOT NULL CHECK (speed IN ('early', 'on-time', 'late')),
        would_hire_again INTEGER NOT NULL,
        comment TEXT NOT NULL,
        signature TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'published',
        moderated_at TEXT,
        moderation_reason TEXT,
        PRIMARY KEY (chain_id, job_id)
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_agent
        ON reviews (agent_chain_id, agent_token_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS review_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chain_id INTEGER NOT NULL,
        job_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open'
      );
      CREATE INDEX IF NOT EXISTS idx_review_reports_status
        ON review_reports (status, created_at DESC);
      CREATE TABLE IF NOT EXISTS board_ratings (
        board TEXT NOT NULL,
        provider TEXT NOT NULL,
        reviewers INTEGER NOT NULL,
        stars INTEGER NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (board, provider)
      );
      CREATE TABLE IF NOT EXISTS board_reads (
        board TEXT PRIMARY KEY,
        read_at TEXT NOT NULL
      );
      /* PokterBoard's events, as board/activity-server.ts scans them: who reviewed what, who posted and closed which request. */
      CREATE TABLE IF NOT EXISTS board_events (
        board TEXT NOT NULL,
        tx TEXT NOT NULL,
        log_index INTEGER NOT NULL,
        block_number INTEGER NOT NULL,
        block_time TEXT,
        kind TEXT NOT NULL,
        wallet TEXT,
        job_id TEXT,
        provider TEXT,
        rating INTEGER,
        flags INTEGER,
        comment_hash TEXT,
        request_id TEXT,
        brief_hash TEXT,
        expires_at INTEGER,
        PRIMARY KEY (board, tx, log_index)
      );
      /* The next block to scan for the board's events, and when the scan last ran. */
      CREATE TABLE IF NOT EXISTS board_scan (
        board TEXT PRIMARY KEY,
        next_block INTEGER NOT NULL,
        scanned_at TEXT NOT NULL
      );
      /*
       * Reviews written for a wallet to record on PokterBoard from Binance
       * AI Pro (/board/review.txt), kept until the board's event shows the
       * review: the board records only the comment's hash, and nobody comes
       * back to hand Pokter the text. Shown only once the recorded hash and
       * answers match (publishBoardReviewTexts).
       */
      CREATE TABLE IF NOT EXISTS board_review_texts (
        chain_id INTEGER NOT NULL,
        job_id TEXT NOT NULL,
        comment_hash TEXT NOT NULL,
        wallet TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (chain_id, job_id, comment_hash)
      );
    `);
    for (const statement of [
      "ALTER TABLE reviews ADD COLUMN visibility TEXT NOT NULL DEFAULT 'published'",
      'ALTER TABLE reviews ADD COLUMN moderated_at TEXT',
      'ALTER TABLE reviews ADD COLUMN moderation_reason TEXT',
      'ALTER TABLE reviews ADD COLUMN onchain_tx TEXT',
      'ALTER TABLE reviews ADD COLUMN onchain_chain_id INTEGER',
      'ALTER TABLE reviews ADD COLUMN board_tx TEXT',
      "ALTER TABLE reviews ADD COLUMN proof TEXT NOT NULL DEFAULT 'signature'",
    ]) {
      try { this.db.exec(statement); }
      catch (error) {
        if (!(error instanceof Error) || !/duplicate column name/i.test(error.message)) throw error;
      }
    }
  }

  upsert(review: VerifiedReview): void {
    this.db.prepare(`
      INSERT INTO reviews
        (chain_id, job_id, agent_chain_id, agent_token_id, buyer, rating,
         delivered_as_promised, speed, would_hire_again, comment, signature, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(chain_id, job_id) DO UPDATE SET
        rating=excluded.rating,
        delivered_as_promised=excluded.delivered_as_promised,
        speed=excluded.speed,
        would_hire_again=excluded.would_hire_again,
        comment=excluded.comment,
        signature=excluded.signature,
        updated_at=excluded.updated_at
    `).run(
      review.chainId, review.jobId, review.agentChainId, review.agentTokenId,
      review.buyer, review.rating, review.deliveredAsPromised ? 1 : 0,
      review.speed, review.wouldHireAgain ? 1 : 0, review.comment,
      review.signature, review.updatedAt,
    );
  }

  byAgent(chainId: number, tokenId: string): VerifiedReview[] {
    const rows = this.db.prepare(
      "SELECT * FROM reviews WHERE agent_chain_id=? AND agent_token_id=? AND visibility='published' ORDER BY updated_at DESC",
    ).all(chainId, tokenId) as unknown as Array<Record<string, string | number | null>>;
    return rows.map(toReview);
  }

  /** How many of an agent's reviews Pokter's moderation hid, so a rating is never presented as complete when some were removed. */
  hiddenCount(chainId: number, tokenId: string): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE agent_chain_id=? AND agent_token_id=? AND visibility='hidden'").get(chainId, tokenId) as { n: number };
    return row.n;
  }

  /** One review by its job, hidden or not; callers decide what to expose. */
  get(chainId: number, jobId: string): VerifiedReview | null {
    const row = this.db.prepare('SELECT * FROM reviews WHERE chain_id=? AND job_id=?').get(chainId, jobId) as unknown as Record<string, string | number | null> | undefined;
    return row ? toReview(row) : null;
  }

  /** Record the verified ERC-8004 feedback transaction for a review. */
  setOnchain(chainId: number, jobId: string, transactionHash: string, onchainChainId: number): void {
    this.db.prepare('UPDATE reviews SET onchain_tx=?, onchain_chain_id=? WHERE chain_id=? AND job_id=?').run(transactionHash, onchainChainId, chainId, jobId);
  }

  /**
   * A review its buyer wrote on PokterBoard, verified from the chain. It
   * replaces a signed review of the same job, since the board's record is
   * the one the agent's rating counts; one already proved by the board is
   * kept as it is.
   */
  saveBoardReview(review: VerifiedReview & { boardTx: string }): void {
    this.db.prepare(`
      INSERT INTO reviews
        (chain_id, job_id, agent_chain_id, agent_token_id, buyer, rating,
         delivered_as_promised, speed, would_hire_again, comment, signature, updated_at, board_tx, proof)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '0x', ?, ?, 'board')
      ON CONFLICT(chain_id, job_id) DO UPDATE SET
        rating=excluded.rating,
        delivered_as_promised=excluded.delivered_as_promised,
        speed=excluded.speed,
        would_hire_again=excluded.would_hire_again,
        comment=excluded.comment,
        signature='0x',
        updated_at=excluded.updated_at,
        board_tx=excluded.board_tx,
        proof='board'
      WHERE reviews.proof <> 'board'
    `).run(
      review.chainId, review.jobId, review.agentChainId, review.agentTokenId,
      review.buyer, review.rating, review.deliveredAsPromised ? 1 : 0,
      review.speed, review.wouldHireAgain ? 1 : 0, review.comment,
      review.updatedAt, review.boardTx,
    );
  }

  /** Record the verified PokterBoard transaction for a review. */
  setBoard(chainId: number, jobId: string, transactionHash: string): void {
    this.db.prepare('UPDATE reviews SET board_tx=? WHERE chain_id=? AND job_id=?').run(transactionHash, chainId, jobId);
  }

  /**
   * PokterBoard's ratings of provider wallets, as read from the contract.
   * Only rated wallets are kept: a wallet's reviewer count never falls, so
   * a wallet missing here has none.
   */
  saveBoardRatings(board: string, rows: Array<{ provider: string; reviewers: number; stars: number }>, readAt: string): void {
    const insert = this.db.prepare(`
      INSERT INTO board_ratings (board, provider, reviewers, stars, read_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(board, provider) DO UPDATE SET reviewers=excluded.reviewers, stars=excluded.stars, read_at=excluded.read_at
    `);
    this.db.exec('BEGIN');
    try {
      for (const row of rows) insert.run(board.toLowerCase(), row.provider.toLowerCase(), row.reviewers, row.stars, readAt);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  boardRating(board: string, provider: string): { reviewers: number; stars: number; readAt: string } | null {
    const row = this.db.prepare('SELECT reviewers, stars, read_at FROM board_ratings WHERE board=? AND provider=?').get(board.toLowerCase(), provider.toLowerCase()) as
      | { reviewers: number; stars: number; read_at: string }
      | undefined;
    return row ? { reviewers: Number(row.reviewers), stars: Number(row.stars), readAt: String(row.read_at) } : null;
  }

  /** When every agent wallet's board rating was last read. */
  boardReadAt(board: string): string | null {
    const row = this.db.prepare('SELECT read_at FROM board_reads WHERE board=?').get(board.toLowerCase()) as { read_at: string } | undefined;
    return row?.read_at ?? null;
  }

  /** Board events, kept once each: a rescanned log replaces itself. */
  saveBoardEvents(board: string, events: readonly BoardEvent[]): void {
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO board_events
        (board, tx, log_index, block_number, block_time, kind, wallet, job_id, provider, rating, flags, comment_hash, request_id, brief_hash, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.db.exec('BEGIN');
    try {
      for (const e of events) {
        insert.run(
          board.toLowerCase(), e.tx, e.logIndex, e.blockNumber, e.time, e.kind, e.wallet, e.jobId ?? null, e.provider ?? null,
          e.rating ?? null, e.flags ?? null, e.commentHash ?? null, e.requestId ?? null, e.briefHash ?? null, e.expiresAt ?? null,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Every event of a board, in chain order. */
  boardEvents(board: string): BoardEvent[] {
    const rows = this.db.prepare('SELECT * FROM board_events WHERE board=? ORDER BY block_number, log_index').all(board.toLowerCase()) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      tx: r.tx as `0x${string}`,
      logIndex: r.log_index as number,
      blockNumber: r.block_number as number,
      time: (r.block_time as string | null) ?? null,
      kind: r.kind as BoardEvent['kind'],
      wallet: (r.wallet as string | null) ?? null,
      ...(r.job_id != null ? { jobId: r.job_id as string } : {}),
      ...(r.provider != null ? { provider: r.provider as string } : {}),
      ...(r.rating != null ? { rating: r.rating as number } : {}),
      ...(r.flags != null ? { flags: r.flags as number } : {}),
      ...(r.comment_hash != null ? { commentHash: r.comment_hash as `0x${string}` } : {}),
      ...(r.request_id != null ? { requestId: r.request_id as string } : {}),
      ...(r.brief_hash != null ? { briefHash: r.brief_hash as `0x${string}` } : {}),
      ...(r.expires_at != null ? { expiresAt: r.expires_at as number } : {}),
    }));
  }

  /** Where the scan of a board's events stands: the next block to read, and when it last ran. */
  boardScan(board: string): { nextBlock: number; scannedAt: string } | null {
    const row = this.db.prepare('SELECT next_block, scanned_at FROM board_scan WHERE board=?').get(board.toLowerCase()) as { next_block: number; scanned_at: string } | undefined;
    return row ? { nextBlock: row.next_block, scannedAt: row.scanned_at } : null;
  }

  setBoardScan(board: string, nextBlock: number, scannedAt: string): void {
    this.db
      .prepare('INSERT INTO board_scan (board, next_block, scanned_at) VALUES (?, ?, ?) ON CONFLICT(board) DO UPDATE SET next_block=excluded.next_block, scanned_at=excluded.scanned_at')
      .run(board.toLowerCase(), nextBlock, scannedAt);
  }

  setBoardReadAt(board: string, readAt: string): void {
    this.db.prepare('INSERT INTO board_reads (board, read_at) VALUES (?, ?) ON CONFLICT(board) DO UPDATE SET read_at=excluded.read_at').run(board.toLowerCase(), readAt);
  }

  /** Keep a review's text until the board shows it; the same review written again keeps one row. */
  saveBoardReviewText(entry: { chainId: number; jobId: string; commentHash: string; wallet: string; content: ReviewContent; createdAt: string }): void {
    this.db
      .prepare(
        `INSERT INTO board_review_texts (chain_id, job_id, comment_hash, wallet, content, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(chain_id, job_id, comment_hash) DO UPDATE SET wallet=excluded.wallet, content=excluded.content, created_at=excluded.created_at`,
      )
      .run(entry.chainId, entry.jobId, entry.commentHash.toLowerCase(), entry.wallet.toLowerCase(), JSON.stringify(entry.content), entry.createdAt);
  }

  /** The text kept for the review of this job whose comment hashes to this, if any. */
  boardReviewText(chainId: number, jobId: string, commentHash: string): { wallet: string; content: ReviewContent; createdAt: string } | null {
    const row = this.db
      .prepare('SELECT wallet, content, created_at FROM board_review_texts WHERE chain_id=? AND job_id=? AND comment_hash=?')
      .get(chainId, jobId, commentHash.toLowerCase()) as { wallet: string; content: string; created_at: string } | undefined;
    if (!row) return null;
    try {
      return { wallet: row.wallet, content: JSON.parse(row.content) as ReviewContent, createdAt: row.created_at };
    } catch {
      return null;
    }
  }

  /** Every kept text for a job, once its review is shown: the board takes one review a job. */
  deleteBoardReviewTexts(chainId: number, jobId: string): void {
    this.db.prepare('DELETE FROM board_review_texts WHERE chain_id=? AND job_id=?').run(chainId, jobId);
  }

  report(input: { chainId: number; jobId: string; reason: ReviewReportReason; detail: string }): number {
    const review = this.db.prepare('SELECT 1 FROM reviews WHERE chain_id=? AND job_id=?').get(input.chainId, input.jobId);
    if (!review) throw new Error('Review not found.');
    const result = this.db.prepare(
      'INSERT INTO review_reports (chain_id, job_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(input.chainId, input.jobId, input.reason, input.detail, new Date().toISOString());
    return Number(result.lastInsertRowid);
  }

  reports(status: ReviewReport['status'] = 'open'): ReviewReport[] {
    const rows = this.db.prepare(
      'SELECT * FROM review_reports WHERE status=? ORDER BY created_at DESC LIMIT 200',
    ).all(status) as unknown as Array<Record<string, string | number>>;
    return rows.map((row) => ({
      id: Number(row.id), chainId: Number(row.chain_id), jobId: String(row.job_id),
      reason: String(row.reason) as ReviewReportReason, detail: String(row.detail),
      createdAt: String(row.created_at), status: String(row.status) as ReviewReport['status'],
    }));
  }

  moderate(input: { reportId: number; action: 'dismiss' | 'hide' | 'restore'; reason: string }): void {
    const report = this.db.prepare('SELECT * FROM review_reports WHERE id=?').get(input.reportId) as unknown as Record<string, string | number> | undefined;
    if (!report) throw new Error('Report not found.');
    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      if (input.action === 'hide' || input.action === 'restore') {
        this.db.prepare(
          'UPDATE reviews SET visibility=?, moderated_at=?, moderation_reason=? WHERE chain_id=? AND job_id=?',
        ).run(input.action === 'hide' ? 'hidden' : 'published', now, input.reason, report.chain_id, report.job_id);
      }
      this.db.prepare('UPDATE review_reports SET status=? WHERE id=?').run(
        input.action === 'dismiss' ? 'dismissed' : 'actioned', input.reportId,
      );
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

let cached: ReviewStore | null = null;
function toReview(row: Record<string, string | number | null>): VerifiedReview {
  return {
    chainId: Number(row.chain_id), jobId: String(row.job_id),
    agentChainId: Number(row.agent_chain_id), agentTokenId: String(row.agent_token_id),
    buyer: String(row.buyer) as VerifiedReview['buyer'], rating: Number(row.rating),
    deliveredAsPromised: Number(row.delivered_as_promised) === 1,
    speed: String(row.speed) as VerifiedReview['speed'],
    wouldHireAgain: Number(row.would_hire_again) === 1,
    comment: String(row.comment), signature: String(row.signature) as VerifiedReview['signature'],
    updatedAt: String(row.updated_at),
    visibility: String(row.visibility ?? 'published') as VerifiedReview['visibility'],
    onchainTx: row.onchain_tx ? (String(row.onchain_tx) as VerifiedReview['signature']) : null,
    onchainChainId: row.onchain_chain_id === null || row.onchain_chain_id === undefined ? null : Number(row.onchain_chain_id),
    boardTx: row.board_tx ? (String(row.board_tx) as VerifiedReview['signature']) : null,
    proof: row.proof === 'board' ? 'board' : 'signature',
  };
}

export function getReviewStore(): ReviewStore {
  return (cached ??= new ReviewStore(DB_PATH));
}
