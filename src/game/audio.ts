export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private listenerReady = false;
  private ambient: AudioBufferSourceNode | null = null;
  private reverb: ConvolverNode | null = null;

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

  gunshot(x: number, y: number, z: number, kind: string, local: boolean): void {
    if (!this.ctx || !this.master || !this.noise) return;
    if (kind === 'knife') {
      this.whoosh(x, y, z, local);
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dest = local ? this.master : this.panner(x, y, z);
    const pitch = 1 + (Math.random() * 0.08 - 0.04);
    if (kind === 'smg') {
      this.noiseBurst(dest, t, 0.06, 0.7, 2600 * pitch, 0.9);
      this.tone(dest, t, 90 * pitch, 0.08, 0.4, 'triangle');
    } else if (kind === 'm4') {
      this.noiseBurst(dest, t, 0.07, 0.55, 1800 * pitch, 0.7);
      this.tone(dest, t, 70 * pitch, 0.1, 0.38, 'sine');
    } else if (kind === 'sniper') {
      this.noiseBurst(dest, t, 0.16, 1.05, 1400 * pitch, 0.6);
      this.tone(dest, t, 42 * pitch, 0.22, 0.9, 'sine');
      this.tone(dest, t + 0.04, 280 * pitch, 0.06, 0.2, 'square');
    } else if (kind === 'deagle') {
      this.noiseBurst(dest, t, 0.1, 0.95, 2800 * pitch, 0.9);
      this.tone(dest, t, 70 * pitch, 0.14, 0.7, 'triangle');
    } else if (kind === 'rifle') {
      this.noiseBurst(dest, t, 0.09, 0.95, 2200 * pitch, 0.85);
      this.tone(dest, t, 58 * pitch, 0.14, 0.72, 'sine');
      this.tone(dest, t + 0.018, 420 * pitch, 0.04, 0.18, 'square');
      if (this.reverb) {
        const send = ctx.createGain();
        send.gain.value = 0.35;
        this.noiseBurst(send, t, 0.22, 0.28, 900, 0.5);
        send.connect(this.reverb);
      }
    } else {
      this.noiseBurst(dest, t, 0.07, 0.78, 3400 * pitch, 1.1);
      this.tone(dest, t, 160 * pitch, 0.08, 0.42, 'triangle');
      this.tone(dest, t + 0.03, 980 * pitch, 0.03, 0.16, 'square');
    }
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

  reloadClick(stage: 0 | 1 | 2 | 3): void {
    if (stage === 0) {
      this.blip(240, 0.05, 0.16, 'square');
      this.blip(180, 0.06, 0.1, 'triangle');
    } else if (stage === 1) {
      this.blip(320, 0.05, 0.15, 'square');
      this.blip(520, 0.04, 0.12, 'triangle');
    } else if (stage === 2) {
      this.blip(700, 0.035, 0.16, 'square');
      this.blip(280, 0.05, 0.1, 'triangle');
    } else {
      this.blip(480, 0.04, 0.12, 'square');
    }
  }

  killChime(headshot: boolean): void {
    this.blip(headshot ? 880 : 660, 0.08, 0.16, 'sine');
    this.blip(headshot ? 1320 : 990, 0.1, 0.12, 'triangle');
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
    const len = Math.floor(ctx.sampleRate * 0.28);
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
    const len = ctx.sampleRate * 0.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }
}
