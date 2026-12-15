import type { AgentDay, RunSpan } from './query';

/**
 * The year's figures, arranged for drawing.
 *
 * Everything here turns counts Pokter already holds into the rows and cells
 * a card draws. Nothing is estimated: a cell is a call, a square is a day,
 * and where one cell has to stand for several the caller is told how many.
 *
 * Kept apart from the cards so a test can run it, and free of `server-only`
 * so the page and the image route draw from the same arrangement.
 */

const DAY_MS = 86_400_000;

/** The first day Pokter called anything on each chain. A year here is no longer than that. */
export function recordStart(chainId: number): string {
  return chainId === 97 ? '2026-10-02' : '2026-08-30';
}

export type CallCell = 'hit' | 'part' | 'miss';

/**
 * One cell per call, in the order the days fell.
 *
 * Past `maxCells` a cell stands for `per` calls: answered when all of them
 * were, missed when at least half were not, and marked as partial in
 * between, so a single miss among many is neither hidden nor made to look
 * like a dead stretch.
 */
export function callCells(days: AgentDay[], maxCells: number): { cells: CallCell[]; per: number } {
  const total = days.reduce((sum, day) => sum + day.probes, 0);
  if (total === 0) return { cells: [], per: 1 };

  const missed = new Uint8Array(total);
  let at = 0;
  for (const day of days) {
    at += day.answered;
    for (let i = day.answered; i < day.probes; i += 1) missed[at++] = 1;
  }

  const per = Math.max(1, Math.ceil(total / maxCells));
  const cells: CallCell[] = [];
  for (let start = 0; start < total; start += per) {
    const end = Math.min(total, start + per);
    let lost = 0;
    for (let i = start; i < end; i += 1) lost += missed[i]!;
    cells.push(lost === 0 ? 'hit' : lost * 2 >= end - start ? 'miss' : 'part');
  }
  return { cells, per };
}

/** How many columns fill a box of this shape with this many cells, and the cell that results. */
export function fitGrid(count: number, width: number, height: number, maxCell: number): { cols: number; rows: number; cell: number } {
  if (count <= 0) return { cols: 0, rows: 0, cell: 0 };
  let cols = Math.max(1, Math.ceil(Math.sqrt((count * width) / height)));
  /* Rounding the square root up can still leave one row too many for the box. */
  while (Math.ceil(count / cols) * (width / cols) > height) cols += 1;
  const cell = Math.min(maxCell, width / cols);
  return { cols, rows: Math.ceil(count / cols), cell };
}

/**
 * `run` is a day inside the longest answering run; `all`, `some` and `none`
 * say how a called day went; `quiet` is a day inside the record on which we
 * did not call, and `out` pads the first and last week to whole columns.
 */
export type DayState = 'run' | 'all' | 'some' | 'none' | 'quiet' | 'out';

export interface Calendar {
  /** Columns of seven, Monday first. */
  weeks: DayState[][];
  /** Where each month begins, by column. */
  months: Array<{ col: number; label: string }>;
}

export function calendar(days: AgentDay[], run: RunSpan | null): Calendar {
  if (days.length === 0) return { weeks: [], months: [] };

  const byDate = new Map(days.map((day) => [day.date, day]));
  const first = utc(days[0]!.date);
  const last = utc(days[days.length - 1]!.date);
  /* Back to the Monday of the first week, so every column is a whole week. */
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;

  const weeks: DayState[][] = [];
  const months: Calendar['months'] = [];
  for (let t = start, col = 0; t <= last; col += 1) {
    const week: DayState[] = [];
    for (let d = 0; d < 7; d += 1, t += DAY_MS) {
      const date = new Date(t).toISOString().slice(0, 10);
      if (t >= first && t <= last && (date.endsWith('-01') || t === first)) {
        months.push({ col, label: new Date(t).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) });
      }
      week.push(t < first || t > last ? 'out' : stateOf(byDate.get(date), date, run));
    }
    weeks.push(week);
  }
  return { weeks, months };
}

function stateOf(day: AgentDay | undefined, date: string, run: RunSpan | null): DayState {
  if (!day || day.probes === 0) return 'quiet';
  if (run && date >= run.from && date <= run.to) return 'run';
  if (day.answered === day.probes) return 'all';
  return day.answered === 0 ? 'none' : 'some';
}

function utc(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

/**
 * How far along the record a moment sits, 0 to 1, for the timeline.
 * Clamped, because a clock a few seconds out must not draw off the rail.
 */
export function along(from: string, to: string, at: string): number {
  const span = Date.parse(to) - Date.parse(from);
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (Date.parse(at) - Date.parse(from)) / span));
}

/**
 * The dissolve the site's footer is edged with, as rows of squares that
 * thin toward the top. Seeded by the agent, so each cover is its own and
 * the page and the image draw the same one.
 */
export function dissolve(seed: number, cols: number, rows: number): boolean[][] {
  let s = (seed * 2654435761) >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /* Row 0 is the top, the thinnest; the last row touches the block and is nearly full. */
  return Array.from({ length: rows }, (_, row) => {
    const density = Math.pow((row + 1) / (rows + 0.35), 1.7);
    return Array.from({ length: cols }, () => rand() < density);
  });
}
