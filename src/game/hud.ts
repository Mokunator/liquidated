import type { Bot } from './bots.ts';
import type { Player } from './player.ts';
import type { DamagePopup, EnemyKind, KillEvent } from './types.ts';
import { killCallout } from './gauntlet.ts';
import { viewportSize } from './mobile.ts';
import * as THREE from 'three';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

export interface ScoreRow {
  name: string;
  team: string;
  kills: number;
  deaths: number;
  headshots: number;
  cash: number;
  alive: boolean;
  you?: boolean;
}

export class Hud {
  private debugEl = el<HTMLDivElement>('debug');
  private netPill = el<HTMLDivElement>('net-pill');
  private killfeed = el<HTMLDivElement>('killfeed');
  private hpVal = el<HTMLSpanElement>('hp-val');
  private apVal = el<HTMLSpanElement>('ap-val');
  private hpBar = el<HTMLElement>('hp-bar');
  private apBar = el<HTMLElement>('ap-bar');
  private ammoMag = el<HTMLSpanElement>('ammo-mag');
  private ammoRes = el<HTMLSpanElement>('ammo-res');
  private cashVal = el<HTMLSpanElement>('cash-val');
  private hpLayer = el<HTMLDivElement>('hp-layer');
  private weaponName = el<HTMLDivElement>('weapon-name');
  private firemode = el<HTMLDivElement>('firemode');
  private scoreYou = el<HTMLSpanElement>('score-you');
  private scoreBot = el<HTMLSpanElement>('score-bot');
  private respawn = el<HTMLDivElement>('respawn');
  private scoreboard = el<HTMLDivElement>('scoreboard');
  private sbBody = el<HTMLTableSectionElement>('sb-body');
  private hitmarker = el<HTMLDivElement>('hitmarker');
  private hurt = el<HTMLDivElement>('hurt');
  private hitDir = el<HTMLDivElement>('hit-dir');
  private reloadHint = el<HTMLDivElement>('reload-hint');
  private reloadBar = el<HTMLElement>('reload-bar');
  private killBanner = el<HTMLDivElement>('kill-banner');
  private killStack = el<HTMLDivElement>('kill-stack');
  private killTag = el<HTMLDivElement>('kill-tag');
  private killName = el<HTMLDivElement>('kill-name');
  private killHead = el<HTMLDivElement>('kill-head');
  private crosshair = el<HTMLDivElement>('crosshair');
  private damageLayer = el<HTMLDivElement>('damage-layer');
  private menu = el<HTMLDivElement>('menu');
  private roundTimer = el<HTMLSpanElement>('round-timer');
  private phaseBanner = el<HTMLDivElement>('alive-line');
  private roundBanner = el<HTMLDivElement>('round-banner');
  private matchEnd = el<HTMLDivElement>('match-end');
  private matchTitle = el<HTMLDivElement>('match-title');
  private matchScore = el<HTMLParagraphElement>('match-score');
  private matchStats = el<HTMLDivElement>('match-stats');
  private scope = el<HTMLDivElement>('scope');
  private extractHint = el<HTMLDivElement>('extract-hint');
  private specHud = el<HTMLDivElement>('spec-hud');
  private specName = el<HTMLDivElement>('spec-name');
  private specCam = el<HTMLButtonElement>('spec-cam');
  private chevronLayer = el<HTMLDivElement>('chevron-layer');
  private slot1 = document.getElementById('slot-1') as HTMLButtonElement | null;
  private slot2 = document.getElementById('slot-2') as HTMLButtonElement | null;
  private slot3 = document.getElementById('slot-3') as HTMLButtonElement | null;
  private popupNodes: HTMLDivElement[] = [];
  private feedNodes: HTMLDivElement[] = [];
  private hpNodes: HTMLDivElement[] = [];
  private hpFills: HTMLElement[] = [];
  private chevrons: HTMLDivElement[] = [];
  showDebug = false;
  hitT = 0;
  hitKill = false;
  hitHead = false;
  private killBannerT = 0;
  private killStreak = 0;
  private killStreakT = 0;

