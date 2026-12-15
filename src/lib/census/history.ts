import 'server-only';

import { getJobStore } from '@/lib/erc8183/store';
import { getProbeStore } from '@/lib/history/store';

import { measuredMonths, type MeasuredMonth } from './history-query';

/**
 * The record month by month: who Pokter called, who answered, what was
 * hired and what arrived.
 *
 * The supply census (`census/supply.ts`) says how far the registry gets
 * today. This says how that has moved, which is the part no snapshot can
 * show and the part only an operator who kept calling can report at all.
 *
 * It reads two databases and is allowed to fail: a landing page that cannot
 * draw a chart should still be a landing page, so a store that will not open
 * returns an empty record and the section leaves itself out.
 */
export function measuredRecord(): MeasuredMonth[] {
  try {
    return measuredMonths(getProbeStore().coverageByMonth(), getJobStore().hiresByMonth());
  } catch {
    return [];
  }
}

export type { MeasuredMonth };
