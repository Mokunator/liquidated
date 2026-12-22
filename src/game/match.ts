import {
  BUY_TIME,
  ROUND_END_TIME,
  ROUND_TIME,
  ROUNDS_TO_WIN,
  WIPE_BEAT,
} from './constants.ts';
import { lossBonus, winBonus } from './economy.ts';
import { BUY_ZONE_Z } from './constants.ts';
import type { RoundPhase, TeamId } from './types.ts';

export type MatchTickEvent = 'none' | 'live' | 'round_end' | 'next_buy' | 'match';

export interface RoundTally {
  emeraldAlive: number;
  crimsonAlive: number;
  emeraldDamage: number;
  crimsonDamage: number;
}

export function inBuyZone(team: TeamId, z: number): boolean {
  return team === 'emerald' ? z <= -BUY_ZONE_Z : z >= BUY_ZONE_Z;
}

export function formatClock(seconds: number): string {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function decideRoundWinner(tally: RoundTally): TeamId | 'draw' {
  if (tally.emeraldAlive !== tally.crimsonAlive) {
    return tally.emeraldAlive > tally.crimsonAlive ? 'emerald' : 'crimson';
  }
  if (tally.emeraldDamage !== tally.crimsonDamage) {
    return tally.emeraldDamage > tally.crimsonDamage ? 'emerald' : 'crimson';
  }
  return 'draw';
}

export class MatchClock {
  phase: RoundPhase = 'buy';
  phaseTime = BUY_TIME;
  round = 1;
  scoreEmerald = 0;
  scoreCrimson = 0;
  lossEmerald = 0;
  lossCrimson = 0;
  wipeBeat = 0;
  roundWinner: TeamId | 'draw' | null = null;
  matchWinner: TeamId | 'draw' | null = null;
  banner = '';
  lastWinBonus = 0;
  lastLossBonusEmerald = 0;
  lastLossBonusCrimson = 0;

  start(): void {
    this.scoreEmerald = 0;
    this.scoreCrimson = 0;
    this.lossEmerald = 0;
    this.lossCrimson = 0;
    this.round = 1;
    this.matchWinner = null;
    this.beginBuy();
  }

  beginBuy(): void {
    this.phase = 'buy';
    this.phaseTime = BUY_TIME;
    this.wipeBeat = 0;
    this.roundWinner = null;
    this.banner = `BUY PHASE — ${formatClock(this.phaseTime)}`;
  }

  beginLive(): void {
    this.phase = 'live';
    this.phaseTime = ROUND_TIME;
    this.wipeBeat = 0;
    this.banner = `ROUND ${this.round} — ${formatClock(this.phaseTime)}`;
  }

  noteWipe(): void {
    if (this.phase !== 'live' || this.wipeBeat > 0) return;
    this.wipeBeat = WIPE_BEAT;
  }

  hudLine(): string {
    if (this.phase === 'buy') return `BUY PHASE — ${formatClock(this.phaseTime)}`;
    if (this.phase === 'live') return `ROUND ${this.round} — ${formatClock(this.phaseTime)}`;
    if (this.phase === 'round_end') return this.banner;
    if (this.phase === 'match') {
      if (this.matchWinner === 'emerald') return 'EMERALD WINS THE MATCH';
      if (this.matchWinner === 'crimson') return 'CRIMSON WINS THE MATCH';
      return 'MATCH DRAW';
    }
    return this.banner;
  }

  tick(dt: number, tally: RoundTally): MatchTickEvent {
    if (this.phase === 'match' || this.phase === 'lobby' || this.phase === 'countdown') return 'none';

    if (this.phase === 'buy') {
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      this.banner = this.hudLine();
      if (this.phaseTime <= 0) {
        this.beginLive();
        return 'live';
      }
      return 'none';
    }

    if (this.phase === 'live') {
      if (tally.emeraldAlive <= 0 || tally.crimsonAlive <= 0) this.noteWipe();
      if (this.wipeBeat > 0) {
        this.wipeBeat = Math.max(0, this.wipeBeat - dt);
        this.phaseTime = Math.max(0, this.phaseTime - dt * 0.35);
        this.banner = this.hudLine();
        if (this.wipeBeat <= 0) return this.finishRound(tally);
        return 'none';
      }
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      this.banner = this.hudLine();
      if (this.phaseTime <= 0) return this.finishRound(tally);
      return 'none';
    }

    if (this.phase === 'round_end') {
      this.phaseTime = Math.max(0, this.phaseTime - dt);
      if (this.phaseTime <= 0) {
        if (this.scoreEmerald >= ROUNDS_TO_WIN || this.scoreCrimson >= ROUNDS_TO_WIN) {
          this.phase = 'match';
          this.phaseTime = 0;
          this.matchWinner =
            this.scoreEmerald === this.scoreCrimson ? 'draw' : this.scoreEmerald > this.scoreCrimson ? 'emerald' : 'crimson';
          this.banner = this.hudLine();
          return 'match';
        }
        this.round += 1;
        this.beginBuy();
        return 'next_buy';
      }
    }
    return 'none';
  }

  finishRound(tally: RoundTally): MatchTickEvent {
    const winner = decideRoundWinner(tally);
    this.roundWinner = winner;
    this.lastWinBonus = 0;
    this.lastLossBonusEmerald = 0;
    this.lastLossBonusCrimson = 0;
    if (winner === 'emerald') {
      this.scoreEmerald += 1;
      this.lossEmerald = 0;
      this.lossCrimson += 1;
      this.lastWinBonus = winBonus();
      this.lastLossBonusCrimson = lossBonus(this.lossCrimson);
      this.banner = `EMERALD WINS ROUND ${this.round}`;
    } else if (winner === 'crimson') {
      this.scoreCrimson += 1;
      this.lossCrimson = 0;
      this.lossEmerald += 1;
      this.lastWinBonus = winBonus();
      this.lastLossBonusEmerald = lossBonus(this.lossEmerald);
      this.banner = `CRIMSON WINS ROUND ${this.round}`;
    } else {
      this.lossEmerald += 1;
      this.lossCrimson += 1;
      this.lastLossBonusEmerald = lossBonus(this.lossEmerald);
      this.lastLossBonusCrimson = lossBonus(this.lossCrimson);
      this.banner = `ROUND ${this.round} DRAW`;
    }
    this.phase = 'round_end';
    this.phaseTime = ROUND_END_TIME;
    this.wipeBeat = 0;
    return 'round_end';
  }
}
