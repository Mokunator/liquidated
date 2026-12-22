export interface DamageTarget {
  alive: boolean;
  isDead: boolean;
  health: number;
  armor: number;
  deaths: number;
  deathTime: number;
}

export interface DamageResult {
  applied: number;
  killed: boolean;
}

export function applyDamage(target: DamageTarget, amount: number): DamageResult {
  if (target.isDead || !target.alive) return { applied: 0, killed: false };
  let dmg = Math.max(0, amount);
  if (target.armor > 0) {
    const absorb = Math.min(target.armor, dmg);
    target.armor -= absorb;
    dmg -= absorb;
  }
  target.health -= dmg;
  target.deathTime = 0;
  if (target.health <= 0) {
    target.health = 0;
    target.alive = false;
    target.isDead = true;
    target.deaths += 1;
    return { applied: amount, killed: true };
  }
  return { applied: amount, killed: false };
}
