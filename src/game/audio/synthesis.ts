import { FIREARMS, type Firearm, type WeaponId } from '../types.ts';

export type Surface = 'stone' | 'wood' | 'metal';
export type ReloadCue = 'release' | 'seat' | 'rack';
export type Mood = 'combat' | 'boss';
export type Sound = WeaponId | ReloadCue | Surface | 'hit' | 'dink' | 'hurt' | 'tick' | 'go' | 'kill' | 'clear' | 'unlock' | 'level'
  | 'coins' | 'heal' | 'power' | 'pad' | 'slide' | 'multi' | 'win' | 'lose';

// One synthesis pass at load time. Decay times are in seconds; every layer
// gets its own attack and short release to avoid clicks at buffer boundaries.
const RATE = 32000, TAU = 2 * Math.PI;
type Profile = [fundamental: number, transient: number, brightness: number, tail: number, bolt: number];
const profiles: Record<Firearm, Profile> = {
  pistol: [89, 0.83, 0.76, 0.061, 0.046],
  g18: [109, 0.65, 0.81, 0.037, 0.031],
  deagle: [54, 1.1, 0.54, 0.121, 0.063],
  smg: [97, 0.69, 0.62, 0.042, 0.03],
  mpx: [129, 0.37, 0.16, 0.033, 0.034],
  rifle: [67, 0.99, 0.91, 0.084, 0.047],
  m4: [103, 0.53, 0.24, 0.052, 0.039],
  vulcan: [58, 0.96, 0.63, 0.087, 0.043],
  rail: [43, 1.25, 0.85, 0.182, 0.07],
};

class Sample {
  readonly buffer: AudioBuffer;
  readonly data: Float32Array;
  private seed = 6179;

  constructor(seconds: number) {
    this.buffer = new AudioBuffer({ length: Math.ceil(seconds * RATE), numberOfChannels: 1, sampleRate: RATE });
    this.data = this.buffer.getChannelData(0);
  }

  tone(start: number, hz: number, volume: number, decay: number, sweep = 0, attack = 0.001): this {
    const offset = Math.round(start * RATE);
    const n = Math.min(this.data.length - offset, Math.round((attack + 6 * decay) * RATE));
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE, env = Math.min(1, t / attack, (n - i - 1) / 70);
      phase += (hz + sweep * Math.exp(-4.5 * t / decay)) * TAU / RATE;
      this.data[i + offset]! += Math.sin(phase) * Math.exp(-t / decay) * env * volume;
    }
    return this;
  }

  noise(start: number, volume: number, decay: number, cutoff: number, high = 0, attack = 0.0004): this {
    const offset = Math.round(start * RATE);
    const n = Math.min(this.data.length - offset, Math.round((attack + 6 * decay) * RATE));
    let low = 0, slow = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE, env = Math.min(1, t / attack, (n - i - 1) / 70);
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      low += (this.seed / 2147483648 - 1 - low) * cutoff;
      slow += (low - slow) * high;
      this.data[i + offset]! += (low - slow) * Math.exp(-t / decay) * env * volume;
    }
    return this;
  }

  strike(at: number, hz: number, gain: number): this {
    return this.noise(at, gain, 0.009, 0.92, 0.14)
      .tone(at, hz, gain * 0.42, 0.018, 240)
      .tone(at + 0.003, hz * 2.283, gain * 0.26, 0.029);
  }
}

function discharge(id: Firearm): AudioBuffer {
  const [base, crack, bright, decay, bolt] = profiles[id];
  const out = new Sample(decay * 4 + 0.125)
    .tone(0, base, 0.76 * crack, decay, 211)
    .tone(0, base * 2.47, 0.49 * crack, decay * 0.43, 360)
    .noise(0, 1.14 * crack, 0.016, bright, bright * 0.28)
    .noise(0.004, 1.29 * crack, decay * 0.81, bright * 0.44, 0.029)
    .noise(0.012, 1.36 * crack, decay * 1.32, 0.073)
    .strike(bolt * 0.59, base * 16, 0.23)
    .strike(bolt, base * 9, 0.32);
  if (id === 'rail') {
    out.tone(0.003, 212, 0.53, 0.155, 1750).tone(0.032, 94, 0.42, 0.227, 880)
      .tone(0.038, 1700, 0.12, 0.18, -1190);
  } else if (id === 'mpx' || id === 'm4') {
    out.tone(0.001, base * 3.1, 0.28, 0.021, 480);
  } else if (id === 'vulcan') {
    out.strike(0.056, 405, 0.28).tone(0.029, 72, 0.39, 0.07, 140);
  }
  for (let i = 0; i < out.data.length; i++) out.data[i] = Math.tanh(out.data[i]! * 1.21);
  return out.buffer;
}

function phrase(...notes: number[]): AudioBuffer {
  const sample = new Sample(0.45 + notes.length * 0.081);
  notes.forEach((f, i) => sample.tone(i * 0.081, f, 0.43, 0.09, 0, 0.005)
    .tone(i * 0.081, f * 2.001, 0.16, 0.048, 0, 0.002));
  return sample.buffer;
}

