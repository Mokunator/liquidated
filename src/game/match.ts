import { BUY_TIME, COUNTDOWN_TIME, ROUND_TIME } from './constants.ts';
import type { RoundPhase } from './types.ts';

export type MatchTickEvent = 'none' | 'live' | 'buy' | 'wave_clear' | 'timeout';

export function formatClock(seconds: number): string {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class MatchClock {
  phase: RoundPhase = 'countdown';
  phaseTime = COUNTDOWN_TIME;
  round = 1;
  banner = '';
  score = 0;
  multiplier = 1;

  start(multiplier = 1): void {
    this.round = 1;
    this.score = 0;
    this.multiplier = multiplier;
    this.beginCountdown();
  }

  beginCountdown(): void {
    this.phase = 'countdown';
    this.phaseTime = COUNTDOWN_TIME;
    this.banner = '3';
  }

  beginBuy(): void {
    this.phase = 'buy';
    this.phaseTime = BUY_TIME;
    this.banner = `LOADOUT — ${Math.ceil(this.phaseTime)}`;
  }

  beginLive(): void {
    this.phase = 'live';
    this.phaseTime = ROUND_TIME;
    this.banner = `WAVE ${this.round}`;
  }

  beginLiquidated(): void {
    this.phase = 'liquidated';
    this.phaseTime = 0;
    this.banner = 'LIQUIDATED';
  }

  countdownLabel(): string {
    if (this.phaseTime > 2.2) return '3';
    if (this.phaseTime > 1.2) return '2';
    if (this.phaseTime > 0.25) return '1';
    return 'LIQUIDATE!';
  }

  hudLine(): string {
    if (this.phase === 'countdown') return this.countdownLabel();
    if (this.phase === 'buy') return `LOADOUT — ${Math.ceil(this.phaseTime)}`;
    if (this.phase === 'live') return `WAVE ${this.round}`;
    return this.banner;
  }

  tick(dt: number, waveCleared: boolean, playerAlive: boolean): MatchTickEvent {
    if (this.phase === 'countdown') {
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      this.banner = this.countdownLabel();
      if (this.phaseTime <= 0) {
        this.beginLive();
        return 'live';
      }
      return 'none';
    }
    if (this.phase === 'buy') {
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      this.banner = this.hudLine();
      if (this.phaseTime <= 0) {
        this.beginLive();
        return 'live';
      }
      return 'none';
    }
    if (this.phase !== 'live') return 'none';
    if (!playerAlive) {
      this.beginLiquidated();
      return 'none';
    }
    this.phaseTime = Math.max(0, this.phaseTime - dt);
    this.banner = this.hudLine();
    if (waveCleared) return 'wave_clear';
    return 'none';
  }
}
