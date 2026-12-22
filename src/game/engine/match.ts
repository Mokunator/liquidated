import { COUNTDOWN_TIME } from '../constants.ts';

export type MatchPhase = 'lobby' | 'countdown' | 'live' | 'liquidated';
export type MatchTickEvent = 'none' | 'live' | 'wave_clear' | 'death';

export function formatClock(seconds: number): string {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class MatchClock {
  phase: MatchPhase = 'lobby';
  phaseTime = 0;
  round = 1;
  paused = false;
  score = 0;
  multiplier = 1;
  private baseMultiplier = 1;

  get playing(): boolean {
    return this.phase === 'countdown' || this.phase === 'live';
  }

  leave(): void {
    this.phase = 'lobby';
    this.paused = false;
    this.phaseTime = 0;
  }

  start(multiplier = 1): void {
    if (this.playing) return;
    this.round = 1;
    this.score = 0;
    this.paused = false;
    this.baseMultiplier = this.multiplier = multiplier;
    this.phase = 'countdown';
    this.phaseTime = COUNTDOWN_TIME;
  }

  beginLive(): void {
    this.phase = 'live';
    this.phaseTime = 0;
  }

  advance(): void {
    this.round++;
    this.multiplier = this.baseMultiplier * (1 + (this.round - 1) * 0.15);
    this.beginLive();
  }

  countdownLabel(): string {
    if (this.phase === 'countdown') return this.phaseTime > 2 ? '3' : this.phaseTime > 1 ? '2' : '1';
    return this.phase === 'live' && this.round === 1 && this.phaseTime < 0.55 ? 'LIQUIDATE!' : '';
  }

  tick(dt: number, waveCleared: boolean, playerAlive: boolean): MatchTickEvent {
    if (!this.playing || this.paused) return 'none';
    if (!playerAlive) {
      this.phase = 'liquidated';
      this.phaseTime = 0;
      return 'death';
    }
    if (this.phase === 'countdown') {
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      if (this.phaseTime <= 0) {
        this.beginLive();
        return 'live';
      }
      return 'none';
    }
    this.phaseTime += dt;
    if (waveCleared) return 'wave_clear';
    return 'none';
  }
}