  private lastHp = -1;
  private lastAp = -1;
  private lastMag = -1;
  private lastWeapon = '';
  private lastGap = -1;
  private shownGap = 5;
  private lastTimer = '';
  private lastBanner = '';
  private lastCash = '';
  private lastScoreE = -1;
  private lastScoreC = -1;
  private lastPill = '';
  private lastObjective = '';
  private calloutT = 0;
  private lastHostile = false;
  private debugTick = 0;
  private feedKey = '';
  private proj = new THREE.Vector3();

  constructor() {
    for (let i = 0; i < 16; i++) {
      const n = document.createElement('div');
      n.className = 'dmg hidden';
      this.damageLayer.appendChild(n);
      this.popupNodes.push(n);
    }
    for (let i = 0; i < 6; i++) {
      const n = document.createElement('div');
      n.className = 'feed-item hidden';
      this.killfeed.appendChild(n);
      this.feedNodes.push(n);
    }
    for (let i = 0; i < 12; i++) {
      const n = document.createElement('div');
      n.className = 'ehp hidden';
      const fill = document.createElement('i');
      n.appendChild(fill);
      this.hpLayer.appendChild(n);
      this.hpNodes.push(n);
      this.hpFills.push(fill);
      const chev = document.createElement('div');
      chev.className = 'chevron hidden';
      this.chevronLayer.appendChild(chev);
      this.chevrons.push(chev);
    }
  }

  setMenuVisible(v: boolean): void {
    this.menu.classList.toggle('hidden', !v);
  }

  setMatchEnd(visible: boolean, title: string, score: string, stats = ''): void {
    this.matchEnd.classList.toggle('hidden', !visible);
    this.matchTitle.textContent = title;
    this.matchScore.textContent = score;
    this.matchStats.innerHTML = stats;
  }

  setScope(v: boolean): void {
    this.scope.classList.toggle('hidden', !v);
  }

  setExtractHint(v: boolean): void {
    this.extractHint.classList.toggle('hidden', !v);
  }

  showRoundCallout(title: string, subtitle: string, hold = 2.5): void {
    this.roundBanner.classList.remove('hidden');
    this.roundBanner.innerHTML = `${title}<div class="callout-sub">${subtitle}</div>`;
    this.calloutT = hold;
  }

  setObjective(text: string): void {
    if (text !== this.lastObjective) {
      this.lastObjective = text;
      this.phaseBanner.textContent = text;
    }
  }

  setLastHostile(on: boolean): void {
    this.lastHostile = on;
  }

  setSpectator(visible: boolean, name: string, cam: string, canJoin: boolean): void {
    this.specHud.classList.toggle('hidden', !visible);
    this.specName.textContent = name;
    this.specCam.textContent = cam;
    const join = document.getElementById('spec-join');
    join?.classList.toggle('hidden', !canJoin);
  }

  setRoundHud(timer: number, emerald: number, crimson: number, banner = '', cash = 0): void {
    const t = Math.max(0, timer);
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    const clock = `${m}:${s.toString().padStart(2, '0')}`;
    if (clock !== this.lastTimer) {
      this.lastTimer = clock;
      this.roundTimer.textContent = clock;
    }
    if (emerald !== this.lastScoreE) {
      this.lastScoreE = emerald;
      this.scoreYou.textContent = String(emerald);
    }
    if (crimson !== this.lastScoreC) {
      this.lastScoreC = crimson;
      this.scoreBot.textContent = String(crimson);
    }
    if (banner !== this.lastBanner) {
      this.lastBanner = banner;
    }
    const cashText = `$${Math.max(0, Math.floor(cash))}`;
    if (cashText !== this.lastCash) {
      this.lastCash = cashText;
      this.cashVal.textContent = cashText;
    }
  }

