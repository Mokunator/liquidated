import type { FighterSnap, LobbyPlayer, SnapshotMsg } from '../../net/protocol.ts';
import type { Bot } from '../entities/bots.ts';
import type { Player } from '../entities/player.ts';
import type { DamagePopup } from '../types.ts';
import { viewportSize } from '../engine/mobile.ts';
import { credits, points } from './format.ts';
import * as THREE from 'three';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

function clockLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;
}

function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

const SEATS = 8;
const EMPTY_ROSTER: readonly LobbyPlayer[] = [];

function teamOrder(a: FighterSnap, b: FighterSnap): number {
  if (a.team !== b.team) return a.team === 'emerald' ? -1 : 1;
  return b.kills - a.kills || a.deaths - b.deaths || a.id - b.id;
}

class TeamHud {
  private readonly root = el('hud');
  private readonly emerald = el('tdm-emerald');
  private readonly crimson = el('tdm-crimson');
  private readonly clock = el('tdm-clock');
  private readonly network = el('tdm-network');
  private readonly cue = el('tdm-phase');
  private readonly life = el('tdm-life');
  private readonly toggle = el<HTMLButtonElement>('tdm-toggle');
  private readonly board = el('tdm-board');
  private readonly title = el('tdm-title');
  private readonly detail = el('tdm-detail');
  private readonly body = el<HTMLTableSectionElement>('tdm-body');
  private readonly ranked: FighterSnap[] = [];
  private readonly names = new Array<string>(SEATS);
  private snapshot?: SnapshotMsg;
  private roster = EMPTY_ROSTER;
  private self = -1;
  private phase?: SnapshotMsg['phase'];
  private team = '';
  private seconds = -1;
  private humans = -1;
  private scoreE = -1;
  private scoreC = -1;
  private lastNetwork = '';
  private dead = false;
  private tenths = 0;
  private tapped = false;
  private visible = false;
  private refresh = 0;

  constructor() {
    for (let i = 0; i < SEATS; i++) {
      const row = this.body.insertRow();
      for (let j = 0; j < 6; j++) row.insertCell();
    }
    this.toggle.addEventListener('click', this.toggleBoard);
  }

  private toggleBoard = (): void => {
    this.tapped = !this.tapped;
  };

  reset(): void {
    this.snapshot = this.phase = undefined;
    this.roster = EMPTY_ROSTER;
    this.ranked.length = 0;
    this.names.fill('');
    this.tapped = this.dead = false;
    this.refresh = this.tenths = 0;
    this.team = this.lastNetwork = '';
    this.root.removeAttribute('data-team');
    this.root.classList.remove('tdm-results', 'tdm-dead');
    this.clock.textContent = '5:00';
    this.emerald.textContent = this.crimson.textContent = '0';
    this.cue.textContent = this.life.textContent = this.network.textContent = '';
    this.showBoard(false);
  }

  dispose(): void {
    this.reset();
    this.toggle.removeEventListener('click', this.toggleBoard);
    this.body.replaceChildren();
  }

  sync(snap: SnapshotMsg, roster: readonly LobbyPlayer[], self: number, network: string): void {
    this.snapshot = snap;
    this.roster = roster;
    this.self = self;
    const me = snap.fighters[self];
    const team = me?.team ?? '';
    if (team !== this.team) this.root.dataset.team = this.team = team;
    if (network !== this.lastNetwork) this.network.textContent = this.lastNetwork = network;

    const changedPhase = this.phase !== snap.phase;
    const results = snap.phase === 'results';
    if (changedPhase) {
      this.phase = snap.phase;
      this.tapped = false;
      this.refresh = 0;
      this.root.classList.toggle('tdm-results', results);
    }
    // Outside live play phaseTime counts down to a transition, not the match clock.
    const seconds = Math.max(0, Math.ceil(snap.phaseTime));
    if (changedPhase || seconds !== this.seconds || snap.humans !== this.humans ||
        snap.scoreEmerald !== this.scoreE || snap.scoreCrimson !== this.scoreC) {
      this.seconds = seconds;
      this.humans = snap.humans;
      this.scoreE = snap.scoreEmerald;
      this.scoreC = snap.scoreCrimson;
      setText(this.emerald, String(this.scoreE));
      setText(this.crimson, String(this.scoreC));
      setText(this.clock, results ? '0:00' : snap.phase === 'live' ? clockLabel(seconds) : '5:00');
      setText(this.cue, snap.phase === 'warmup' ? `Waiting for players · ${snap.humans}/${SEATS}`
        : snap.phase === 'countdown' ? `Match starts in ${seconds}s` : '');
      const winner = !results || this.scoreE === this.scoreC ? '' : this.scoreE > this.scoreC ? 'emerald' : 'crimson';
      if (this.title.className !== winner) this.title.className = winner;
      setText(this.title, !results ? 'Team Deathmatch' : winner === 'emerald' ? 'Emerald wins'
        : winner === 'crimson' ? 'Crimson wins' : 'Tie game');
      setText(this.detail, results ? `Next round in ${seconds}s` : `${snap.arena} · ${snap.humans}/${SEATS} players`);
    }

    const playing = !results && me?.active && me.connected;
    const dead = !!playing && !me.alive;
    const tenths = playing ? Math.max(0, Math.ceil((dead ? me.respawn : me.spawnProtect) * 10)) : 0;
    if (dead !== this.dead || tenths !== this.tenths) {
      this.dead = dead;
      this.tenths = tenths;
      this.root.classList.toggle('tdm-dead', dead);
      this.life.textContent = dead && !tenths ? 'Respawning' : tenths
        ? `${dead ? 'Respawn in' : 'Spawn protected ·'} ${(tenths / 10).toFixed(1)}s` : '';
    }
  }

