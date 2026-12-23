import type { Brush, EnemyKind, WeaponId } from '../types.ts';
import { UNITS_PER_METER } from '../weapons/ballistics.ts';
import { score, soundBank, type Mood, type ReloadCue, type Sound, type Surface } from './synthesis.ts';

class Voice {
  private readonly gain: GainNode;
  private readonly pan: StereoPannerNode;
  private source: AudioBufferSourceNode;
  busy = false;

  constructor(bus: AudioNode) {
    this.gain = new GainNode(bus.context);
    this.pan = new StereoPannerNode(bus.context);
    this.gain.connect(this.pan).connect(bus);
    this.source = this.prepare();
  }

  // Buffer sources are single-use in Web Audio. Replenish in the audio
  // completion event, outside the simulation and render hot paths.
  private prepare(): AudioBufferSourceNode {
    const source = this.gain.context.createBufferSource();
    source.connect(this.gain);
    source.onended = this.recycle;
    return source;
  }

  private recycle = (): void => {
    this.source.disconnect();
    this.source.onended = null;
    this.source = this.prepare();
    this.busy = false;
  };

  play(buffer: AudioBuffer, volume: number, pan: number, rate: number): void {
    this.busy = true;
    this.source.buffer = buffer;
    this.source.playbackRate.value = rate;
    this.pan.pan.value = pan;
    this.gain.gain.value = volume;
    this.source.start();
  }

  dispose(): void {
    this.source.onended = null;
    if (this.busy) this.source.stop();
    this.source.disconnect();
    this.pan.disconnect();
    this.gain.disconnect();
  }
}

const DISTANT = 20, TOTAL = 52;

export class GameAudio {
  private readonly bank = soundBank();
  private readonly music = { combat: score(false), boss: score(true) };
  private readonly voices: Voice[] = [];
  private readonly tracks: AudioBufferSourceNode[] = [];
  private readonly buses: GainNode[] = [];
  private context?: AudioContext;
  private master?: GainNode;
  private volume = 0.65;
  private x = 0;
  private y = 0;
  private z = 0;
  private rightX = 1;
  private rightZ = 0;

  private init(): void {
    const ctx = this.context = new AudioContext({ latencyHint: 'interactive' });
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -17;
    limiter.knee.value = 10;
    limiter.ratio.value = 5.5;
    limiter.attack.value = 0.0025;
    limiter.release.value = 0.115;
    const master = this.master = ctx.createGain();
    master.gain.value = this.volume;
    limiter.connect(master).connect(ctx.destination);
    const dry = ctx.createGain();
    dry.connect(limiter);
    // Three differently damped early reflections, no unstable feedback paths.
    const echo = (seconds: number, pan: number, gain: number, cutoff: number) => {
      const delay = ctx.createDelay(0.4);
      delay.delayTime.value = seconds;
      const wall = ctx.createBiquadFilter();
      wall.type = 'lowpass';
      wall.frequency.value = cutoff;
      const level = ctx.createGain();
      level.gain.value = gain;
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      dry.connect(delay).connect(wall).connect(panner).connect(level).connect(limiter);
    };
    echo(0.079, -0.78, 0.174, 3800);
    echo(0.126, 0.73, 0.115, 2450);
    echo(0.224, -0.28, 0.055, 1560);
    for (let i = 0; i < TOTAL; i++) this.voices.push(new Voice(dry));
    const when = ctx.currentTime + 0.04;
    for (const name of ['combat', 'boss'] as const) {
      const source = ctx.createBufferSource(), channel = ctx.createGain();
      source.buffer = this.music[name];
      source.loop = true;
      channel.gain.value = 0;
      source.connect(channel).connect(limiter);
      this.buses.push(channel);
      this.tracks.push(source);
      source.start(when);
    }
  }

  setListener(x: number, y: number, z: number, yaw: number): void {
    this.x = x; this.y = y; this.z = z;
    this.rightX = Math.cos(yaw);
    this.rightZ = -Math.sin(yaw);
  }