  setTelemetry(fps: number, pingMs: number, visible: boolean): void {
    const show = visible && this.showDebug;
    this.netPill.classList.toggle('hidden', !show);
    if (!show) return;
    const text = `PING ${Math.round(pingMs)} · FPS ${fps.toFixed(0)}`;
    if (text !== this.lastPill) {
      this.lastPill = text;
      this.netPill.textContent = text;
    }
  }

  flashHit(kill: boolean, head: boolean): void {
    this.hitT = 0.12;
    this.hitKill = kill;
    this.hitHead = head;
  }

  showKill(name: string, headshot: boolean, kind: EnemyKind | null = null): void {
    if (this.killStreakT > 0) this.killStreak += 1;
    else this.killStreak = 1;
    this.killStreakT = 3.2;
    this.killBannerT = kind === 'maker' ? 2.8 : 2.2;
    const callout = killCallout(kind, name);
    this.killName.textContent = callout.title;
    this.killTag.textContent = callout.tag;
    this.killHead.classList.toggle('hidden', !headshot);
    this.killBanner.classList.remove('kill-scalper', 'kill-bruiser', 'kill-sniper', 'kill-maker', 'kill-generic');
    this.killBanner.classList.add(`kill-${callout.kind}`);
    this.killStack.textContent =
      this.killStreak >= 10 ? '10x RAMPAGE' : this.killStreak >= 5 ? '5x COMBO' : this.killStreak >= 3 ? `${this.killStreak}x` : this.killStreak === 2 ? '2x' : '';
    this.killBanner.classList.remove('hidden');
    this.killBanner.style.animation = 'none';
    void this.killBanner.offsetWidth;
    this.killBanner.style.animation = '';
  }

