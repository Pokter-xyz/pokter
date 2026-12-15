/**
 * The beat under the set: four bars of slow drums, a bass, a soft chord and
 * a few plucked notes, going round for as long as sound is on.
 *
 * Made in the browser like the cues, for the same reasons — no file to load
 * or license — and scheduled a little ahead of the clock, because a timer
 * alone drifts and a beat that drifts is worse than none.
 */

const BPM = 82;
const STEP = 60 / BPM / 4;
const STEPS = 16;
/** How far ahead of the audio clock notes are placed, and how often the placing runs. */
const AHEAD = 0.14;
const EVERY_MS = 30;
/** The off-beat sixteenths land late, which is what makes it lean back rather than march. */
const SWING = STEP * 0.22;

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** One bar each: the chord held through it, the bass under it, and the notes plucked over it as [step, pitch]. */
const BARS: Array<{ chord: number[]; bass: number; pluck: Array<[number, number]> }> = [
  { chord: [53, 57, 60, 64], bass: 41, pluck: [[2, 72], [6, 76], [10, 74]] },
  { chord: [52, 55, 59, 62], bass: 40, pluck: [[4, 71], [10, 67]] },
  { chord: [50, 53, 57, 60], bass: 38, pluck: [[2, 69], [6, 72], [12, 77]] },
  { chord: [57, 60, 64, 67], bass: 45, pluck: [[4, 76], [8, 72]] },
];

interface Beat {
  stop: () => void;
}

export function startBeat(audio: AudioContext): Beat {
  const out = audio.createGain();
  out.gain.setValueAtTime(0.0001, audio.currentTime);
  out.gain.exponentialRampToValueAtTime(0.5, audio.currentTime + 1.6);
  const squash = audio.createDynamicsCompressor();
  out.connect(squash).connect(audio.destination);

  /* One second of noise, made once, is every snare and hat. */
  const noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;

  const tone = (at: number, shape: OscillatorType, from: number, to: number, length: number, level: number, cutoff?: number, attack = 0.005) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(from, at);
    if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    if (cutoff) {
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      oscillator.connect(filter).connect(gain);
    } else oscillator.connect(gain);
    gain.connect(out);
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
  };

  const hiss = (at: number, kind: BiquadFilterType, frequency: number, length: number, level: number) => {
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    source.buffer = noise;
    filter.type = kind;
    filter.frequency.value = frequency;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(at, Math.random() * 0.5, length + 0.02);
  };

  const place = (step: number, bar: (typeof BARS)[number], at: number) => {
    if (step === 0 || step === 10) tone(at, 'sine', 130, 44, 0.22, 0.9);
    if (step === 4 || step === 12) hiss(at, 'bandpass', 1700, 0.14, 0.3);
    if (step % 2 === 0) hiss(at, 'highpass', 7500, step % 4 === 2 ? 0.07 : 0.035, 0.07);
    if (step === 0 || step === 7 || step === 10) tone(at, 'triangle', hz(bar.bass), hz(bar.bass), STEP * 2.6, 0.34, 420);
    if (step === 0) for (const note of bar.chord) tone(at, 'triangle', hz(note), hz(note), STEP * STEPS * 0.98, 0.05, 950, 0.25);
    for (const [when, note] of bar.pluck) if (when === step) tone(at, 'sine', hz(note), hz(note), 0.5, 0.07);
  };

  let step = 0;
  let next = audio.currentTime + 0.08;
  const timer = setInterval(() => {
    /* A tab left in the background stalls the timer; pick up from now rather than playing the backlog at once. */
    if (next < audio.currentTime) next = audio.currentTime + 0.05;
    while (next < audio.currentTime + AHEAD) {
      const within = step % STEPS;
      place(within, BARS[Math.floor(step / STEPS) % BARS.length]!, next + (within % 2 === 1 ? SWING : 0));
      step += 1;
      next += STEP;
    }
  }, EVERY_MS);

  return {
    stop: () => {
      clearInterval(timer);
      const now = audio.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), now);
      out.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      setTimeout(() => out.disconnect(), 600);
    },
  };
}