  private showBoard(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.board.classList.toggle('hidden', !visible);
    this.toggle.setAttribute('aria-expanded', String(visible));
    this.toggle.textContent = visible ? 'Close' : 'Scores';
    this.refresh = 0;
  }

  updateBoard(dt: number, held: boolean): void {
    const snap = this.snapshot;
    if (!snap) return;
    this.showBoard(held || this.tapped || snap.phase === 'results');
    if (!this.visible || (this.refresh -= dt) > 0) return;
    this.refresh = 0.25;

    // Rosters are dense, snapshots are seat-indexed. Never reorder the server's array.
    this.names.fill('');
    for (const player of this.roster) this.names[player.id] = player.name;
    let count = 0;
    for (const fighter of snap.fighters) if (fighter.active) this.ranked[count++] = fighter;
    this.ranked.length = count;
    this.ranked.sort(teamOrder);
    for (let i = 0; i < SEATS; i++) {
      const actor = this.ranked[i];
      const row = this.body.rows[i]!;
      if (row.hidden !== !actor) row.hidden = !actor;
      if (!actor) continue;
      const mine = actor.id === this.self;
      const classes = mine ? `${actor.team} you` : actor.team;
      if (row.className !== classes) row.className = classes;
      const name = this.names[actor.id] || `Player ${actor.id + 1}`;
      const cells = row.cells;
      setText(cells[0]!, mine ? `YOU · ${name}` : name);
      setText(cells[1]!, actor.team === 'emerald' ? 'Emerald' : 'Crimson');
      setText(cells[2]!, String(actor.kills));
      setText(cells[3]!, String(actor.deaths));
      setText(cells[4]!, String(actor.headshots));
      setText(cells[5]!, !actor.connected ? 'Offline' : !actor.alive ? 'Down' : actor.spawnProtect > 0 ? 'Protected' : 'Alive');
    }
  }
}

export class Hud {
  private readonly teams = new TeamHud();
  private onlineActive = false;
  private debugEl = el<HTMLDivElement>('debug');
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
  private countdown = el<HTMLDivElement>('countdown');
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
  private level = el<HTMLSpanElement>('level-hud');
  private risk = el<HTMLSpanElement>('risk-hud');
  private roundBanner = el<HTMLDivElement>('round-banner');
  private earned = el<HTMLSpanElement>('wave-earned');
  private reward = el<HTMLDivElement>('wave-reward');
  private matchEnd = el<HTMLDivElement>('match-end');
  private matchTitle = el<HTMLDivElement>('match-title');
  private matchScore = el<HTMLParagraphElement>('match-score');
  private matchStats = el<HTMLDivElement>('match-stats');
  private scope = el<HTMLDivElement>('scope');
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
  private mobile = false;
  private quota = 0;

  private lastHp = -1;
  private lastAp = -1;
  private lastMag = -1;
  private lastReserve = -1;
  private lastWeapon = '';
  private hasPrimary = false;
  private lastGap = -1;
  private shownGap = 5;
  private lastTimer = -1;
  private lastCash = -1;
  private lastScoreE = -1;
  private lastScoreC = -1;
  private calloutT = 0;
  private lastHostile = false;
  private debugTick = 0;
  private readonly feedLife = new Float32Array(6);
  private scoreTimer = 0;
  private proj = new THREE.Vector3();