  update(
    dt: number,
    player: Player,
    bots: readonly Bot[],
    kills: KillEvent[],
    popups: DamagePopup[],
    camera: THREE.Camera,
    scoreboard: boolean,
    fps: number,
    frameMs: number,
    tickRate: number,
    speed: number,
    gap: number,
    spectating: boolean,
    rows: ScoreRow[],
  ): void {
    if (player.health !== this.lastHp) {
      this.lastHp = player.health;
      this.hpVal.textContent = String(Math.ceil(player.health));
      this.hpBar.style.width = `${player.health}%`;
      this.hpBar.classList.add('flash');
    }
    if (player.armor !== this.lastAp) {
      this.lastAp = player.armor;
      this.apVal.textContent = String(Math.ceil(player.armor));
      this.apBar.style.width = `${player.armor}%`;
      this.apBar.classList.add('flash');
    }
    if (player.hurtFlash > 0) player.hurtFlash = Math.max(0, player.hurtFlash - dt * 2.2);
    else {
      this.hpBar.classList.remove('flash');
      this.apBar.classList.remove('flash');
    }
    const st = player.state;
    if (st.mag !== this.lastMag) {
      this.lastMag = st.mag;
      this.ammoMag.textContent = player.weapon === 'knife' ? '—' : String(st.mag);
    }
    const reserveText = player.weapon === 'knife' ? '—' : '∞';
    if (reserveText !== this.ammoRes.textContent) this.ammoRes.textContent = reserveText;
    if (this.slot1 && this.slot2 && this.slot3) {
      this.slot1.disabled = !player.primary;
      this.slot1.textContent = player.primary ? '1' : '—';
      this.slot2.textContent = '2';
      this.slot3.textContent = '3';
      this.slot1.classList.toggle('on', player.def.slot === 1);
      this.slot2.classList.toggle('on', player.def.slot === 2);
      this.slot3.classList.toggle('on', player.def.slot === 3);
    }
    if (player.def.name !== this.lastWeapon) {
      this.lastWeapon = player.def.name;
      this.weaponName.textContent = player.def.name;
    }
    const reloading = player.state.reload > 0;
    this.reloadHint.classList.toggle('hidden', !reloading);
    if (reloading) {
      const done = 1 - player.state.reload / player.def.reloadTime;
      this.reloadBar.style.width = `${Math.round(done * 100)}%`;
    }
    if (this.killStreakT > 0) this.killStreakT = Math.max(0, this.killStreakT - dt);
    if (this.killBannerT > 0) {
      this.killBannerT = Math.max(0, this.killBannerT - dt);
      if (this.killBannerT <= 0) this.killBanner.classList.add('hidden');
    }
    if (this.calloutT > 0) {
      this.calloutT = Math.max(0, this.calloutT - dt);
      if (this.calloutT <= 0) this.roundBanner.classList.add('hidden');
    }
    this.firemode.textContent = reloading
      ? 'RELOADING'
      : player.weapon === 'knife'
        ? 'MELEE'
        : (player.def.burst ?? 1) > 1
          ? 'BURST'
          : player.def.automatic
            ? 'AUTO'
            : (player.def.pellets ?? 1) > 1
              ? 'PUMP'
              : 'SEMI';

    this.respawn.classList.toggle('hidden', player.alive || spectating);
    if (!player.alive) this.respawn.textContent = 'LIQUIDATED';
    this.crosshair.style.opacity = (player.alive || spectating) && player.ads < 0.45 ? '1' : '0';

    this.scoreboard.classList.toggle('hidden', !scoreboard);
    if (scoreboard) this.fillScoreboard(rows);

    if (gap > this.shownGap) this.shownGap = gap;
    else this.shownGap += (gap - this.shownGap) * (1 - Math.exp(-dt / 0.07));
    const gapPx = Math.round(this.shownGap);
    if (gapPx !== this.lastGap) {
      this.lastGap = gapPx;
      this.crosshair.style.setProperty('--gap', `${gapPx}px`);
    }

    if (this.hitT > 0) {
      this.hitT -= dt;
      this.hitmarker.classList.add('show');
      this.hitmarker.classList.toggle('kill', this.hitKill);
      this.hitmarker.classList.toggle('head', this.hitHead);
    } else {
      this.hitmarker.classList.remove('show', 'kill', 'head');
    }

    if (!player.alive && !spectating) {
      this.hurt.style.opacity = '0.42';
      this.hitDir.style.opacity = '0';
    } else if (player.lastHurt > 0 && player.alive) {
      player.lastHurt = Math.max(0, player.lastHurt - dt);
      const t = player.lastHurt / 0.55;
      this.hurt.style.opacity = String(Math.min(0.92, 0.28 + t * 0.64));
      this.hitDir.style.opacity = String(Math.min(1, t * 1.4));
      this.hitDir.style.transform = `translate(-50%, -50%) rotate(${player.hurtDir}rad)`;
    } else {
      this.hurt.style.opacity = '0';
      this.hitDir.style.opacity = '0';
    }

    this.updateFeed(kills);
    this.updatePopups(popups, camera);
    this.updateHpBars(bots, camera);
    this.updateChevrons(bots, camera);

    this.debugEl.style.display = this.showDebug ? 'block' : 'none';
    this.debugTick += 1;
    if (this.showDebug && this.debugTick % 8 === 0) {
      this.debugEl.textContent =
        `${fps.toFixed(0)} FPS  ${frameMs.toFixed(2)} ms\n` +
        `TICK ${tickRate.toFixed(0)} Hz\n` +
        `SPD ${speed.toFixed(0)} u/s\n` +
        `POS ${player.pos.x.toFixed(0)} ${player.pos.y.toFixed(0)} ${player.pos.z.toFixed(0)}\n` +
        `${player.onGround ? 'GROUND' : 'AIR'}${player.crouching ? ' CROUCH' : ''}`;
    }
  }

  private fillScoreboard(rows: ScoreRow[]): void {
    let html = '';
    for (const row of rows) {
      html += `<tr class="${row.you ? 'you' : ''}"><td>${row.name}</td><td>${row.kills}</td><td>${row.deaths}</td><td>${row.headshots}</td><td>$${row.cash}</td><td>${row.alive ? 'ALIVE' : 'DEAD'}</td></tr>`;
    }
    if (this.sbBody.innerHTML !== html) this.sbBody.innerHTML = html;
  }