  setVolume(value: number): void {
    this.volume = Math.min(1, Math.max(0, value));
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.015);
  }

  private emit(id: Sound, gain: number, rate = 1, pan = 0, distant = false): void {
    if (!this.volume || !this.context || gain < 0.012) return;
    for (let i = distant ? DISTANT : 0; i < (distant ? TOTAL : DISTANT); i++) {
      const voice = this.voices[i]!;
      if (voice.busy) continue;
      voice.play(this.bank[id], gain, pan, rate);
      break;
    }
  }

  private world(id: Sound, x: number, y: number, z: number, gain: number, pitch: number): void {
    const dx = x - this.x, dz = z - this.z;
    const d = Math.hypot(dx, y - this.y, dz);
    const intensity = gain / (1 + (d / (UNITS_PER_METER * 9)) ** 1.6);
    const pan = (dx * this.rightX + dz * this.rightZ) / Math.max(30, d);
    this.emit(id, intensity, pitch, pan, true);
  }

  gunshot(x: number, y: number, z: number, id: WeaponId, local: boolean): void {
    const pitch = 0.95 + Math.random() * 0.1;
    if (local) this.emit(id, 0.74, pitch, 0.06);
    else this.world(id, x, y, z, 0.57, pitch);
  }

  footstep(x: number, y: number, z: number, local: boolean, left: boolean, brushes: readonly Brush[]): void {
    let surface: Surface = 'stone';
    for (const b of brushes) {
      if (Math.abs(b.maxy - y) > 2 || x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue;
      surface = b.surface ?? 'stone';
      break;
    }
    const pitch = (left ? 0.96 : 1.02) + Math.random() * 0.055;
    if (local) this.emit(surface, 0.25, pitch, left ? -0.13 : 0.13);
    else this.world(surface, x, y, z, 0.21, pitch);
  }

  reloadClick(stage: ReloadCue, id: WeaponId): void {
    const weight = id === 'vulcan' || id === 'rail' ? 0.79 : id === 'pistol' || id === 'g18' ? 1.16 : 1;
    this.emit(stage, stage === 'seat' ? 0.64 : 0.51, weight, -0.125);
  }

  drawClick(): void { this.emit('rack', 0.29, 1.26); }
  headshot(): void { this.emit('dink', 0.6); }
  bodyHit(): void { this.emit('hit', 0.5, 0.96 + Math.random() * 0.08); }
  hurt(head: boolean): void { this.emit('hurt', head ? 0.7 : 0.47, head ? 0.92 : 1.03); }
  countdown(go: boolean): void { this.emit(go ? 'go' : 'tick', 0.51); }
  killConfirm(kind: EnemyKind, head: boolean): void { this.emit('kill', 0.38, kind === 'warden' ? 0.72 : head ? 1.25 : 1); }
  waveClear(): void { this.emit('clear', 0.48); }
  weaponUnlock(): void { this.emit('unlock', 0.34); }
  levelUp(): void { this.emit('level', 0.47); }
  coins(x: number, y: number, z: number): void { this.world('coins', x, y, z, 0.42, 0.94 + Math.random() * 0.12); }
  pickup(x: number, y: number, z: number, mine: boolean, big: boolean): void {
    if (mine) this.emit(big ? 'power' : 'heal', big ? 0.5 : 0.42);
    else this.world(big ? 'power' : 'heal', x, y, z, 0.36, 0.94);
  }
  pad(x: number, y: number, z: number, mine: boolean): void {
    if (mine) this.emit('pad', 0.5);
    else this.world('pad', x, y, z, 0.4, 1.05);
  }
  slide(x: number, y: number, z: number, mine: boolean): void {
    if (mine) this.emit('slide', 0.3, 0.95 + Math.random() * 0.1);
    else this.world('slide', x, y, z, 0.3, 1);
  }
  /** Rises with every kill in the chain. */
  multiKill(kills: number): void { this.emit('multi', 0.42, Math.min(1.5, 0.86 + kills * 0.09)); }
  outcome(won: boolean): void { this.emit(won ? 'win' : 'lose', won ? 0.46 : 0.36); }

  unlock(): void {
    if (!this.context && typeof AudioContext !== 'undefined') this.init();
    this.setMusicPaused(false);
  }

  startMusic(mood: Mood): void {
    this.unlock();
    this.setMusicMood(mood);
  }

  setMusicMood(mood: Mood): void {
    if (!this.context) return;
    const time = this.context.currentTime;
    this.buses[0]!.gain.setTargetAtTime(mood === 'combat' ? 0.105 : 0, time, 0.15);
    this.buses[1]!.gain.setTargetAtTime(mood === 'boss' ? 0.16 : 0, time, 0.15);
  }

  setMusicPaused(paused: boolean): void {
    if (!this.context || this.context.state === 'closed') return;
    if (paused) void this.context.suspend().catch(() => {});
    else this.resumeIfInterrupted();
  }

  resumeIfInterrupted(): void {
    const ctx = this.context;
    // WebKit also reports "interrupted" after an app switch. Retry on the
    // next gameplay gesture if the device still requires activation.
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
  }

  stopMusic(): void {
    if (!this.context) return;
    for (const bus of this.buses) bus.gain.setTargetAtTime(0, this.context.currentTime, 0.036);
  }

  dispose(): void {
    for (const voice of this.voices) voice.dispose();
    for (const track of this.tracks) { track.stop(); track.disconnect(); }
    for (const bus of this.buses) bus.disconnect();
    this.master?.disconnect();
    void this.context?.close();
    this.voices.length = this.tracks.length = this.buses.length = 0;
  }
}
