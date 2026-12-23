'use client';

import { useSyncExternalStore } from 'react';

import { isWinter } from '@/lib/season';

const never = () => () => {};
const now = () => isWinter(Date.now());
const onServer = () => false;

/**
 * Whether the winter dressing is up. Asked in the browser and never on the
 * server, because the landing page is cached: a page built on the last day
 * would otherwise keep its snow, and disagree with the browser reading it.
 */
export function useWinter(): boolean {
  return useSyncExternalStore(never, now, onServer);
}
