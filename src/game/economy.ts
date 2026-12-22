import {
  HEADSHOT_BONUS,
  KILL_REWARD,
  LOSS_BONUS_BASE,
  LOSS_BONUS_CAP,
  LOSS_BONUS_STEP,
  START_CASH,
  WIN_BONUS,
} from './constants.ts';
import type { WeaponId } from './types.ts';
import { WEAPONS } from './weapons.ts';

export const BUY_IDS: WeaponId[] = ['pistol', 'g18', 'deagle', 'smg', 'mpx', 'rifle', 'm4', 'vulcan', 'rail', 'needle', 'scatter', 'burst', 'arc', 'swan'];

export function startCash(): number {
  return START_CASH;
}

export function killReward(headshot: boolean): number {
  return KILL_REWARD + (headshot ? HEADSHOT_BONUS : 0);
}

export function winBonus(): number {
  return WIN_BONUS;
}

export function lossBonus(streak: number): number {
  const n = Math.max(1, streak);
  return Math.min(LOSS_BONUS_CAP, LOSS_BONUS_BASE + (n - 1) * LOSS_BONUS_STEP);
}

export function weaponPrice(id: WeaponId): number {
  return WEAPONS[id]?.price ?? 0;
}

export function canAfford(cash: number, id: WeaponId): boolean {
  return cash >= weaponPrice(id);
}
