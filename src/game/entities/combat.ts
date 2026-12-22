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

export function applyDamage(target: DamageTarget, amount: number, out: DamageResult = { applied: 0, killed: false }): DamageResult {
  out.applied = 0;
  out.killed = false;
  if (target.isDead || !target.alive || amount <= 0) return out;
  let dmg = Math.max(0, amount);
  out.applied = Math.min(amount, target.health + target.armor);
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
    out.killed = true;
  }
  return out;
}
