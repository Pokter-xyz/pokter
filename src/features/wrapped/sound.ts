/**
 * The set's sounds, made rather than played.
 *
 * A beat underneath (see `music.ts`), a tick as each card is dealt, a
 * lower one when the card's figure is a miss, and two rising notes for the
 * card that says what the agent is.
 * They are synthesised in the browser, so there is no audio file to load,
 * license or keep in step with the page.
 *
 * Nothing sounds until the visitor turns it on: a browser will not start
 * audio without a gesture, and unexpected sound is rude besides.
 */

import { startBeat } from './music';

export type Cue = 'deal' | 'miss' | 'reveal' | 'select';

let context: AudioContext | null = null;
let beat: { stop: () => void } | null = null;

/** Called from the gesture that turns sound on, which is the only moment a browser lets audio start. */
export function wake(): void {
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return;
  context ??= new window.AudioContext();
  void context.resume().catch(() => undefined);
  beat ??= startBeat(context);
}

/** Sound turned off again: the beat fades out and the cues go quiet with it. */
export function hush(): void {
  beat?.stop();
  beat = null;
}

/** The beat does not play to a tab nobody is looking at. */
export function attend(visible: boolean): void {
  if (!context || !beat) return;
  void (visible ? context.resume() : context.suspend()).catch(() => undefined);
}

/** One short note: a pitch that falls or rises a little, with a fast attack and a quick decay so it reads as a click and not a tone. */
function note(audio: AudioContext, at: number, from: number, to: number, length: number, level: number, shape: OscillatorType): void {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = shape;
  oscillator.frequency.setValueAtTime(from, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}

export function play(cue: Cue): void {
  if (!context || !beat || context.state !== 'running') return;
  const now = context.currentTime;
  if (cue === 'deal') note(context, now, 1500, 820, 0.07, 0.09, 'triangle');
  if (cue === 'select') note(context, now, 980, 1240, 0.05, 0.06, 'triangle');
  if (cue === 'miss') note(context, now, 300, 150, 0.2, 0.13, 'sine');
  if (cue === 'reveal') {
    note(context, now, 587, 587, 0.16, 0.08, 'triangle');
    note(context, now + 0.11, 880, 880, 0.3, 0.09, 'triangle');
  }
}
