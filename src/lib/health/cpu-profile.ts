/**
 * What the process was spending its CPU on, sampled for a few seconds.
 *
 * The saturation record says that the event loop fell behind and by how
 * much. It cannot say on what, and with one CPU that is the whole question.
 * V8 can answer it from inside the process: a sampling profile names the
 * functions the samples landed in. The profile itself is megabytes, so only
 * the few frames that hold most of the time are kept.
 *
 * Frame names and file paths come from the code that is running, never from
 * a request, so nothing a visitor sent can reach the record through them.
 */

import { Session } from 'node:inspector';

/** The part of a V8 CPU profile this reads. Times are microseconds. */
export type CpuProfile = {
  nodes: Array<{ id: number; callFrame: { functionName: string; url: string; lineNumber: number } }>;
  samples?: number[];
  timeDeltas?: number[];
};

export type HotFrame = {
  /** The function, or V8's own label: `(garbage collector)`, `(program)`. */
  name: string;
  /** The last two parts of its file's path and the line, or empty for V8's own. */
  where: string;
  selfMs: number;
};

export type CpuSummary = {
  /** Time the samples cover, idle included. */
  sampledMs: number;
  /** Of that, time the process was doing something. */
  busyMs: number;
  /** The frames with the most time of their own, largest first. */
  frames: HotFrame[];
};

function whereOf({ url, lineNumber }: { url: string; lineNumber: number }): string {
  if (!url) return '';
  const path = url.split(/[?#]/)[0].split('/').filter(Boolean);
  return `${path.slice(-2).join('/')}:${lineNumber + 1}`;
}

/** The frames that held the most CPU time themselves, not counting what they called. */
export function summarizeCpuProfile(profile: CpuProfile, limit = 12): CpuSummary {
  const frames = new Map(profile.nodes.map((node) => [node.id, node.callFrame]));
  const self = new Map<string, HotFrame>();
  let sampledUs = 0;
  let idleUs = 0;
  (profile.samples ?? []).forEach((id, index) => {
    const frame = frames.get(id);
    const spent = Math.max(0, profile.timeDeltas?.[index] ?? 0);
    sampledUs += spent;
    if (!frame) return;
    if (frame.functionName === '(idle)') {
      idleUs += spent;
      return;
    }
    const name = frame.functionName || '(anonymous)';
    const where = whereOf(frame);
    const key = `${name} ${where}`;
    const hot = self.get(key) ?? { name, where, selfMs: 0 };
    hot.selfMs += spent / 1000;
    self.set(key, hot);
  });
  return {
    sampledMs: Math.round(sampledUs / 1000),
    busyMs: Math.round((sampledUs - idleUs) / 1000),
    frames: [...self.values()]
      .sort((a, b) => b.selfMs - a.selfMs)
      .slice(0, limit)
      .map((frame) => ({ ...frame, selfMs: Math.round(frame.selfMs) })),
  };
}

/**
 * Sample this process for `durationMs` and summarise it.
 *
 * The timer that ends the sample runs on the loop being measured, so on a
 * stalled process the sample runs long, and covers the stall.
 */
export function sampleCpu(durationMs: number, { intervalUs = 2_000 }: { intervalUs?: number } = {}): Promise<CpuSummary> {
  const session = new Session();
  const post = <T>(method: string, params?: object) =>
    new Promise<T>((resolve, reject) => {
      session.post(method, params, (error, result) => (error ? reject(error) : resolve(result as T)));
    });
  session.connect();
  return (async () => {
    try {
      await post('Profiler.enable');
      await post('Profiler.setSamplingInterval', { interval: intervalUs });
      await post('Profiler.start');
      await new Promise((resolve) => setTimeout(resolve, durationMs));
      const { profile } = await post<{ profile: CpuProfile }>('Profiler.stop');
      return summarizeCpuProfile(profile);
    } finally {
      session.disconnect();
    }
  })();
}