export function soundBank(): Record<Sound, AudioBuffer> {
  const bank = {} as Record<Sound, AudioBuffer>;
  for (const id of FIREARMS) bank[id] = discharge(id);
  bank.knife = new Sample(0.36).noise(0, 1.83, 0.076, 0.29, 0.044, 0.062)
    .noise(0.059, 0.71, 0.055, 0.61, 0.11, 0.026).tone(0.043, 209, 0.31, 0.052, 360, 0.032)
    .tone(0.086, 2269, 0.092, 0.077, 385).buffer;
  bank.release = new Sample(0.17).strike(0, 1860, 0.62).strike(0.022, 935, 0.31)
    .noise(0.038, 0.42, 0.034, 0.38, 0.12).buffer;
  bank.seat = new Sample(0.26).tone(0, 113, 0.71, 0.042, 250).noise(0, 1.23, 0.029, 0.28)
    .strike(0.011, 712, 0.6).strike(0.038, 1780, 0.29).buffer;
  bank.rack = new Sample(0.245).noise(0, 0.56, 0.058, 0.74, 0.12)
    .strike(0, 690, 0.37).strike(0.076, 1280, 0.8).tone(0.078, 205, 0.47, 0.027, 180).buffer;
  bank.stone = new Sample(0.263).noise(0, 1.17, 0.053, 0.15).tone(0, 96, 0.42, 0.033, 172)
    .noise(0.044, 0.55, 0.037, 0.71, 0.34).buffer;
  bank.wood = new Sample(0.26).tone(0, 159, 0.62, 0.053, 130).tone(0, 368, 0.27, 0.03)
    .noise(0.005, 1.09, 0.037, 0.32).noise(0.055, 0.51, 0.042, 0.19).buffer;
  bank.metal = new Sample(0.31).tone(0, 112, 0.53, 0.044, 170).noise(0, 1.13, 0.032, 0.26)
    .strike(0.006, 410, 0.46).tone(0.024, 1238, 0.14, 0.072).buffer;
  bank.hit = new Sample(0.23).tone(0, 119, 0.72, 0.043, 310).noise(0, 1.75, 0.044, 0.19).buffer;
  bank.dink = new Sample(0.32).strike(0, 2239, 0.9).tone(0, 3386, 0.42, 0.057).tone(0, 1611, 0.38, 0.08).buffer;
  bank.hurt = new Sample(0.31).tone(0, 57, 0.75, 0.086, 194).noise(0, 1.44, 0.072, 0.19).buffer;
  bank.tick = phrase(784); bank.go = phrase(1046, 1568);
  bank.kill = phrase(523, 784); bank.clear = phrase(392, 523, 784);
  bank.unlock = phrase(784, 988); bank.level = phrase(523, 659, 784, 1046);
  // A handful of coins hitting stone, no two landing alike.
  const coins = new Sample(0.62);
  for (let i = 0; i < 9; i++) {
    const at = 0.02 + i * 0.041 + (i % 3) * 0.013, hz = 3150 + (i * 733) % 1500, loud = 0.3 * (1 - i * 0.075);
    coins.tone(at, hz, loud, 0.05).tone(at, hz * 1.51, loud * 0.6, 0.032).noise(at, loud * 0.8, 0.005, 0.95, 0.4);
  }
  bank.coins = coins.buffer;
  bank.heal = new Sample(0.42).tone(0, 659, 0.34, 0.09, 0, 0.012).tone(0.075, 880, 0.36, 0.11, 0, 0.012).buffer;
  bank.power = new Sample(0.8).tone(0, 196, 0.4, 0.2, 320, 0.02).tone(0.05, 392, 0.3, 0.2, 260, 0.02)
    .tone(0.17, 784, 0.32, 0.17, 0, 0.01).tone(0.25, 1175, 0.26, 0.15, 0, 0.01).buffer;
  bank.pad = new Sample(0.5).tone(0, 210, 0.7, 0.13, -130, 0.004).tone(0.01, 420, 0.3, 0.16, 560, 0.01)
    .noise(0, 0.9, 0.11, 0.22, 0.05, 0.02).buffer;
  bank.slide = new Sample(0.5).noise(0, 1.25, 0.15, 0.2, 0.05, 0.035).noise(0.05, 0.4, 0.12, 0.55, 0.25, 0.05).buffer;
  bank.multi = new Sample(0.75).tone(0, 98, 0.5, 0.16, 90, 0.004).tone(0, 587, 0.3, 0.1, 0, 0.004)
    .tone(0.07, 880, 0.32, 0.12, 0, 0.004).tone(0.14, 1175, 0.34, 0.19, 0, 0.004).buffer;
  bank.win = phrase(523, 659, 784, 1046, 1318); bank.lose = phrase(440, 392, 330);
  return bank;
}

/** Exactly 32 subdivisions in both loops, so boss and combat can crossfade on beat.
 * Percussion stays tonal: noise bursts read as gunfire during warmup. */
export function score(boss: boolean): AudioBuffer {
  const beat = 0.125;
  const out = new Sample(beat * 32);
  const roots = boss ? [41.203, 41.203, 43.654, 48.999] : [55, 55, 65.406, 48.999];
  for (let i = 0; i < 32; i++) {
    const t = i * beat, root = roots[i >> 3]!;
    if (i % 4 === 0) out.tone(t, 46, 0.48, 0.09, 28, 0.004);
    if (i % 8 === 4) out.tone(t, 92, 0.16, 0.07, 0, 0.006).tone(t, 184, 0.07, 0.045, 0, 0.004);
    if (i % 4 === 2 || (boss && i % 2 === 1)) out.tone(t, root * 8, 0.055, 0.035, 0, 0.003);
    if (i % 4 === 0 || i % 8 === 3 || (boss && i % 4 === 2)) {
      out.tone(t, root * 2, 0.29, 0.128, 0, 0.011).tone(t, root * 3, 0.09, 0.069, 0, 0.01);
    }
    if (i % 8 === 6) out.tone(t, root * (boss ? 6 : 8), 0.14, 0.138, 0, 0.021);
  }
  return out.buffer;
}