  private updateFeed(kills: KillEvent[]): void {
    let key = '';
    for (let i = 0; i < kills.length; i++) {
      const ev = kills[i]!;
      key += `${ev.killer}|${ev.weapon}|${ev.victim}|${ev.headshot ? 1 : 0}|${ev.callout ?? ''};`;
    }
    if (key === this.feedKey) return;
    this.feedKey = key;
    for (let i = 0; i < this.feedNodes.length; i++) {
      const node = this.feedNodes[i]!;
      const ev = kills[i];
      if (!ev) {
        node.classList.add('hidden');
        continue;
      }
      node.classList.remove('hidden');
      node.innerHTML = `<b>${ev.killer}</b> <span>${ev.weapon}${ev.headshot ? ' ✶' : ''}</span> <b>${ev.callout ?? ev.victim}</b>`;
    }
  }

  private updateHpBars(bots: readonly Bot[], camera: THREE.Camera): void {
    const { w, h } = viewportSize();
    for (let i = 0; i < this.hpNodes.length; i++) {
      const node = this.hpNodes[i]!;
      const fill = this.hpFills[i]!;
      const bot = bots[i];
      if (!bot || !bot.active || !bot.alive || bot.lastHit <= 0) {
        node.classList.add('hidden');
        continue;
      }
      this.proj.set(bot.pos.x, bot.pos.y + bot.height + 10, bot.pos.z).project(camera);
      if (this.proj.z > 1) {
        node.classList.add('hidden');
        continue;
      }
      const sx = (this.proj.x * 0.5 + 0.5) * w;
      const sy = (-this.proj.y * 0.5 + 0.5) * h;
      node.classList.remove('hidden');
      node.style.transform = `translate(${sx}px, ${sy}px)`;
      node.style.opacity = String(Math.min(1, bot.lastHit / 0.35));
      fill.style.width = `${Math.max(0, (bot.health / Math.max(1, bot.maxHealth)) * 100)}%`;
    }
  }

  private updateChevrons(bots: readonly Bot[], camera: THREE.Camera): void {
    const { w, h } = viewportSize();
    for (let i = 0; i < this.chevrons.length; i++) {
      const node = this.chevrons[i]!;
      const bot = bots[i];
      const showLast = this.lastHostile && bot && bot.active && bot.alive && bot.team === 'crimson';
      if (!showLast) {
        node.classList.add('hidden');
        continue;
      }
      this.proj.set(bot.pos.x, bot.pos.y + bot.height + 22, bot.pos.z).project(camera);
      let sx = (this.proj.x * 0.5 + 0.5) * w;
      let sy = (-this.proj.y * 0.5 + 0.5) * h;
      if (this.proj.z > 1) {
        sx = w - sx;
        sy = h - sy;
      }
      sx = Math.max(28, Math.min(w - 28, sx));
      sy = Math.max(28, Math.min(h - 28, sy));
      node.classList.remove('hidden');
      node.style.left = `${sx}px`;
      node.style.top = `${sy}px`;
    }
  }

  private updatePopups(popups: DamagePopup[], camera: THREE.Camera): void {
    const { w, h } = viewportSize();
    for (let i = 0; i < this.popupNodes.length; i++) {
      const node = this.popupNodes[i]!;
      const p = popups[i];
      if (!p || !p.active) {
        node.classList.add('hidden');
        continue;
      }
      this.proj.set(p.x, p.y, p.z).project(camera);
      if (this.proj.z > 1) {
        node.classList.add('hidden');
        continue;
      }
      const sx = (this.proj.x * 0.5 + 0.5) * w;
      const sy = (-this.proj.y * 0.5 + 0.5) * h;
      node.classList.remove('hidden');
      node.textContent = p.label ?? String(Math.round(p.amount));
      node.style.transform = `translate(${sx}px, ${sy}px)`;
      node.style.opacity = String(Math.max(0, p.life / p.maxLife));
      node.classList.toggle('head', p.headshot);
    }
  }
}
