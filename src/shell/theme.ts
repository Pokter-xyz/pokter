'use client';

import { useSyncExternalStore } from 'react';

/** What is drawn. */
export type Palette = 'light' | 'dark';
/** What was chosen; `system` follows the device. */
export type Theme = Palette | 'system';

const COOKIE_KEY = 'pokter-theme';
const DEVICE_DARK = '(prefers-color-scheme: dark)';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getTheme(): Theme {
  try {
    const match = document.cookie.match(/(?:^|;\s*)pokter-theme=(light|dark)/);
    return match ? (match[1] as Theme) : 'system';
  } catch {
    return 'system';
  }
}

/**
 * Stamps the choice on <html> and in a cookie the root layout reads during
 * SSR, so the next page arrives in the right palette with no flash.
 * "System" removes both and lets the media query decide.
 */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  document.cookie =
    theme === 'system'
      ? `${COOKIE_KEY}=; path=/; max-age=0; samesite=lax`
      : `${COOKIE_KEY}=${theme}; path=/; max-age=31536000; samesite=lax`;
  for (const listener of listeners) listener();
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => 'system');
}

const devicePalette = (): Palette => (window.matchMedia(DEVICE_DARK).matches ? 'dark' : 'light');

function subscribePalette(listener: () => void): () => void {
  const device = window.matchMedia(DEVICE_DARK);
  const off = subscribe(listener);
  device.addEventListener('change', listener);
  return () => {
    off();
    device.removeEventListener('change', listener);
  };
}

/** The palette on screen; null on the server, which cannot know the device's. */
export function usePalette(): Palette | null {
  return useSyncExternalStore(
    subscribePalette,
    () => {
      const theme = getTheme();
      return theme === 'system' ? devicePalette() : theme;
    },
    () => null,
  );
}

/**
 * The choice after one press of the switch. A press always changes what is on
 * screen, and one that lands on the device's own palette goes back to
 * following it, so nobody is left with a choice they did not mean to keep.
 */
export function flipped(theme: Theme, device: Palette): Theme {
  const next = (theme === 'system' ? device : theme) === 'dark' ? 'light' : 'dark';
  return next === device ? 'system' : next;
}

let running: ViewTransition | null = null;

/** Flips the palette, opening the new one from the switch that was pressed (`globals.css`). */
export function flipTheme(from: Element): void {
  const flip = () => applyTheme(flipped(getTheme(), devicePalette()));
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return flip();
  const root = document.documentElement;
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty('--flip-from', `circle(0px at ${x}px ${y}px)`);
  root.style.setProperty('--flip-to', `circle(${Math.ceil(reach)}px at ${x}px ${y}px)`);
  root.dataset.flipping = '';
  const transition = document.startViewTransition(flip);
  running = transition;
  // Skipped by a second press or a hidden tab: the palette has changed all the same.
  transition.ready.catch(() => {});
  void transition.finished.finally(() => {
    if (running === transition) delete root.dataset.flipping;
  });
}
