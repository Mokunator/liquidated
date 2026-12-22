export type MusicMood = 'off' | 'break' | 'combat' | 'boss';

const NOTE = {
  A1: 55,
  C2: 65.41,
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  G2: 98,
  A2: 110,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196,
  A3: 220,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392,
  A4: 440,
  C5: 523.25,
  E5: 659.25,
  A5: 880,
} as const;

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private listenerReady = false;
  private ambient: AudioBufferSourceNode | null = null;
  private reverb: ConvolverNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicMood: MusicMood = 'off';
  private musicStep = 0;
  private nextNoteTime = 0;
  private musicPaused = false;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.startAmbient();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.32;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 4.5;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.noise = this.makeNoise(ctx);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.18;
    this.reverb.connect(wet);
    wet.connect(this.master);
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.0;
    this.musicGain.connect(this.master);
    this.listenerReady = true;
    this.startAmbient();
  }

  setListener(x: number, y: number, z: number, yaw: number, pitch: number): void {
    if (!this.ctx || !this.listenerReady) return;
    const l = this.ctx.listener;
    const fx = -Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = fx;
      l.forwardY.value = fy;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  setVolume(v: number): void {
    if (this.master) this.master.gain.value = Math.max(0, Math.min(1, v)) * 0.32;
  }

  startMusic(mood: MusicMood = 'combat'): void {
    this.unlock();
    if (!this.ctx || !this.musicGain) return;
    this.musicMood = mood === 'off' ? 'combat' : mood;
    this.musicPaused = false;
    this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicGain.gain.setTargetAtTime(this.moodGain(this.musicMood), this.ctx.currentTime, 0.08);
    if (this.musicTimer == null) {
      this.musicStep = 0;
      this.nextNoteTime = this.ctx.currentTime + 0.05;
      this.musicTimer = window.setInterval(() => this.scheduleMusic(), 25);
    }
  }

  setMusicMood(mood: MusicMood): void {
    if (mood === 'off') {
      this.stopMusic();
      return;
    }
    if (this.musicMood === 'off' || this.musicTimer == null) {
      this.startMusic(mood);
      return;
    }
    this.musicMood = mood;
    if (this.ctx && this.musicGain && !this.musicPaused) {
      this.musicGain.gain.setTargetAtTime(this.moodGain(mood), this.ctx.currentTime, 0.12);
    }
  }

  setMusicPaused(paused: boolean): void {
    this.musicPaused = paused;
    if (!this.ctx || !this.musicGain) return;
    const target = paused || this.musicMood === 'off' ? 0.0 : this.moodGain(this.musicMood);
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  stopMusic(): void {
    this.musicMood = 'off';
    this.musicPaused = false;
    if (this.musicTimer != null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
    }
  }

  gunshot(x: number, y: number, z: number, kind: string, local: boolean): void {
    if (!this.ctx || !this.master || !this.noise) return;
    if (kind === 'knife') {
      this.whoosh(x, y, z, local);
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dest = local ? this.master : this.panner(x, y, z);
    const pitch = 1 + (Math.random() * 0.1 - 0.05);
    const heavy = kind === 'deagle' || kind === 'rail' || kind === 'vulcan' || kind === 'scatter' || kind === 'swan';
    this.slapback(dest, t, heavy ? 0.3 : kind === 'mpx' || kind === 'm4' || kind === 'needle' ? 0.12 : 0.18);
    if (kind === 'g18') {
      this.noiseBurst(dest, t, 0.038, 0.62, 3400 * pitch, 1.35);
      this.sweep(dest, t, 190 * pitch, 70 * pitch, 0.055, 0.42);
      this.tone(dest, t + 0.012, 2100 * pitch, 0.022, 0.12, 'square');
      this.mechClick(dest, t + 0.018, 1680 * pitch, 0.08);
    } else if (kind === 'smg') {
      this.noiseBurst(dest, t, 0.048, 0.74, 2700 * pitch, 1.15);
      this.sweep(dest, t, 168 * pitch, 58 * pitch, 0.07, 0.52);
      this.tone(dest, t + 0.016, 1860 * pitch, 0.026, 0.15, 'square');
      this.mechClick(dest, t + 0.02, 1420 * pitch, 0.07);
    } else if (kind === 'mpx') {
      this.noiseBurst(dest, t, 0.07, 0.38, 980 * pitch, 0.7);
      this.sweep(dest, t, 92 * pitch, 40 * pitch, 0.09, 0.34);
      this.tone(dest, t + 0.02, 540 * pitch, 0.03, 0.08, 'triangle');
      this.mechClick(dest, t + 0.024, 880 * pitch, 0.09);
    } else if (kind === 'm4') {
      this.noiseBurst(dest, t, 0.058, 0.5, 1320 * pitch, 0.78);
      this.sweep(dest, t, 108 * pitch, 44 * pitch, 0.1, 0.4);
      this.tone(dest, t + 0.022, 860 * pitch, 0.028, 0.11, 'square');
      this.mechClick(dest, t + 0.03, 760 * pitch, 0.08);
    } else if (kind === 'sniper' || kind === 'rail') {
      this.noiseBurst(dest, t, 0.16, 1.08, 1680 * pitch, 0.62);
      this.sweep(dest, t, 64 * pitch, 18 * pitch, 0.26, 1.02);
      this.tone(dest, t + 0.02, 1480 * pitch, 0.08, 0.16, 'sawtooth');
      this.tone(dest, t + 0.04, 380 * pitch, 0.07, 0.2, 'square');
      this.mechClick(dest, t + 0.08, 520 * pitch, 0.12);
    } else if (kind === 'deagle') {
      this.noiseBurst(dest, t, 0.11, 1.08, 2300 * pitch, 0.88);
      this.sweep(dest, t, 78 * pitch, 22 * pitch, 0.22, 0.98);
      this.tone(dest, t + 0.018, 1540 * pitch, 0.045, 0.22, 'square');
      this.mechClick(dest, t + 0.05, 640 * pitch, 0.1);
    } else if (kind === 'vulcan') {
      this.noiseBurst(dest, t, 0.07, 0.92, 1750 * pitch, 0.72);
      this.sweep(dest, t, 88 * pitch, 28 * pitch, 0.12, 0.78);
      this.tone(dest, t + 0.014, 420 * pitch, 0.04, 0.18, 'sawtooth');
      this.mechClick(dest, t + 0.022, 980 * pitch, 0.11);
    } else if (kind === 'rifle') {
      this.noiseBurst(dest, t, 0.082, 0.96, 2050 * pitch, 0.92);
      this.sweep(dest, t, 92 * pitch, 28 * pitch, 0.15, 0.84);
      this.tone(dest, t + 0.016, 620 * pitch, 0.038, 0.18, 'square');
      this.mechClick(dest, t + 0.028, 740 * pitch, 0.09);
    } else if (kind === 'needle') {
      this.noiseBurst(dest, t, 0.028, 0.42, 4200 * pitch, 1.6);
      this.sweep(dest, t, 240 * pitch, 90 * pitch, 0.04, 0.28);
      this.tone(dest, t + 0.008, 2600 * pitch, 0.018, 0.1, 'square');
    } else if (kind === 'scatter') {
      this.noiseBurst(dest, t, 0.12, 1.12, 1600 * pitch, 0.7);
      this.sweep(dest, t, 70 * pitch, 20 * pitch, 0.2, 1.0);
      this.tone(dest, t + 0.02, 380 * pitch, 0.06, 0.2, 'sawtooth');
      this.mechClick(dest, t + 0.06, 480 * pitch, 0.12);
    } else if (kind === 'burst') {
      this.noiseBurst(dest, t, 0.05, 0.8, 2200 * pitch, 1.0);
      this.sweep(dest, t, 120 * pitch, 40 * pitch, 0.08, 0.6);
      this.tone(dest, t + 0.014, 980 * pitch, 0.03, 0.14, 'square');
    } else if (kind === 'arc') {
      this.noiseBurst(dest, t, 0.09, 0.7, 2800 * pitch, 0.55);
      this.tone(dest, t, 1640 * pitch, 0.08, 0.16, 'sawtooth');
      this.tone(dest, t + 0.03, 820 * pitch, 0.1, 0.12, 'square');
      this.sweep(dest, t, 420 * pitch, 80 * pitch, 0.12, 0.4);
    } else if (kind === 'swan') {
      this.noiseBurst(dest, t, 0.18, 1.15, 1200 * pitch, 0.55);
      this.sweep(dest, t, 52 * pitch, 16 * pitch, 0.28, 1.08);
      this.tone(dest, t + 0.02, 220 * pitch, 0.1, 0.22, 'sawtooth');
      this.tone(dest, t + 0.05, 980 * pitch, 0.06, 0.12, 'square');
    } else {
      this.noiseBurst(dest, t, 0.052, 0.84, 3180 * pitch, 1.22);
      this.sweep(dest, t, 136 * pitch, 46 * pitch, 0.078, 0.5);
      this.tone(dest, t + 0.024, 1480 * pitch, 0.028, 0.14, 'square');
      this.mechClick(dest, t + 0.03, 1240 * pitch, 0.07);
    }
  }

  countdown(go: boolean): void {
    if (go) this.blip(880, 0.16, 0.22, 'square');
    else this.blip(220, 0.09, 0.16, 'triangle');
  }

  footstep(x: number, y: number, z: number, local: boolean, left = true): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dest = local ? this.master : this.panner(x, y, z);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = left ? 380 : 460;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(local ? 0.16 : 0.26, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(filter);
    filter.connect(gain);
    if (local) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = left ? -0.18 : 0.18;
      gain.connect(pan);
      pan.connect(dest);
    } else {
      gain.connect(dest);
    }
    src.start(t);
    src.stop(t + 0.08);
  }

  headshot(): void {
    this.blip(1980, 0.07, 0.24, 'square');
    this.blip(2640, 0.04, 0.14, 'sine');
    this.blip(880, 0.03, 0.08, 'triangle');
  }

  hitmarker(kill: boolean): void {
    this.blip(kill ? 720 : 980, 0.04, 0.12, 'square');
  }

  bodyHit(): void {
    this.blip(140, 0.07, 0.2, 'sine');
    this.blip(90, 0.09, 0.14, 'triangle');
  }

  reloadClick(stage: 0 | 1 | 2 | 3, kind = 'pistol'): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const dest = this.master;
    const t = this.ctx.currentTime;
    const heavy = kind === 'vulcan' || kind === 'deagle' || kind === 'rail' || kind === 'rifle' || kind === 'scatter' || kind === 'swan';
    const suppressed = kind === 'mpx' || kind === 'm4';
    const magPitch = kind === 'g18' || kind === 'smg' || kind === 'needle' ? 1.18 : heavy ? 0.82 : 1;
    if (stage === 0) {
      this.mechClick(dest, t, 1240 * magPitch, 0.12);
      this.noiseBurst(dest, t, 0.05, 0.16, 2100 * magPitch, 1.1);
      this.tone(dest, t, 280 * magPitch, 0.05, 0.08, 'triangle');
    } else if (stage === 1) {
      this.noiseBurst(dest, t, 0.09, 0.22, 1500 * magPitch, 0.8);
      this.sweep(dest, t, 420 * magPitch, 180 * magPitch, 0.08, 0.12);
      this.mechClick(dest, t + 0.04, 760 * magPitch, 0.1);
    } else if (stage === 2) {
      this.tone(dest, t, heavy ? 110 : 150, 0.09, 0.2, 'sine');
      this.mechClick(dest, t + 0.02, 340 * magPitch, 0.14);
      this.noiseBurst(dest, t, 0.06, 0.18, 900 * magPitch, 0.7);
    } else {
      const rack = suppressed ? 640 : heavy ? 520 : 860;
      this.mechClick(dest, t, rack * magPitch, 0.16);
      this.noiseBurst(dest, t, 0.07, 0.2, 1800 * magPitch, 0.9);
      this.tone(dest, t + 0.03, rack * 1.6 * magPitch, 0.04, 0.1, 'square');
      if (kind === 'rail') this.tone(dest, t + 0.05, 1180, 0.08, 0.1, 'sawtooth');
    }
  }

  killChime(headshot: boolean): void {
    this.blip(headshot ? 880 : 660, 0.08, 0.16, 'sine');
    this.blip(headshot ? 1320 : 990, 0.1, 0.12, 'triangle');
  }

  liquidate(kind: string, headshot: boolean): void {
    this.killChime(headshot);
    if (kind === 'scalper') {
      this.blip(1480, 0.05, 0.12, 'square');
      this.blip(1960, 0.07, 0.08, 'triangle');
    } else if (kind === 'bruiser') {
      this.blip(90, 0.14, 0.22, 'sine');
      this.blip(180, 0.1, 0.12, 'sawtooth');
    } else if (kind === 'sniper') {
      this.blip(1760, 0.08, 0.14, 'sine');
      this.blip(2340, 0.05, 0.08, 'triangle');
    } else if (kind === 'maker') {
      this.blip(110, 0.22, 0.24, 'sawtooth');
      this.blip(220, 0.18, 0.16, 'square');
      this.blip(880, 0.12, 0.1, 'sine');
    }
  }

  weaponUnlock(): void {
    this.blip(392, 0.1, 0.14, 'triangle');
    this.blip(523, 0.14, 0.14, 'sine');
    this.blip(784, 0.18, 0.12, 'sine');
    this.blip(1046, 0.22, 0.1, 'triangle');
  }

  waveClear(): void {
    this.blip(523, 0.1, 0.16, 'sine');
    this.blip(784, 0.14, 0.14, 'triangle');
    this.blip(1046, 0.18, 0.12, 'sine');
  }

  levelUp(): void {
    this.blip(660, 0.1, 0.16, 'square');
    this.blip(990, 0.16, 0.14, 'sine');
  }

  whiz(): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800, t);
    filter.frequency.exponentialRampToValueAtTime(900, t + 0.09);
    filter.Q.value = 2.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
    src.stop(t + 0.11);
  }

  drawClick(): void {
    this.blip(520, 0.04, 0.12, 'square');
    this.blip(240, 0.05, 0.08, 'triangle');
  }

  dryFire(): void {
    this.blip(180, 0.03, 0.1, 'square');
    this.blip(90, 0.04, 0.08, 'triangle');
  }

  hurt(headshot = false): void {
    this.blip(headshot ? 260 : 180, 0.08, 0.22, 'sawtooth');
    if (headshot) this.blip(1400, 0.04, 0.1, 'square');
  }

  private moodGain(mood: MusicMood): number {
    if (mood === 'break') return 0.16;
    if (mood === 'boss') return 0.28;
    if (mood === 'combat') return 0.22;
    return 0;
  }

  private scheduleMusic(): void {
    if (!this.ctx || this.musicMood === 'off' || this.musicPaused) return;
    const stepDur = this.musicMood === 'boss' ? 60 / 132 / 4 : this.musicMood === 'break' ? 60 / 84 / 4 : 60 / 112 / 4;
    while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
      this.playMusicStep(this.musicStep, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.musicStep += 1;
    }
  }

  private playMusicStep(step: number, t: number, stepDur: number): void {
    if (!this.musicGain) return;
    const i = step % 16;
    const bar = Math.floor(step / 16) % 4;
    if (this.musicMood === 'break') {
      if (i === 0) this.musicTone(t, bar % 2 === 0 ? NOTE.A2 : NOTE.F2, stepDur * 7.5, 0.09, 'sine');
      if (i === 0 || i === 8) this.musicTone(t, bar % 2 === 0 ? NOTE.E3 : NOTE.C3, stepDur * 6, 0.05, 'triangle');
      if (i % 4 === 0) this.musicTone(t, [NOTE.A4, NOTE.C5, NOTE.E5, NOTE.G4][(i / 4 + bar) % 4]!, stepDur * 1.6, 0.035, 'sine');
      return;
    }
    const bassCombat = [NOTE.A1, NOTE.A1, 0, NOTE.A1, NOTE.F2, 0, NOTE.C2, 0, NOTE.G2, 0, NOTE.G2, 0, NOTE.E2, 0, NOTE.D2, 0];
    const bassBoss = [NOTE.A1, 0, NOTE.A1, NOTE.C2, NOTE.A1, 0, NOTE.G2, NOTE.E2, NOTE.F2, 0, NOTE.F2, NOTE.A1, NOTE.E2, NOTE.D2, NOTE.C2, NOTE.E2];
    const arpCombat = [NOTE.A4, NOTE.C5, NOTE.E5, NOTE.A5, NOTE.E5, NOTE.C5, NOTE.A4, NOTE.G4, NOTE.A4, NOTE.C5, NOTE.E5, NOTE.G4, NOTE.E5, NOTE.C5, NOTE.A4, NOTE.E4];
    const arpBoss = [NOTE.A4, NOTE.E5, NOTE.A5, NOTE.E5, NOTE.C5, NOTE.A4, NOTE.G4, NOTE.E4, NOTE.F3, NOTE.A4, NOTE.C5, NOTE.F3, NOTE.E4, NOTE.G4, NOTE.A4, NOTE.C5];
    const bass = (this.musicMood === 'boss' ? bassBoss : bassCombat)[i]!;
    if (bass) this.musicTone(t, bass, stepDur * 1.7, this.musicMood === 'boss' ? 0.16 : 0.13, 'sawtooth');
    if (i % 2 === 0) this.musicHat(t, i % 4 === 0 ? 0.05 : 0.03);
    if (this.musicMood === 'boss' && i % 4 === 0) this.musicTone(t, NOTE.A1, stepDur * 0.8, 0.1, 'sine');
    const arp = (this.musicMood === 'boss' ? arpBoss : arpCombat)[(i + bar) % 16]!;
    if (i % 2 === 1 || this.musicMood === 'boss') this.musicTone(t, arp, stepDur * 0.9, 0.045, 'square');
    if (i === 0) this.musicTone(t, bar % 2 === 0 ? NOTE.A3 : NOTE.F3, stepDur * 8, 0.04, 'triangle');
  }

  private musicTone(t: number, freq: number, dur: number, vol: number, type: OscillatorType): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = type === 'sawtooth' ? 420 : 2400;
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private musicHat(t: number, vol: number): void {
    if (!this.ctx || !this.musicGain || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicGain);
    src.start(t);
    src.stop(t + 0.05);
  }

  private startAmbient(): void {
    if (!this.ctx || !this.master || !this.noise || this.ambient) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.045;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.ambient = src;
  }

  private whoosh(x: number, y: number, z: number, local: boolean): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dest = local ? this.master : this.panner(x, y, z);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const pitch = 1 + (Math.random() * 0.08 - 0.04);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2400 * pitch;
    filter.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.34, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    this.tone(dest, t, 2650 * pitch, 0.05, 0.12, 'triangle');
    this.tone(dest, t + 0.03, 1480 * pitch, 0.06, 0.08, 'sine');
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(t);
    src.stop(t + 0.13);
  }

  private mechClick(dest: AudioNode, t: number, freq: number, vol: number): void {
    this.tone(dest, t, freq, 0.028, vol, 'square');
    this.tone(dest, t + 0.008, freq * 0.55, 0.04, vol * 0.55, 'triangle');
  }

  private noiseBurst(
    dest: AudioNode,
    t: number,
    dur: number,
    vol: number,
    freq: number,
    q: number,
  ): void {
    if (!this.ctx || !this.noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1 + (Math.random() * 0.08 - 0.04);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private sweep(dest: AudioNode, t: number, from: number, to: number, dur: number, vol: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private slapback(dest: AudioNode, t: number, delay: number): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const send = this.ctx.createGain();
    send.gain.value = 0.22;
    this.noiseBurst(send, t + delay, 0.16, 0.28, 900, 0.6);
    if (this.reverb) send.connect(this.reverb);
    else send.connect(dest);
  }

  private tone(
    dest: AudioNode,
    t: number,
    freq: number,
    dur: number,
    vol: number,
    type: OscillatorType,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.45), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private makeImpulse(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.36);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
      }
    }
    return buf;
  }

  private blip(freq: number, dur: number, vol: number, type: OscillatorType): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private panner(x: number, y: number, z: number): AudioNode {
    const ctx = this.ctx!;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 90;
    p.maxDistance = 2400;
    p.rolloffFactor = 1.1;
    if (p.positionX) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else {
      p.setPosition(x, y, z);
    }
    p.connect(this.master!);
    return p;
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }
}