  constructor(capacity: number) {
    for (let i = 0; i <= capacity; i++) {
      const row = this.sbBody.insertRow();
      for (let j = 0; j < 6; j++) row.insertCell();
      if (i === 0) row.className = 'you';
    }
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
    for (let i = 0; i < capacity; i++) {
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

  setOnline(active: boolean, mobile: boolean): void {
    this.mobile = mobile;
    el('tdm-toggle').classList.toggle('hidden', !active || !mobile);
    if (this.onlineActive === active) return;
    this.onlineActive = active;
    el('hud').classList.toggle('online', active);
    this.setPractice(false);
    el('pause-btn').setAttribute('aria-label', active ? 'Match menu' : 'Pause');
    el('pause-title').textContent = active ? 'Match menu' : 'Paused';
    el('pause-action').textContent = active ? 'Continue' : 'Resume';
    el('pause-exit').textContent = active ? 'Leave match' : 'Exit to lobby';
    this.reset();
  }

  setPractice(active: boolean): void {
    el('hud').classList.toggle('practice', active);
    el('pause-mode').textContent = this.onlineActive ? 'Team Deathmatch' : active ? 'Practice · Local vs bots' : 'The Gauntlet';
    el('end-mode').textContent = active ? 'Practice · Unscored' : 'Run complete';
  }

  online(snap: SnapshotMsg, roster: readonly LobbyPlayer[], self: number, network: string): void {
    if (this.onlineActive) this.teams.sync(snap, roster, self, network);
  }

  onlineKill(killer: string, victim: string, weapon: string, headshot: boolean, mine: boolean): void {
    if (!this.onlineActive) return;
    this.addFeed(`${killer}  ${headshot ? '⊕' : '›'}  ${victim}  ·  ${weapon}`, mine);
    if (!mine) return;
    this.killBannerT = 1.05;
    this.killName.textContent = `Eliminated ${victim}`;
    this.killTag.textContent = weapon;
    this.killStack.textContent = '';
    this.killHead.classList.toggle('hidden', !headshot);
    this.killBanner.classList.remove('hidden', 'boss');
  }

  setMatchEnd(visible: boolean, title: string, score: string, stats = ''): void {
    this.matchEnd.classList.toggle('hidden', !visible);
    this.matchTitle.textContent = title;
    this.matchScore.textContent = score;
    this.matchStats.textContent = stats;
  }

  setScope(v: boolean): void {
    this.scope.classList.toggle('hidden', !v);
  }

  setCountdown(cue: string): void {
    this.countdown.classList.toggle('hidden', !cue);
    this.countdown.textContent = cue;
  }

  reset(): void {
    this.teams.reset();
    this.hitT = this.killBannerT = this.calloutT = this.scoreTimer = 0;
    this.lastWeapon = '';
    this.lastHp = this.lastScoreC = -1;
    this.shownGap = 5;
    this.feedLife.fill(0);
    for (const n of this.feedNodes) n.classList.add('hidden');
    this.killBanner.classList.add('hidden');
    this.roundBanner.classList.add('hidden');
    this.scoreboard.classList.add('hidden');
    this.setCountdown('');
    this.setScope(false);
  }

  dispose(): void {
    this.teams.dispose();
    this.sbBody.replaceChildren();
    this.damageLayer.replaceChildren();
    this.hpLayer.replaceChildren();
    this.chevronLayer.replaceChildren();
    this.killfeed.replaceChildren();
  }

  showRoundCallout(title: string, subtitle: string, hold = 2.5): void {
    this.roundBanner.classList.remove('hidden');
    this.earned.textContent = title;
    this.reward.textContent = subtitle;
    this.calloutT = hold;
  }

  setWave(mobile: boolean, round: number, remaining: number, quota: number, level: number, risk: boolean): void {
    this.mobile = mobile;
    this.quota = quota;
    this.lastScoreC = -1;
    this.phaseBanner.textContent = mobile ? `W${round}` : `WAVE ${round}`;
    this.level.textContent = `LV ${level}`;
    this.risk.classList.toggle('hidden', !risk);
    this.lastHostile = remaining <= 2 && remaining > 0;
  }

  setRoundHud(timer: number, emerald: number, crimson: number, cash: number): void {
    const t = Math.floor(Math.max(0, timer));
    if (t !== this.lastTimer) {
      this.lastTimer = t;
      this.roundTimer.textContent = clockLabel(t);
    }
    if (emerald !== this.lastScoreE) {
      this.lastScoreE = emerald;
      this.scoreYou.textContent = emerald.toLocaleString('en-US');
    }
    if (crimson !== this.lastScoreC) {
      this.lastScoreC = crimson;
      this.scoreBot.textContent = this.mobile ? `${crimson}/${this.quota}` : String(crimson);
    }
    if (cash !== this.lastCash) {
      this.lastCash = cash;
      this.cashVal.textContent = credits(cash);
    }
  }

  flashHit(kill: boolean, head: boolean): void {
    this.hitT = 0.12;
    this.hitKill = kill;
    this.hitHead = head;
  }

  private addFeed(message: string, mine = false): void {
    const item = this.feedNodes.pop()!;
    this.feedNodes.unshift(item);
    this.feedLife.copyWithin(1, 0);
    this.feedLife[0] = 4;
    item.textContent = message;
    item.classList.toggle('mine', mine);
    item.classList.remove('hidden');
    this.killfeed.prepend(item);
  }

  showKill(bot: Bot, headshot: boolean, weapon: string, earned: number, combo: number, recovered: number): void {
    const boss = bot.kind === 'warden';
    this.killBannerT = boss ? 1.8 : 1.05;
    this.addFeed(`${weapon}  ${headshot ? '⊕' : '›'}  ${bot.name}`);
    this.killName.textContent = `+${points(earned)}`;
    this.killTag.textContent = recovered > 0 ? `+${Math.ceil(recovered)} HP` : '';
    this.killHead.classList.toggle('hidden', !headshot);
    this.killBanner.classList.toggle('boss', boss);
    this.killStack.textContent = combo >= 2 ? `${combo}× COMBO` : '';
    this.killBanner.classList.remove('hidden');
  }

  update(
    dt: number,
    player: Player,
    bots: readonly Bot[],
    popups: DamagePopup[],
    camera: THREE.Camera,
    scoreboard: boolean,
    fps: number,
    frameMs: number,
    tickRate: number,
    gap: number,
  ): void {
    if (player.health !== this.lastHp) {
      this.lastHp = player.health;
      this.hpVal.textContent = String(Math.ceil(player.health));
      this.hpBar.style.width = `${100 * player.health / player.maxHealth}%`;
      this.hpVal.classList.toggle('critical', player.health <= 25);
      this.hpBar.classList.add('flash');
    }
    if (player.armor !== this.lastAp) {
      this.lastAp = player.armor;
      this.apVal.textContent = String(Math.ceil(player.armor));
      this.apBar.style.width = `${player.armor}%`;
      this.apBar.classList.add('flash');
    }
    if (player.hurtFlash > 0) player.hurtFlash = Math.max(0, player.hurtFlash - dt * 2.2);
    else if (this.hpBar.classList.contains('flash') || this.apBar.classList.contains('flash')) {
      this.hpBar.classList.remove('flash');
      this.apBar.classList.remove('flash');
    }
    const st = player.state;
    const changedWeapon = player.def.name !== this.lastWeapon;
    if (st.mag !== this.lastMag || changedWeapon) {
      this.lastMag = st.mag;
      this.ammoMag.textContent = player.weapon === 'knife' ? '—' : String(st.mag);
    }
    if (changedWeapon || st.reserve !== this.lastReserve) {
      this.lastReserve = st.reserve;
      this.ammoRes.textContent = player.weapon === 'knife' ? '—' : String(st.reserve);
    }
    if (this.mobile && (changedWeapon || !!player.primary !== this.hasPrimary) && this.slot1 && this.slot2 && this.slot3) {
      this.hasPrimary = !!player.primary;
      this.slot1.disabled = !player.primary;
      this.slot1.textContent = player.primary ? '1' : '—';
      this.slot2.textContent = '2';
      this.slot3.textContent = '3';
      this.slot1.classList.toggle('on', player.def.slot === 1);
      this.slot2.classList.toggle('on', player.def.slot === 2);
      this.slot3.classList.toggle('on', player.def.slot === 3);
    }
    if (changedWeapon) {
      this.lastWeapon = player.def.name;
      this.weaponName.textContent = player.def.name;
    }
    const reloading = player.state.reload > 0;
    this.reloadHint.classList.toggle('hidden', !reloading);
    if (reloading) {
      const done = 1 - player.state.reload / player.def.reloadTime;
      this.reloadBar.style.width = `${Math.round(done * 100)}%`;
    }
    if (this.killBannerT > 0) {
      this.killBannerT = Math.max(0, this.killBannerT - dt);
      if (this.killBannerT <= 0) this.killBanner.classList.add('hidden');
    }
    if (this.calloutT > 0) {
      this.calloutT = Math.max(0, this.calloutT - dt);
      if (this.calloutT <= 0) this.roundBanner.classList.add('hidden');
    }
    const mode = reloading
      ? 'RELOADING'
      : player.weapon === 'knife'
        ? 'MELEE'
        : !st.mag && !st.reserve ? 'EMPTY' : player.def.automatic ? 'AUTO' : 'SEMI';

    if (this.firemode.textContent !== mode) this.firemode.textContent = mode;
    this.crosshair.style.opacity = player.alive && player.ads < 0.45 ? '1' : '0';

    if (this.onlineActive) this.teams.updateBoard(dt, scoreboard);
    else {
      this.scoreboard.classList.toggle('hidden', !scoreboard);
      if (!scoreboard) this.scoreTimer = 0;
      else if ((this.scoreTimer -= dt) <= 0) {
        this.scoreTimer = 0.25;
        this.fillScoreboard(player, bots);
      }
    }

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
    } else if (this.hitmarker.classList.contains('show')) {
      this.hitmarker.classList.remove('show', 'kill', 'head');
    }

    if (!player.alive) {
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

    for (let i = 0; i < this.feedLife.length; i++) {
      if (this.feedLife[i]! <= 0) continue;
      this.feedLife[i] = this.feedLife[i]! - dt;
      if (this.feedLife[i]! <= 0) this.feedNodes[i]!.classList.add('hidden');
    }
    this.updatePopups(popups, camera);
    if (!this.onlineActive) {
      this.updateHpBars(bots, camera);
      this.updateChevrons(bots, camera);
    }

    this.debugEl.style.display = this.showDebug ? 'block' : 'none';
    this.debugTick += 1;
    if (this.showDebug && this.debugTick % 8 === 0) {
      this.debugEl.textContent =
        `${fps.toFixed(0)} FPS  ${frameMs.toFixed(2)} ms\n` +
        `TICK ${tickRate.toFixed(0)} Hz\n` +
        `SPD ${player.speed.toFixed(0)} u/s\n` +
        `POS ${player.pos.x.toFixed(0)} ${player.pos.y.toFixed(0)} ${player.pos.z.toFixed(0)}\n` +
        `${player.onGround ? 'GROUND' : 'AIR'}${player.crouching ? ' CROUCH' : ''}`;
    }
  }

  private fillScoreboard(player: Player, bots: readonly Bot[]): void {
    for (let i = 0; i <= bots.length; i++) {
      const row = this.sbBody.rows[i]!;
      const bot = bots[i - 1];
      row.hidden = !!bot && !bot.active;
      if (row.hidden) continue;
      const cells = row.cells, actor = bot ?? player;
      cells[0]!.textContent = bot?.name ?? 'YOU';
      cells[1]!.textContent = String(actor.kills);
      cells[2]!.textContent = String(actor.deaths);
      cells[3]!.textContent = String(actor.headshots);
      cells[4]!.textContent = bot ? '—' : credits(player.cash);
      cells[5]!.textContent = actor.alive ? 'ALIVE' : 'DOWN';
    }
  }

  private updateHpBars(bots: readonly Bot[], camera: THREE.Camera): void {
    const { w, h } = viewportSize();
    for (let i = 0; i < this.hpNodes.length; i++) {
      const node = this.hpNodes[i]!;
      const fill = this.hpFills[i]!;
      const bot = bots[i];
      if (!bot || !bot.active || !bot.alive || bot.lastHit <= 0) {
        node.classList.toggle('hidden', true);
        continue;
      }
      this.proj.set(bot.pos.x, bot.pos.y + bot.height + 10, bot.pos.z).project(camera);
      if (this.proj.z > 1) {
        node.classList.toggle('hidden', true);
        continue;
      }
      const sx = (this.proj.x * 0.5 + 0.5) * w;
      const sy = (-this.proj.y * 0.5 + 0.5) * h;
      node.classList.toggle('hidden', false);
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
        node.classList.toggle('hidden', true);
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
      node.classList.toggle('hidden', false);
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
        node.classList.toggle('hidden', true);
        continue;
      }
      this.proj.set(p.x, p.y, p.z).project(camera);
      if (this.proj.z > 1) {
        node.classList.toggle('hidden', true);
        continue;
      }
      const sx = (this.proj.x * 0.5 + 0.5) * w;
      const sy = (-this.proj.y * 0.5 + 0.5) * h;
      node.classList.toggle('hidden', false);
      const label = p.label ?? String(Math.round(p.amount));
      if (node.textContent !== label) node.textContent = label;
      node.style.transform = `translate(${sx}px, ${sy}px)`;
      node.style.opacity = String(Math.max(0, p.life / p.maxLife));
      node.classList.toggle('head', p.headshot);
    }
  }
}
