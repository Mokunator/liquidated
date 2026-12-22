import { GameAudio } from './audio.ts';
import { Bot, type EnemyRef } from './bots.ts';
import { depenetrate, losClear, makeRayHit, raycastWorld, separateCircles } from './collision.ts';
import {
  BOT_COUNT,
  MAX_ACTIVE_HOSTILES,
  WAVE_HEAL,
  DEG2RAD,
  MAX_FRAME_DT,
  MAX_TICKS_PER_FRAME,
  MOUSE_YAW,
  PLAYER_RADIUS,
  STAND_EYE,
  START_HEALTH,
  START_MULT,
  TICK_DT,
  TICK_RATE,
} from './constants.ts';
import { killReward } from './economy.ts';
import { BOSS_SHOCKWAVE, enemyShotDamage, KILL_HEAL, playerShotDamage } from './ballistics.ts';
import { Effects } from './effects.ts';
import { MatchClock } from './match.ts';
import { killCallout, killScore, nextWeaponUnlock, waveClearBonus, waveForRound, weaponUnlockAfter } from './gauntlet.ts';
import { applyXp, rankForLevel, xpToNext } from './progression.ts';
import { makeActorHit, raycastActor } from './hitboxes.ts';
import { Hud, type ScoreRow } from './hud.ts';
import { Input } from './input.ts';
import { LobbyScene } from './lobby.ts';
import { buildBrushes, buildWaypoints, PLAYER_SPAWN } from './map.ts';
import { isPortrait, isTouchDevice } from './mobile.ts';
import { TouchControls } from './touch.ts';
import { angDelta, clamp, damp, lookDir, randSpread } from './math.ts';
import { Player } from './player.ts';
import { Renderer } from './renderer.ts';
import { PRIMARY_IDS, SECONDARY_IDS, type GameMode, type KillEvent, type RoundPhase, type SpecCam, type WeaponId } from './types.ts';
import { Viewmodel } from './viewmodel.ts';
import { hitMultiplier, weaponSpread, WEAPONS } from './weapons.ts';
import {
  DEFAULT_COSMETICS,
  VISOR_COLORS,
  type ArmorId,
  type Cosmetics,
  type HeadgearId,
  type PlayerProfile,
  type VisorId,
} from '../net/protocol.ts';
import { apiBase, connectMockWallet, connectPhantom, isLocalHost, truncateWallet, verifyLogin } from '../net/wallet.ts';
import * as THREE from 'three';

const _forward = { x: 0, y: 0, z: 0 };
const _right = { x: 0, y: 0, z: 0 };
const _dir = { x: 0, y: 0, z: 0 };
const _spread = { x: 0, y: 0, z: 0 };
const _worldHit = makeRayHit();
const _actorHit = makeActorHit();
const _bestHit = makeActorHit();
const _muzzleNdc = new THREE.Vector3();
const _muzzleWorld = new THREE.Vector3();
const _specCam = new THREE.Vector3();
const _scoreRows: ScoreRow[] = [];

function curveMobileLook(dx: number, dy: number): { dx: number; dy: number } {
  const mag = Math.hypot(dx, dy);
  if (mag < 0.001) return { dx: 0, dy: 0 };
  let gain = 1;
  if (mag < 3.2) gain = 0.58;
  else if (mag > 12) gain = 1 + Math.min(2.45, (mag - 12) * 0.07);
  return { dx: dx * gain, dy: dy * gain };
}

export class Game {
  private renderer: Renderer;
  private input: Input;
  private hud: Hud;
  private audio = new GameAudio();
  private player = new Player();
  private bots: Bot[] = [];
  private brushes = buildBrushes();
  private nav = buildWaypoints();
  private unbanked = 0;
  private waveLabel = '';
  private roundBannerT = 0;
  private countdownCue = '';
  private makerPulse = 0;
  private waveQueue: Array<'scalper' | 'bruiser' | 'sniper' | 'maker'> = [];
  private waveQuota = 0;
  private waveKilled = 0;
  private combo = 0;
  private comboT = 0;
  private runLevel = 1;
  private runXp = 0;
  private burstLeft = 0;
  private effects = new Effects();
  private view: Viewmodel;
  private lobby: LobbyScene;
  private kills: KillEvent[] = [];
  private running = false;
  private last = 0;
  private acc = 0;
  private simTime = 0;
  private fps = 60;
  private frameMs = 16;
  private tickRate = TICK_RATE;
  private tickCount = 0;
  private tickWindow = 0;
  private started = false;
  private shake = 0;
  private reloadStage = 0;
  private phase: RoundPhase = 'lobby';
  private phaseTime = 0;
  private clock = new MatchClock();
  private roundDamageEmerald = 0;
  private roundDamageCrimson = 0;
  private scoreEmerald = 0;
  private scoreCrimson = 0;
  private paused = false;
  private baseFov = 90;
  private volume = 1;
  private mobile = isTouchDevice();
  private touch: TouchControls | null = null;
  private autoFire = false;
  private autoFireHeld = false;
  private mode: GameMode = 'lobby';
  private spectating = false;
  private specIndex = 0;
  private specCam: SpecCam = 'pov';
  private primary: WeaponId = 'rifle';
  private secondary: WeaponId = 'pistol';
  private previewWeapon: WeaponId = 'rifle';
  private accent = 0x00e676;
  private dragLobby = false;
  private lastDragX = 0;
  private token = '';
  private wallet = '';
  private profile: PlayerProfile | null = null;
  private cosmetics: Cosmetics = { ...DEFAULT_COSMETICS };
  private localSlot = -1;
  private lastTracer = { x: 0, y: 0, z: 0, local: false };
  private viewLookDX = 0;
  private viewLookDY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.hud = new Hud();
    this.view = new Viewmodel(window.innerWidth / window.innerHeight);
    this.lobby = new LobbyScene(window.innerWidth / window.innerHeight);
    this.renderer.buildMap(this.brushes);
    this.renderer.scene.add(this.effects.group);
    this.renderer.spawnBots(BOT_COUNT);
    for (let i = 0; i < BOT_COUNT; i++) {
      const bot = new Bot(i);
      bot.spawn(this.brushes);
      this.bots.push(bot);
    }
    this.loadSavedLoadout();
    this.player.pistolStart(this.accent);
    this.player.spawn(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z, this.brushes);
    this.player.yaw = Math.PI;
    this.view.setWeapon(this.player.weapon);
    this.input.mobile = this.mobile;
    this.exposeDebug();
    this.bindMenus();
    this.bindOnline();
    this.setupMobile();
    this.bindLobbyDrag(canvas);
    void this.restoreSession();
    void this.refreshLeaderboard();
    canvas.addEventListener('click', () => {
      if (this.mobile || !this.started || this.mode !== 'play' || this.paused || this.spectating) return;
      if (this.phase !== 'live' && this.phase !== 'buy' && this.phase !== 'countdown') return;
      this.input.requestLock();
    });

    window.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLock);

    const sens = document.getElementById('sens') as HTMLInputElement | null;
    const sensVal = document.getElementById('sens-val');
    const savedSens = Number(localStorage.getItem('liquidated.sens') ?? localStorage.getItem('vector.sens'));
    if (sens && sensVal) {
      if (Number.isFinite(savedSens) && savedSens >= 0.2 && savedSens <= 4) {
        this.input.sensitivity = savedSens;
        sens.value = String(savedSens);
      }
      sensVal.textContent = this.input.sensitivity.toFixed(2);
      sens.addEventListener('input', () => {
        this.input.sensitivity = Number(sens.value);
        sensVal.textContent = Number(sens.value).toFixed(2);
        localStorage.setItem('liquidated.sens', String(this.input.sensitivity));
      });
    }
    const look = document.getElementById('look-sens') as HTMLInputElement | null;
    const lookVal = document.getElementById('look-sens-val');
    const savedLook = Number(localStorage.getItem('liquidated.lookSens') ?? localStorage.getItem('vector.lookSens'));
    if (look && lookVal) {
      if (Number.isFinite(savedLook) && savedLook >= 0.25 && savedLook <= 1.5) {
        this.input.lookSensitivity = savedLook;
        look.value = String(savedLook);
      }
      lookVal.textContent = this.input.lookSensitivity.toFixed(2);
      look.addEventListener('input', () => {
        this.input.lookSensitivity = Number(look.value);
        lookVal.textContent = Number(look.value).toFixed(2);
        localStorage.setItem('liquidated.lookSens', String(this.input.lookSensitivity));
      });
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
    (window as unknown as { __VECTOR_READY__?: boolean }).__VECTOR_READY__ = true;
  }

  private needsAccount(): boolean {
    return Boolean(this.token && this.wallet && !this.wallet.startsWith('guest_') && !this.profile);
  }

  private showCreator(): void {
    document.getElementById('creator')?.classList.remove('hidden');
    this.refreshLoadoutPreview();
  }

  private async startGauntlet(): Promise<void> {
    if (this.needsAccount()) {
      this.showCreator();
      return;
    }
    if (!this.token || !this.profile) {
      const guest = await this.loginGuest();
      if (!guest) return;
    }
    this.localSlot = -1;
    this.mode = 'play';
    this.spectating = false;
    this.beginMatch();
  }

  private beginMatch(): void {
    this.started = true;
    this.paused = false;
    this.unbanked = 0;
    this.clock.start(START_MULT);
    this.syncClock();
    this.kills.length = 0;
    this.audio.unlock();
    this.hud.setMenuVisible(false);
    this.setPauseVisible(false);
    this.setExtractVisible(false);
    this.hud.setMatchEnd(false, '', '');
    this.player.gauntletStart(this.accent, START_HEALTH);
    this.player.kills = 0;
    this.player.deaths = 0;
    this.player.headshots = 0;
    this.player.damageDealt = 0;
    this.player.alive = true;
    this.spawnLocal();
    this.view.setWeapon(this.player.weapon);
    this.combo = 0;
    this.runLevel = this.profile?.stats.level ?? 1;
    this.runXp = this.profile?.stats.xp ?? 0;
    this.spawnWave();
    this.flashRoundBanner();
    this.audio.startMusic(this.clock.round % 5 === 0 ? 'boss' : 'combat');
    if (!this.mobile && this.mode === 'play') this.input.requestLock();
    this.syncMobileUi();
  }

  private spawnWave(): void {
    const wave = waveForRound(this.clock.round);
    this.waveLabel = wave.label;
    this.waveQuota = wave.quota;
    this.waveKilled = 0;
    this.waveQueue = wave.enemies.slice();
    for (const bot of this.bots) {
      bot.active = false;
      bot.alive = false;
    }
    const cap = Math.min(MAX_ACTIVE_HOSTILES, this.waveQueue.length);
    for (let i = 0; i < cap; i++) this.spawnNextHostile();
    const preview = document.getElementById('wave-preview');
    if (preview) preview.textContent = `WAVE ${this.clock.round} · ${wave.quota} HOSTILES`;
  }

  private spawnNextHostile(): void {
    const kind = this.waveQueue.shift();
    if (!kind) return;
    const bot = this.bots.find((b) => !b.active) ?? this.bots.find((b) => !b.alive);
    if (!bot) {
      this.waveQueue.unshift(kind);
      return;
    }
    bot.setKind(kind, this.clock.round);
    bot.active = true;
    bot.spawn(this.brushes);
    this.renderer.setEnemyLook(bot.id, kind);
  }

  private spawnLocal(): void {
    this.player.spawn(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z, this.brushes);
    this.player.yaw = Math.PI;
  }

  private handlePauseInput(): void {
    if (!this.input.pausePressed || !this.started || this.mode !== 'play' || this.phase === 'extract' || this.phase === 'liquidated' || this.phase === 'banked') return;
    if (this.paused) this.resumeMatch();
    else this.pauseMatch();
  }

  private pauseMatch(): void {
    if (!this.started || this.mode !== 'play' || this.phase === 'extract' || this.phase === 'liquidated' || this.phase === 'banked') return;
    this.paused = true;
    this.hud.setMenuVisible(false);
    this.setPauseVisible(true);
    this.audio.setMusicPaused(true);
    this.releaseCursor();
    this.syncMobileUi();
  }

  private resumeMatch(): void {
    this.paused = false;
    this.setPauseVisible(false);
    this.hud.setMenuVisible(false);
    this.audio.setMusicPaused(false);
    this.captureCursor();
    this.syncMobileUi();
  }

  private setPauseVisible(visible: boolean): void {
    document.getElementById('pause-menu')?.classList.toggle('hidden', !visible);
  }

  private setExtractVisible(visible: boolean): void {
    document.getElementById('extract-menu')?.classList.toggle('hidden', !visible);
  }

  private setBuyWindowVisible(visible: boolean): void {
    document.getElementById('buy-window')?.classList.toggle('hidden', !visible);
  }

  private releaseCursor(): void {
    document.body.classList.add('cursor-free');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private captureCursor(): void {
    document.body.classList.remove('cursor-free');
    if (!this.mobile && this.started && this.mode === 'play' && this.player.alive && this.phase !== 'liquidated') {
      this.input.requestLock();
    }
  }

  private showLiquidated(): void {
    if (this.phase === 'banked') return;
    if (this.phase === 'liquidated' && !document.getElementById('match-end')?.classList.contains('hidden')) return;
    this.clock.beginLiquidated();
    this.phase = 'liquidated';
    void this.bankScore(this.unbanked, false, true);
    this.hud.setMatchEnd(true, 'LIQUIDATED', `${this.unbanked} BANKED`, `<div>WAVE ${this.clock.round}</div><div>LEVEL ${this.runLevel} · ${rankForLevel(this.runLevel)}</div><div>CASH STACK $${this.player.cash}</div>`);
    this.audio.stopMusic();
    this.releaseCursor();
    const again = document.getElementById('play-again');
    if (again) again.textContent = 'RUN IT BACK';
  }

  private async bankScore(score: number, win: boolean, final = false): Promise<void> {
    const local = JSON.parse(localStorage.getItem('liquidated.board') ?? '[]') as Array<{ callsign: string; score: number }>;
    local.push({ callsign: this.profile?.callsign ?? 'GUEST', score });
    local.sort((a, b) => b.score - a.score);
    localStorage.setItem('liquidated.board', JSON.stringify(local.slice(0, 10)));
    if (!this.token || (this.wallet || '').startsWith('guest_')) {
      void this.refreshLeaderboard();
      return;
    }
    try {
      await fetch(`${apiBase()}/leaderboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: this.token, score, win, final, liquidations: final ? this.player.kills : 0, headshots: final ? this.player.headshots : 0, xp: this.runXp, level: this.runLevel }),
      });
    } catch {
      /* local board still updates */
    }
    void this.refreshLeaderboard();
  }

  private async refreshLeaderboard(): Promise<void> {
    const root = document.getElementById('leaderboard-list');
    if (!root) return;
    let rows: Array<{ callsign: string; score: number }> = [];
    try {
      const res = await fetch(`${apiBase()}/leaderboard`);
      const data = (await res.json()) as { rows?: Array<{ callsign: string; score: number }> };
      rows = data.rows ?? [];
    } catch {
      rows = JSON.parse(localStorage.getItem('liquidated.board') ?? '[]') as Array<{ callsign: string; score: number }>;
    }
    root.innerHTML = rows.slice(0, 10).map((row, i) => `<div class="board-row"><span>${i + 1}. ${row.callsign}</span><b>${row.score}</b></div>`).join('') || '<div class="board-row">NO RUNS BANKED</div>';
  }

  private handleWeaponKeys(): void {
    if (this.input.weaponSlot === 1) {
      const id = this.player.slotWeapon(1);
      if (id) this.switchWeapon(id);
    }
    if (this.input.weaponSlot === 2) this.switchWeapon(this.player.secondary);
    if (this.input.weaponSlot === 3) this.switchWeapon('knife');
    if (this.input.cycleWeapon) {
      const next = this.player.cycleOwned(this.input.cycleDir);
      this.input.cycleWeapon = false;
      if (next) {
        this.burstLeft = 0;
        this.view.setWeapon(next);
        this.audio.drawClick();
      }
    }
  }

  private syncClock(): void {
    this.phase = this.clock.phase;
    this.phaseTime = this.clock.phaseTime;
    this.scoreEmerald = this.unbanked;
    this.scoreCrimson = this.bots.filter((b) => b.active && b.alive).length;
  }

  private returnLobby(): void {
    this.localSlot = -1;
    this.mode = 'lobby';
    this.phase = 'lobby';
    this.started = false;
    this.paused = false;
    this.spectating = false;
    this.hud.setMatchEnd(false, '', '');
    this.setPauseVisible(false);
    this.setExtractVisible(false);
    this.hud.setMenuVisible(true);
    this.hud.setSpectator(false, '', '', false);
    this.audio.stopMusic();
    this.releaseCursor();
    this.syncPrematchUi();
    this.syncMobileUi();
  }

  private syncPrematchUi(): void {
    document.getElementById('prematch')?.classList.add('hidden');
  }

  private onResize = (): void => {
    this.renderer.resize();
    this.view.setAspect(window.innerWidth / window.innerHeight);
    this.lobby.setAspect(window.innerWidth / window.innerHeight);
    this.syncMobileUi();
  };

  private onPointerLock = (): void => {
    if (this.mobile) return;
    if (!this.input.pointerLocked && this.started && this.phase !== 'banked' && this.phase !== 'liquidated' && this.phase !== 'extract' && this.mode === 'play') {
      this.pauseMatch();
    }
    if (this.input.pointerLocked) {
      this.paused = false;
      this.setPauseVisible(false);
      this.hud.setMenuVisible(false);
      this.audio.setMusicPaused(false);
    }
  };

  private frame = (now: number): void => {
    if (!this.running) return;
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;
    this.frameMs = this.frameMs * 0.9 + dt * 1000 * 0.1;
    this.fps = this.fps * 0.9 + (dt > 0 ? 1 / dt : 60) * 0.1;

    this.applyLook(dt);
    this.handlePauseInput();

    this.acc += dt;
    let ticks = 0;
    while (this.acc >= TICK_DT && ticks < MAX_TICKS_PER_FRAME) {
      this.tick(TICK_DT);
      this.acc -= TICK_DT;
      ticks += 1;
      this.tickCount += 1;
    }
    if (ticks === MAX_TICKS_PER_FRAME) this.acc = 0;

    this.tickWindow += dt;
    if (this.tickWindow >= 0.5) {
      this.tickRate = this.tickCount / this.tickWindow;
      this.tickCount = 0;
      this.tickWindow = 0;
    }

    const alpha = this.acc / TICK_DT;
    this.render(dt, alpha);
    this.input.consumeMouse();
    this.input.endFrame(ticks > 0);
    requestAnimationFrame(this.frame);
  };

  private applyLook(dt: number): void {
    this.viewLookDX = 0;
    this.viewLookDY = 0;
    if (this.mode === 'lobby' || this.spectating) return;
    if (!this.input.lookActive || !this.player.alive) return;
    const look = this.input.consumeLook();
    this.viewLookDX = look.dx;
    this.viewLookDY = look.dy;
    let dx = look.dx;
    let dy = look.dy;
    if (this.mobile) {
      const curved = curveMobileLook(dx, dy);
      dx = curved.dx;
      dy = curved.dy;
    }
    let sens = (this.mobile ? this.input.lookSensitivity * 0.42 : this.input.sensitivity * MOUSE_YAW) * DEG2RAD;
    const assist = this.mobile && this.input.aimAssist ? this.findAimAssistTarget() : null;
    if (assist) sens *= 0.75;
    this.player.yaw -= dx * sens;
    this.player.pitch -= dy * sens;
    if (assist && this.player.speed > 18) {
      const track = Math.min(1, dt * 7.5);
      this.player.yaw += angDelta(this.player.yaw, assist.yaw) * track * 0.22;
      this.player.pitch += (assist.pitch - this.player.pitch) * track * 0.18;
    }
    this.player.pitch = clamp(this.player.pitch, -89 * DEG2RAD, 89 * DEG2RAD);
  }

  private findAimAssistTarget(): { yaw: number; pitch: number } | null {
    lookDir(this.player.yaw, this.player.pitch, _dir);
    const ox = this.player.pos.x;
    const oy = this.player.pos.y + this.player.eye;
    const oz = this.player.pos.z;
    let best = 7.2 * DEG2RAD;
    let found: { yaw: number; pitch: number } | null = null;
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.team !== 'crimson') continue;
      const tx = bot.pos.x - ox;
      const ty = bot.pos.y + bot.height * 0.72 - oy;
      const tz = bot.pos.z - oz;
      const dist = Math.hypot(tx, ty, tz);
      if (dist < 8 || dist > 2200) continue;
      const inv = 1 / dist;
      const dot = clamp(_dir.x * tx * inv + _dir.y * ty * inv + _dir.z * tz * inv, -1, 1);
      const ang = Math.acos(dot);
      if (ang < best) {
        best = ang;
        found = {
          yaw: Math.atan2(-tx, -tz),
          pitch: Math.atan2(ty, Math.hypot(tx, tz)),
        };
      }
    }
    return found;
  }

  private tick(dt: number): void {
    this.simTime += dt;
    if (this.mode === 'lobby') return;

    const axis = this.input.axis();
    const playing =
      this.started &&
      this.mode === 'play' &&
      (this.input.pointerLocked || this.mobile) &&
      !(this.mobile && isPortrait());

    if (this.input.debugToggle) this.hud.showDebug = !this.hud.showDebug;
    this.tickMatch(dt);
    this.tickSpectatorInput();

    if (this.mode === 'play' && !this.player.alive) {
      this.player.deathTime += dt;
      this.player.prevPos.x = this.player.pos.x;
      this.player.prevPos.y = this.player.pos.y;
      this.player.prevPos.z = this.player.pos.z;
      this.player.punchP = 0;
      this.player.punchY = 0;
      this.showLiquidated();
    } else if (playing && !this.paused && (this.phase === 'live' || this.phase === 'buy' || this.phase === 'countdown') && !this.spectating) {
      const adsTarget = this.input.adsDown && this.player.weapon !== 'knife' && this.player.state.reload <= 0 ? 1 : 0;
      this.player.ads = damp(this.player.ads, adsTarget, 14, dt);
      this.handleWeaponKeys();
      if (this.phase === 'buy' || this.phase === 'countdown') {
        const axis = this.input.axis();
        this.player.tickMove(dt, axis.x, axis.z, this.input.walking, this.input.crouching, this.input.jumpHeld, this.brushes, _forward, _right, this.mobile, 1);
        this.player.tickWeapons(dt, this.simTime);
      } else {
      if (this.input.reloadPressed) this.player.reloadQueued = true;
      if (this.player.reloadQueued && this.player.tryReload()) {
        this.audio.reloadClick(0, this.player.weapon);
        this.reloadStage = 1;
        this.view.setReload(1);
      } else if (
        this.player.reloadQueued &&
        (this.player.weapon === 'knife' ||
          this.player.state.mag >= this.player.def.magSize)
      ) {
        this.player.reloadQueued = false;
      }

      if (this.mobile && this.player.onGround && this.input.touchBrake) {
        this.player.vel.x = 0;
        this.player.vel.z = 0;
        this.input.touchBrake = false;
      }
      const moveMag = Math.hypot(axis.x, axis.z);
      const wishX = this.mobile && moveMag > 1e-4 ? axis.x / moveMag : axis.x;
      const wishZ = this.mobile && moveMag > 1e-4 ? axis.z / moveMag : axis.z;
      const speedScale = this.mobile ? (moveMag > 0 ? (this.input.touchWalk ? Math.min(1, moveMag / 0.2) : 1) : 0) : 1;
      this.player.tickMove(
        dt,
        wishX,
        wishZ,
        this.mobile ? false : this.input.walking,
        this.input.crouching,
        this.input.jumpHeld,
        this.brushes,
        _forward,
        _right,
        this.mobile,
        speedScale,
      );
      if (this.mobile && this.player.onGround && axis.x === 0 && axis.z === 0) {
        this.player.vel.x = 0;
        this.player.vel.z = 0;
      }
      this.resolvePlayerCrowd();

      if (!this.input.walking && this.player.onGround && this.player.stepDistance > 78 && this.player.speed > 40) {
        this.player.stepDistance = 0;
        this.audio.footstep(this.player.pos.x, this.player.pos.y, this.player.pos.z, true, this.player.footLeft);
        this.player.footLeft = !this.player.footLeft;
      }

      this.player.tickWeapons(dt, this.simTime);
      this.applyAutoFire();
      this.handleFire();
      if (this.player.state.reload > 0) {
        const t = this.player.state.reload / this.player.def.reloadTime;
        this.view.setReload(t);
        const elapsed = (1 - t) * this.player.def.reloadTime;
        if (this.reloadStage === 1 && elapsed >= 0.15) {
          this.audio.reloadClick(1, this.player.weapon);
          this.reloadStage = 2;
        }
        if (this.reloadStage === 2 && elapsed >= this.player.def.reloadTime * 0.65) {
          this.audio.reloadClick(2, this.player.weapon);
          this.reloadStage = 3;
        }
        if (this.reloadStage === 3 && elapsed >= this.player.def.reloadTime * 0.85) {
          this.audio.reloadClick(3, this.player.weapon);
          this.reloadStage = 4;
        }
        if (this.player.state.reload < dt * 2) {
          this.reloadStage = 0;
        }
      } else {
        this.view.setReload(0);
        this.reloadStage = 0;
      }
      }
    } else if (this.mode === 'play') {
      if (!this.paused && this.player.alive && !this.spectating) this.handleWeaponKeys();
      this.player.tickWeapons(dt, this.simTime);
    }

    for (const bot of this.bots) {
      if (!bot.active) continue;
      bot.frozen = this.phase !== 'live' || this.paused;
      const enemies = this.enemiesFor(bot.team);
      const shot = bot.tick(dt, this.brushes, this.nav.points, this.nav.edges, enemies, this.bots);
      bot.resolveCrowd(this.bots, enemies, this.brushes);
      if (bot.alive && bot.onGround && bot.stepDistance > 90) {
        bot.stepDistance = 0;
        this.audio.footstep(bot.pos.x, bot.pos.y, bot.pos.z, false, bot.id % 2 === 0);
      }
      if (shot && this.phase === 'live') {
        this.resolveBotShot(bot, shot.originX, shot.originY, shot.originZ, shot.dirX, shot.dirY, shot.dirZ);
      }
    }

    for (let i = this.kills.length - 1; i >= 0; i--) {
      const k = this.kills[i]!;
      k.ttl -= dt;
      if (k.ttl <= 0) this.kills.splice(i, 1);
    }

    const listener = this.listenerPose();
    this.audio.setListener(listener.x, listener.y, listener.z, listener.yaw, listener.pitch);
  }

  private setupMobile(): void {
    document.body.classList.toggle('touch', this.mobile);
    if (this.mobile) this.hud.showDebug = false;
    const saved = localStorage.getItem('liquidated.autofire') ?? localStorage.getItem('vector.autofire');
    this.autoFire = saved === null ? this.mobile : saved === '1';
    const box = document.getElementById('autofire') as HTMLInputElement | null;
    if (box) {
      box.checked = this.autoFire;
      box.addEventListener('change', () => {
        this.autoFire = box.checked;
        localStorage.setItem('liquidated.autofire', this.autoFire ? '1' : '0');
      });
    }
    const savedAssist = localStorage.getItem('liquidated.aimAssist');
    this.input.aimAssist = savedAssist === null ? true : savedAssist === '1';
    const assist = document.getElementById('aim-assist') as HTMLInputElement | null;
    if (assist) {
      assist.checked = this.input.aimAssist;
      assist.addEventListener('change', () => {
        this.input.aimAssist = assist.checked;
        localStorage.setItem('liquidated.aimAssist', this.input.aimAssist ? '1' : '0');
      });
    }
    const unlock = () => this.audio.unlock();
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock);
    if (!this.mobile) {
      document.getElementById('touch')?.classList.add('hidden');
      document.getElementById('pause-btn')?.classList.add('hidden');
      return;
    }
    this.touch = new TouchControls(this.input, unlock);
    document.getElementById('pause-btn')?.addEventListener('click', () => {
      if (this.paused) this.resumeMatch();
      else this.pauseMatch();
    });
    this.syncMobileUi();
  }

  private syncMobileUi(): void {
    const portrait = this.mobile && isPortrait();
    document.getElementById('rotate-prompt')?.classList.toggle('hidden', !portrait);
    const showTouch =
      this.mobile && this.started && !this.paused && !portrait && this.phase !== 'banked' && this.phase !== 'liquidated' && this.mode === 'play' && !this.spectating;
    this.touch?.setVisible(showTouch);
    document.getElementById('pause-btn')?.classList.toggle('hidden', !this.mobile || !this.started || portrait);
  }

  private applyAutoFire(): void {
    if (!this.mobile || !this.autoFire || !this.player.alive) {
      this.autoFireHeld = false;
      return;
    }
    lookDir(this.player.yaw + this.player.punchY, this.player.pitch + this.player.punchP, _dir);
    const ox = this.player.pos.x;
    const oy = this.player.pos.y + this.player.eye;
    const oz = this.player.pos.z;
    const range = this.player.def.range;
    const world = raycastWorld(ox, oy, oz, _dir.x, _dir.y, _dir.z, range, this.brushes, _worldHit);
    let best = world ? _worldHit.dist : range;
    let onTarget = false;
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.team !== 'crimson') continue;
      if (raycastActor(ox, oy, oz, _dir.x, _dir.y, _dir.z, best, bot.id, bot.pos.x, bot.pos.y, bot.pos.z, bot.height, _actorHit)) {
        best = _actorHit.dist;
        onTarget = true;
      }
    }
    if (onTarget) {
      if (!this.input.fireDown) this.input.firePressed = true;
      this.input.fireDown = true;
      this.autoFireHeld = true;
    } else if (this.autoFireHeld) {
      if (!this.input.manualFire) this.input.fireDown = false;
      this.autoFireHeld = false;
    }
  }

  private switchWeapon(id: WeaponId): void {
    if (this.player.switchTo(id)) {
      this.burstLeft = 0;
      this.view.setWeapon(id);
      this.audio.drawClick();
    }
  }

  private handleFire(): void {
    const def = this.player.def;
    const st = this.player.state;
    if (this.player.switchTimer > 0 || st.reload > 0) return;
    const stab = def.id === 'knife' && this.input.adsDown && this.input.firePressed;
    const burst = def.burst ?? 1;
    const want = stab || this.burstLeft > 0 || (def.automatic ? this.input.fireDown : this.input.firePressed);
    if (!want) return;
    if (st.cooldown > 0) return;
    if (def.id !== 'knife' && st.mag <= 0) {
      this.burstLeft = 0;
      if (this.input.firePressed) this.audio.dryFire();
      this.player.reloadQueued = true;
      if (this.player.tryReload()) {
        this.audio.reloadClick(0, this.player.weapon);
        this.reloadStage = 1;
        this.view.setReload(1);
      }
      return;
    }

    this.player.spawnProtect = 0;
    if (def.id !== 'knife') st.mag -= 1;
    if (burst > 1) {
      if (this.burstLeft <= 0) this.burstLeft = burst;
      this.burstLeft -= 1;
      st.cooldown = this.burstLeft > 0 ? 0.055 : def.fireInterval;
    } else {
      st.cooldown = def.fireInterval;
    }
    st.lastFire = this.simTime;
    const pattern = def.pattern[Math.min(st.sprayIndex, def.pattern.length - 1)]!;
    st.sprayIndex += 1;
    this.player.punchP += pattern.p * def.punchScale * 0.012;
    this.player.punchY += pattern.y * def.punchScale * 0.012;

    lookDir(this.player.yaw + this.player.punchY, this.player.pitch + this.player.punchP, _dir);
    const spread =
      weaponSpread(def, this.player.speed, def.maxSpeed, this.player.onGround, this.player.crouching, st.sprayIndex) *
      (1 - this.player.ads * 0.42);
    if (spread > 0) {
      randSpread(spread, _spread);
      _dir.x += _spread.x;
      _dir.y += _spread.y;
      const inv = 1 / Math.hypot(_dir.x, _dir.y, _dir.z);
      _dir.x *= inv;
      _dir.y *= inv;
      _dir.z *= inv;
    }

    const ox = this.player.pos.x;
    const oy = this.player.pos.y + this.player.eye;
    const oz = this.player.pos.z;
    this.audio.gunshot(ox, oy, oz, def.id, true);
    this.view.kickFire();
    this.effects.muzzle = 0.04;
    this.shake = 1;
    this.placeMuzzleWorld();
    if (def.id !== 'knife') {
      this.effects.spawnBarrelSmoke(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _dir.x, _dir.y, _dir.z);
      this.effects.spawnBrass(_muzzleWorld.x + _right.x * 4, _muzzleWorld.y - 2, _muzzleWorld.z + _right.z * 4, _right.x, _right.z);
    }
    if (def.id === 'knife') {
      const dmg = stab ? 95 : def.damage;
      st.cooldown = stab ? 0.7 : def.fireInterval;
      this.hitscan(ox, oy, oz, _dir.x, _dir.y, _dir.z, stab ? 78 : def.range, dmg, def.name, true);
      return;
    }

    const pellets = def.pellets ?? 1;
    const pierce = def.pierce ?? 1;
    let hit = false;
    if (pellets > 1) {
      for (let i = 0; i < pellets; i++) {
        randSpread(Math.max(def.baseSpread, 0.04), _spread);
        const px = _dir.x + _spread.x;
        const py = _dir.y + _spread.y;
        const pz = _dir.z + _spread.z;
        const inv = 1 / Math.hypot(px, py, pz);
        if (this.hitscan(ox, oy, oz, px * inv, py * inv, pz * inv, def.range, def.damage, def.name, false)) hit = true;
      }
    } else if (pierce > 1) {
      hit = this.pierceHitscan(ox, oy, oz, _dir.x, _dir.y, _dir.z, def.range, def.damage, def.name, pierce);
    } else {
      hit = this.hitscan(ox, oy, oz, _dir.x, _dir.y, _dir.z, def.range, def.damage, def.name, false);
      if (hit && (def.chain ?? 0) > 0) this.chainArc(_bestHit.actorId, def.chain ?? 0, def.damage * 0.55, def.name);
    }
    const tx = hit ? _bestHit.px : ox + _dir.x * 900;
    const ty = hit ? _bestHit.py : oy + _dir.y * 900;
    const tz = hit ? _bestHit.pz : oz + _dir.z * 900;
    const sx = tx - _muzzleWorld.x;
    const sy = ty - _muzzleWorld.y;
    const sz = tz - _muzzleWorld.z;
    const slen = Math.hypot(sx, sy, sz) || 1;
    const lead = Math.min(26, slen * 0.08);
    this.effects.spawnTracer(
      _muzzleWorld.x + (sx / slen) * lead,
      _muzzleWorld.y + (sy / slen) * lead,
      _muzzleWorld.z + (sz / slen) * lead,
      tx,
      ty,
      tz,
    );
  }

  private placeMuzzleWorld(): void {
    this.view.getMuzzleNdc(_muzzleNdc);
    this.renderer.camera.updateMatrixWorld(true);
    this.renderer.camera.updateProjectionMatrix();
    _muzzleWorld.set(_muzzleNdc.x, _muzzleNdc.y, 0.35);
    _muzzleWorld.unproject(this.renderer.camera);
  }

  private hitscan(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    damage: number,
    weaponName: string,
    melee: boolean,
  ): boolean {
    const world = raycastWorld(ox, oy, oz, dx, dy, dz, range, this.brushes, _worldHit);
    let best = world ? _worldHit.dist : range;
    _bestHit.hit = false;
    _bestHit.actorId = -1;

    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.team !== 'crimson') continue;
      if (raycastActor(ox, oy, oz, dx, dy, dz, best, bot.id, bot.pos.x, bot.pos.y, bot.pos.z, bot.height, _actorHit)) {
        best = _actorHit.dist;
        _bestHit.hit = true;
        _bestHit.dist = _actorHit.dist;
        _bestHit.group = _actorHit.group;
        _bestHit.actorId = _actorHit.actorId;
        _bestHit.px = _actorHit.px;
        _bestHit.py = _actorHit.py;
        _bestHit.pz = _actorHit.pz;
      }
    }

    if (_bestHit.hit) {
      const bot = this.bots[_bestHit.actorId]!;
      const dmg = playerShotDamage(damage, this.player.weapon, _bestHit.dist, _bestHit.group) * this.player.damageScale;
      const hx = bot.pos.x - this.player.pos.x;
      const hz = bot.pos.z - this.player.pos.z;
      const hlen = Math.hypot(hx, hz) || 1;
      if (bot.isDead) return true;
      const killed = bot.applyDamage(dmg, hx / hlen, hz / hlen);
      this.renderer.flashBot(bot.id, _bestHit.group === 'head');
      this.player.damageDealt += dmg;
      this.roundDamageEmerald += dmg;
      this.effects.spawnPopup(
        _bestHit.px,
        _bestHit.py + 8,
        _bestHit.pz,
        dmg,
        _bestHit.group === 'head',
        _bestHit.group === 'head' ? `-${Math.round(dmg)} CRIT!` : `-${Math.round(dmg)}`,
      );
      this.hud.flashHit(killed, _bestHit.group === 'head');
      this.effects.spawnBlood(_bestHit.px, _bestHit.py, _bestHit.pz, hx / hlen, 0.2, hz / hlen);
      if (_bestHit.group === 'head') this.audio.headshot();
      else {
        this.audio.hitmarker(killed);
        this.audio.bodyHit();
      }
      if (killed) this.registerKill(this.player, bot, weaponName, _bestHit.group === 'head', true);
      return true;
    }

    if (world && !melee) {
      this.effects.spawnImpact(_worldHit.px, _worldHit.py, _worldHit.pz, _worldHit.nx, _worldHit.ny, _worldHit.nz);
    }
    return false;
  }

  private pierceHitscan(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    damage: number,
    weaponName: string,
    pierce: number,
  ): boolean {
    const world = raycastWorld(ox, oy, oz, dx, dy, dz, range, this.brushes, _worldHit);
    const wall = world ? _worldHit.dist : range;
    const hits: Array<{ id: number; dist: number; group: 'head' | 'chest' | 'limb'; px: number; py: number; pz: number }> = [];
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.team !== 'crimson') continue;
      if (raycastActor(ox, oy, oz, dx, dy, dz, wall, bot.id, bot.pos.x, bot.pos.y, bot.pos.z, bot.height, _actorHit)) {
        hits.push({ id: bot.id, dist: _actorHit.dist, group: _actorHit.group, px: _actorHit.px, py: _actorHit.py, pz: _actorHit.pz });
      }
    }
    hits.sort((a, b) => a.dist - b.dist);
    let any = false;
    for (let i = 0; i < Math.min(pierce, hits.length); i++) {
      const hit = hits[i]!;
      const bot = this.bots[hit.id]!;
      const dmg = playerShotDamage(damage * (1 - i * 0.12), this.player.weapon, hit.dist, hit.group) * this.player.damageScale;
      const hx = bot.pos.x - this.player.pos.x;
      const hz = bot.pos.z - this.player.pos.z;
      const hlen = Math.hypot(hx, hz) || 1;
      if (bot.isDead) continue;
      const killed = bot.applyDamage(dmg, hx / hlen, hz / hlen);
      this.renderer.flashBot(bot.id, hit.group === 'head');
      this.player.damageDealt += dmg;
      this.effects.spawnPopup(hit.px, hit.py + 8, hit.pz, dmg, hit.group === 'head', hit.group === 'head' ? `-${Math.round(dmg)} CRIT!` : `-${Math.round(dmg)}`);
      this.effects.spawnBlood(hit.px, hit.py, hit.pz, hx / hlen, 0.2, hz / hlen);
      this.hud.flashHit(killed, hit.group === 'head');
      if (killed) this.registerKill(this.player, bot, weaponName, hit.group === 'head', true);
      _bestHit.hit = true;
      _bestHit.actorId = hit.id;
      _bestHit.px = hit.px;
      _bestHit.py = hit.py;
      _bestHit.pz = hit.pz;
      _bestHit.dist = hit.dist;
      _bestHit.group = hit.group;
      any = true;
    }
    if (!any && world) {
      this.effects.spawnImpact(_worldHit.px, _worldHit.py, _worldHit.pz, _worldHit.nx, _worldHit.ny, _worldHit.nz);
    }
    return any;
  }

  private chainArc(sourceId: number, radius: number, damage: number, weaponName: string): void {
    const source = this.bots[sourceId];
    if (!source) return;
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.id === sourceId || bot.team !== 'crimson') continue;
      const dx = bot.pos.x - source.pos.x;
      const dz = bot.pos.z - source.pos.z;
      if (dx * dx + dz * dz > radius * radius) continue;
      if (!losClear(source.pos.x, source.pos.y + source.height * 0.6, source.pos.z, bot.pos.x, bot.pos.y + bot.height * 0.6, bot.pos.z, this.brushes)) continue;
      const dmg = damage * this.player.damageScale;
      const killed = bot.applyDamage(dmg, dx, dz);
      this.renderer.flashBot(bot.id, false);
      this.player.damageDealt += dmg;
      this.effects.spawnPopup(bot.pos.x, bot.pos.y + bot.height * 0.7, bot.pos.z, dmg, false, `-${Math.round(dmg)} ARC`);
      this.effects.spawnTracer(source.pos.x, source.pos.y + source.height * 0.6, source.pos.z, bot.pos.x, bot.pos.y + bot.height * 0.6, bot.pos.z);
      if (killed) this.registerKill(this.player, bot, weaponName, false, true);
    }
  }

  private resolveBotShot(bot: Bot, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    this.audio.gunshot(ox, oy, oz, bot.weapon, false);
    const range = bot.weapon === 'pistol' ? 4096 : 8192;
    const world = raycastWorld(ox, oy, oz, dx, dy, dz, range, this.brushes, _worldHit);
    let best = world ? _worldHit.dist : range;
    let hitPlayer = false;
    let hitBot: Bot | null = null;
    let group = _actorHit.group;

    if (this.mode === 'play' && this.player.alive && bot.team !== 'emerald') {
      if (
        raycastActor(ox, oy, oz, dx, dy, dz, best, 99, this.player.pos.x, this.player.pos.y, this.player.pos.z, this.player.height, _actorHit)
      ) {
        best = _actorHit.dist;
        hitPlayer = true;
        group = _actorHit.group;
      }
    }

    for (const other of this.bots) {
      if (!other.active || !other.alive || other.team === bot.team) continue;
      if (raycastActor(ox, oy, oz, dx, dy, dz, best, other.id, other.pos.x, other.pos.y, other.pos.z, other.height, _actorHit)) {
        best = _actorHit.dist;
        hitPlayer = false;
        hitBot = other;
        group = _actorHit.group;
      }
    }

    if (hitPlayer) {
      const dist = Math.hypot(this.player.pos.x - bot.pos.x, this.player.pos.y - bot.pos.y, this.player.pos.z - bot.pos.z);
      const dmg = enemyShotDamage(bot.kind, this.clock.round, bot.weapon, dist, group);
      if (this.player.isDead) {
        /* already liquidated */
      } else {
      const killed = this.player.applyDamage(dmg, bot.pos.x, bot.pos.z);
      bot.damageDealt += dmg;
      if (bot.team === 'emerald') this.roundDamageEmerald += dmg;
      else this.roundDamageCrimson += dmg;
      this.audio.hurt(group === 'head');
      this.view.flinchHit();
      if (killed) {
        this.player.killerId = bot.id;
        this.registerKill(bot, this.player, WEAPONS[bot.weapon].name, group === 'head', false);
        this.spectating = true;
        this.specIndex = 0;
      }
      }
    } else if (hitBot) {
      const dmg = WEAPONS[bot.weapon].damage * hitMultiplier(group);
      const hx = hitBot.pos.x - bot.pos.x;
      const hz = hitBot.pos.z - bot.pos.z;
      const hlen = Math.hypot(hx, hz) || 1;
      if (!hitBot.isDead) {
      const killed = hitBot.applyDamage(dmg, hx / hlen, hz / hlen);
      bot.damageDealt += dmg;
      if (bot.team === 'emerald') this.roundDamageEmerald += dmg;
      else this.roundDamageCrimson += dmg;
      this.renderer.flashBot(hitBot.id, group === 'head');
      if (killed) this.registerKill(bot, hitBot, WEAPONS[bot.weapon].name, group === 'head', false);
      }
    } else if (world) {
      this.effects.spawnImpact(_worldHit.px, _worldHit.py, _worldHit.pz, _worldHit.nx, _worldHit.ny, _worldHit.nz);
    }

    const tx = hitPlayer || hitBot ? _actorHit.px : world ? _worldHit.px : ox + dx * 800;
    const ty = hitPlayer || hitBot ? _actorHit.py : world ? _worldHit.py : oy + dy * 800;
    const tz = hitPlayer || hitBot ? _actorHit.pz : world ? _worldHit.pz : oz + dz * 800;
    this.effects.spawnTracer(ox, oy, oz, tx, ty, tz);
  }

  private pushKill(killer: string, victim: string, weapon: string, headshot: boolean, callout?: string): void {
    this.kills.unshift({ killer, victim, weapon, headshot, ttl: 4, callout });
    if (this.kills.length > 6) this.kills.pop();
  }

  private render(dt: number, alpha: number): void {
    document.body.classList.toggle('lobby', this.mode === 'lobby');
    document.body.classList.remove('prematch');
    document.body.classList.toggle('spectating', this.spectating);
    this.syncPrematchUi();
    if (this.mode === 'lobby' || (!this.started && this.phase === 'lobby')) {
      this.lobby.setRoster(null);
      this.lobby.setLoadout(this.previewWeapon, this.accent, this.cosmetics);
      this.refreshLobbyMeta();
      this.lobby.update(dt);
      this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
      this.hud.setSpectator(false, '', '', false);
      this.hud.setTelemetry(this.fps, 0, true);
      this.syncMobileUi();
      return;
    }

    const cam = this.renderer.camera;
    cam.rotation.order = 'YXZ';
    const follow = this.followTarget();
    if (this.spectating && follow) {
      this.applySpectatorCamera(follow, dt);
      this.view.hideForScope = true;
      this.hud.setScope(false);
    } else if (this.player.alive) {
      const px = this.player.prevPos.x + (this.player.pos.x - this.player.prevPos.x) * alpha;
      const py = this.player.prevPos.y + (this.player.pos.y - this.player.prevPos.y) * alpha;
      const pz = this.player.prevPos.z + (this.player.pos.z - this.player.prevPos.z) * alpha;
      cam.position.set(px, py + this.player.eye, pz);
      cam.rotation.y = this.player.yaw + this.player.punchY;
      cam.rotation.x = this.player.pitch + this.player.punchP;
      const rx = Math.cos(this.player.yaw);
      const rz = -Math.sin(this.player.yaw);
      const strafe = this.player.vel.x * rx + this.player.vel.z * rz;
      cam.rotation.z = clamp(-strafe / 215, -1, 1) * 1.5 * DEG2RAD;
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 9);
        cam.rotation.x += (Math.random() - 0.5) * 0.006 * this.shake;
        cam.rotation.y += (Math.random() - 0.5) * 0.006 * this.shake;
      }
      const scoped = this.player.def.scoped && this.player.ads > 0.55;
      this.view.hideForScope = scoped;
      this.hud.setScope(scoped);
      const targetFov = scoped ? this.baseFov / 2.5 : this.baseFov - this.player.ads * 18;
      if (Math.abs(cam.fov - targetFov) > 0.05) {
        cam.fov = damp(cam.fov, targetFov, 14, dt);
        cam.updateProjectionMatrix();
      }
    }

    const px = this.player.pos.x;
    const pz = this.player.pos.z;
    const hideId =
      this.spectating && this.specCam === 'pov'
        ? this.followedBotId()
        : this.mode === 'play' && this.localSlot >= 0
          ? this.localSlot
          : -1;
    this.renderer.syncBots(this.bots, alpha, dt, hideId);
    this.renderer.syncPlayerShadow(px, this.player.pos.y, pz, this.mode === 'play' && this.player.alive && !this.spectating);
    this.renderer.updateAtmosphere(dt, cam.position.x, cam.position.z);
    this.effects.update(dt);
    const showView = this.mode === 'play' && this.player.alive && !this.spectating;
    this.view.update(
      dt,
      showView ? this.viewLookDX : 0,
      showView ? this.viewLookDY : 0,
      showView ? this.player.speed : 0,
      this.player.onGround,
      showView,
      this.player.ads > 0.45,
    );
    this.renderer.render(this.view.scene, this.view.camera, showView);

    const moveGap = Math.min(18, this.player.speed * 0.045);
    const punchGap = Math.abs(this.player.punchP) * 180 + Math.abs(this.player.punchY) * 180;
    const airGap = this.player.onGround ? 0 : 8;
    const gap = (4 + moveGap + punchGap + airGap + (this.player.state.sprayIndex > 0 ? 2 : 0)) * (1 - this.player.ads * 0.45);

    this.hud.update(
      dt,
      this.player,
      this.bots,
      this.kills,
      this.effects.popups,
      cam,
      this.input.scoreboard,
      this.fps,
      this.frameMs,
      this.tickRate,
      this.player.speed,
      gap,
      this.spectating,
      this.scoreRows(),
    );
    const banner = this.clock.hudLine();
    this.hud.setRoundHud(this.phaseTime, this.unbanked, this.scoreCrimson, banner, this.player.cash);
    this.hud.setTelemetry(this.fps, 0, this.mode === 'play');
    const waveBreak = this.phase === 'buy' && this.player.alive && !this.spectating;
    this.setBuyWindowVisible(waveBreak);
    if (waveBreak) {
      const timer = document.getElementById('buy-window-timer');
      if (timer) timer.textContent = String(Math.max(0, Math.ceil(this.phaseTime)));
    }
    this.setExtractVisible(false);
    const remaining = Math.max(0, this.waveQuota - this.waveKilled);
    const combo = this.combo >= 2 ? ` · COMBO ${this.combo}x` : '';
    const nextGun = nextWeaponUnlock(this.clock.round);
    const unlockHint = nextGun && !this.player.owned[nextGun.id] ? ` · NEXT GUN WAVE ${nextGun.afterWave}` : '';
    this.hud.setObjective(`WAVE ${this.clock.round} · ${remaining} / ${this.waveQuota} HOSTILES LEFT${combo} · LV ${this.runLevel}${unlockHint}`);
    this.hud.setLastHostile(remaining <= 2 && remaining > 0 && this.phase === 'live');
    this.hud.setExtractHint(false);
    this.renderer.setExtractVisible(false);
    if (this.spectating) {
      const target = this.followTarget();
      this.hud.setSpectator(true, target?.name ?? 'SPECTATING', this.specCam === 'pov' ? 'POV' : 'CHASE', false);
    } else {
      this.hud.setSpectator(false, '', '', false);
    }
    this.syncMobileUi();
  }

  private bindMenus(): void {
    document.getElementById('demo-tdm')?.addEventListener('click', () => {
      if (this.started && this.paused && this.mode === 'play') {
        this.resumeMatch();
        return;
      }
      void this.startGauntlet();
    });
    document.getElementById('play-mp')?.addEventListener('click', (e) => {
      e.preventDefault();
    });
    document.getElementById('pause-resume')?.addEventListener('click', () => this.resumeMatch());
    document.getElementById('pause-exit')?.addEventListener('click', () => this.returnLobby());
    document.getElementById('run-it-back')?.addEventListener('click', () => {
      void this.startGauntlet();
    });
    document.getElementById('spectate-match')?.addEventListener('click', () => this.spectateLive());
    document.getElementById('chat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chat-input') as HTMLInputElement | null;
      const text = input?.value.trim() ?? '';
      if (!text) return;
      if (input) input.value = '';
    });
    document.getElementById('play-again')?.addEventListener('click', () => {
      void this.startGauntlet();
    });
    document.getElementById('return-lobby')?.addEventListener('click', () => this.returnLobby());
    document.getElementById('spec-prev')?.addEventListener('click', () => this.cycleSpec(-1));
    document.getElementById('spec-next')?.addEventListener('click', () => this.cycleSpec(1));
    document.getElementById('spec-cam')?.addEventListener('click', () => {
      this.specCam = this.specCam === 'pov' ? 'chase' : 'pov';
    });
    document.getElementById('spec-join')?.addEventListener('click', () => {
      void this.startGauntlet();
    });

    document.querySelectorAll<HTMLButtonElement>('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('on'));
        tab.classList.add('on');
        const id = tab.dataset.tab;
        document.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.panel !== id);
        });
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-primary]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.primary = btn.dataset.primary as WeaponId;
        this.previewWeapon = this.primary;
        document.querySelectorAll('[data-primary]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
        this.persistLoadout();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-secondary]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.secondary = btn.dataset.secondary as WeaponId;
        this.previewWeapon = this.secondary;
        document.querySelectorAll('[data-secondary]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
        this.persistLoadout();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-accent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.accent = Number.parseInt(btn.dataset.accent ?? '00e676', 16);
        document.querySelectorAll('[data-accent]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
      });
    });

    const vol = document.getElementById('vol') as HTMLInputElement | null;
    const volVal = document.getElementById('vol-val');
    vol?.addEventListener('input', () => {
      this.volume = Number(vol.value);
      if (volVal) volVal.textContent = this.volume.toFixed(2);
      this.audio.setVolume(this.volume);
    });
    const fov = document.getElementById('fov') as HTMLInputElement | null;
    const fovVal = document.getElementById('fov-val');
    fov?.addEventListener('input', () => {
      this.baseFov = Number(fov.value);
      if (fovVal) fovVal.textContent = String(this.baseFov);
    });
  }

  private bindLobbyDrag(canvas: HTMLCanvasElement): void {
    const start = (x: number) => {
      if (this.mode !== 'lobby') return;
      this.dragLobby = true;
      this.lastDragX = x;
    };
    const move = (x: number) => {
      if (!this.dragLobby || this.mode !== 'lobby') return;
      this.lobby.addYaw((x - this.lastDragX) * 0.01);
      this.lastDragX = x;
    };
    const end = () => {
      if (!this.dragLobby) return;
      this.dragLobby = false;
      this.lobby.releaseDrag();
    };
    canvas.addEventListener('pointerdown', (e) => start(e.clientX));
    window.addEventListener('pointermove', (e) => move(e.clientX));
    window.addEventListener('pointerup', end);
  }

  private tickMatch(dt: number): void {
    if (!this.started || this.paused) return;
    if (this.phase === 'lobby' || this.phase === 'liquidated' || this.phase === 'banked') return;
    if (this.phase === 'countdown') {
      const cue = this.clock.countdownLabel();
      if (cue !== this.countdownCue) {
        this.countdownCue = cue;
        this.audio.countdown(cue === 'LIQUIDATE!');
      }
    }
    if (this.comboT > 0) this.comboT = Math.max(0, this.comboT - dt);
    else this.combo = 0;
    if (this.roundBannerT > 0) this.roundBannerT = Math.max(0, this.roundBannerT - dt);
    this.tickBossPulse(dt);
    const alive = this.bots.filter((b) => b.active && b.alive).length;
    const waveCleared = this.phase === 'live' && this.waveKilled >= this.waveQuota && alive <= 0 && this.waveQueue.length === 0;
    const event = this.clock.tick(dt, waveCleared, this.player.alive);
    this.syncClock();
    if (event === 'live') {
      this.setBuyWindowVisible(false);
      this.flashRoundBanner();
      this.audio.setMusicMood(this.clock.round % 5 === 0 ? 'boss' : 'combat');
    }
    if (event === 'wave_clear') this.advanceWave();
    if (!this.player.alive) this.showLiquidated();
  }

  private registerKill(
    attacker: { kills: number; headshots: number; cash?: number },
    victim: Player | Bot,
    weapon: string,
    headshot: boolean,
    localAttacker: boolean,
  ): void {
    attacker.kills += 1;
    if (headshot) attacker.headshots += 1;
    const reward = killReward(headshot);
    if (typeof attacker.cash === 'number') attacker.cash += reward;
    const victimName = victim === this.player ? 'YOU' : 'name' in victim ? victim.name : 'TARGET';
    const killerName = attacker === this.player ? 'YOU' : ((attacker as { name?: string }).name ?? 'AGENT');
    const kind = victim !== this.player && 'kind' in victim ? victim.kind : null;
    const callout = killCallout(kind, victimName);
    this.pushKill(killerName, victimName, weapon, headshot, callout.title);
    if (localAttacker) {
      const boss = kind === 'maker';
      this.unbanked += killScore(headshot, this.clock.multiplier, boss);
      this.clock.score = this.unbanked;
      this.player.heal(KILL_HEAL);
      this.waveKilled += 1;
      this.combo = this.comboT > 0 ? this.combo + 1 : 1;
      this.comboT = 3.2;
      this.spawnNextHostile();
      this.grantXp(100 + (headshot ? 50 : 0) + this.combo * 10);
      this.hud.showKill(victimName, headshot, kind);
      this.audio.liquidate(kind ?? 'generic', headshot);
      this.effects.spawnPopup(this.player.pos.x, this.player.pos.y + 80, this.player.pos.z, reward, headshot, `+$${reward}`);
      void this.bankScore(this.unbanked, false, false);
    }
  }

  private advanceWave(): void {
    const cleared = this.clock.round;
    const bonus = waveClearBonus(cleared);
    this.player.cash += bonus;
    this.player.heal(WAVE_HEAL);
    this.player.armor = Math.min(100, this.player.armor + 15);
    this.player.refillOwned();
    this.unbanked += bonus;
    this.grantXp(250 + this.combo * 15);
    this.audio.waveClear();
    const unlocked = weaponUnlockAfter(cleared);
    if (unlocked && !this.player.owned[unlocked]) {
      this.player.giveWeapon(unlocked);
      this.view.setWeapon(this.player.weapon);
      this.audio.weaponUnlock();
    }
    this.clock.round += 1;
    this.clock.multiplier = 1 + (this.clock.round - 1) * 0.15;
    this.clock.beginBuy();
    this.syncClock();
    this.spawnWave();
    this.audio.setMusicMood('break');
    const next = waveForRound(this.clock.round);
    const gunName = unlocked ? WEAPONS[unlocked].name : '';
    this.hud.showRoundCallout(
      unlocked ? `WEAPON UNLOCKED — ${gunName}` : `WAVE ${cleared} CLEARED · STACK +$${bonus}`,
      unlocked
        ? `WAVE ${cleared} CLEARED · CASH STACK $${this.player.cash} · WAVE ${this.clock.round} INCOMING`
        : `CASH STACK $${this.player.cash} · WAVE ${this.clock.round} INCOMING: ${next.quota} HOSTILES`,
      unlocked ? 3.4 : 2.6,
    );
    void this.bankScore(this.unbanked, false, false);
  }

  private grantXp(amount: number): void {
    const result = applyXp(this.runLevel, this.runXp, amount);
    this.runLevel = result.level;
    this.runXp = result.xp;
    if (this.profile) {
      this.profile.stats.level = this.runLevel;
      this.profile.stats.xp = this.runXp;
      this.profile.stats.liquidations += 0;
    }
    localStorage.setItem('liquidated.xp', JSON.stringify({ level: this.runLevel, xp: this.runXp }));
    if (result.leveled) {
      this.audio.levelUp();
      this.hud.showRoundCallout(`LEVEL ${this.runLevel} · ${rankForLevel(this.runLevel)}`, 'NEW RANK PROGRESS');
    }
  }

  private flashRoundBanner(): void {
    this.roundBannerT = 2.5;
    const boss = this.clock.round % 5 === 0;
    const title = boss ? `WAVE ${this.clock.round} — BOSS WAVE: THE MARKET MAKER` : `WAVE ${this.clock.round} — ${this.waveQuota} HOSTILES`;
    this.hud.showRoundCallout(title, 'ELIMINATE ALL TARGETS');
  }

  private tickBossPulse(dt: number): void {
    if (this.phase !== 'live' || !this.player.alive) return;
    const maker = this.bots.find((b) => b.active && b.alive && b.kind === 'maker');
    if (!maker) return;
    if (maker.aoe > 0) {
      maker.aoe = Math.max(0, maker.aoe - dt);
      if (maker.aoe <= 0) {
        const dx = this.player.pos.x - maker.pos.x;
        const dz = this.player.pos.z - maker.pos.z;
        if (dx * dx + dz * dz < 220 * 220) {
          this.player.applyDamage(BOSS_SHOCKWAVE, maker.pos.x, maker.pos.z);
          this.audio.hurt(false);
          this.shake = 1.4;
        }
      }
      return;
    }
    this.makerPulse += dt;
    if (this.makerPulse < 4.2) return;
    this.makerPulse = 0;
    maker.aoe = 0.8;
  }

  private tickSpectatorInput(): void {
    if (!this.spectating) return;
    if (this.input.specPrev) this.cycleSpec(-1);
    if (this.input.specNext) this.cycleSpec(1);
    if (this.input.specCamToggle) this.specCam = this.specCam === 'pov' ? 'chase' : 'pov';
    if (this.input.specSlot >= 1 && this.input.specSlot <= 6) this.specIndex = this.input.specSlot - 1;
    if (this.input.weaponSlot >= 1 && this.input.weaponSlot <= 3) this.specIndex = this.input.weaponSlot - 1;
  }

  private cycleSpec(dir: number): void {
    const n = this.specTargets().length;
    if (n <= 0) return;
    this.specIndex = (this.specIndex + dir + n) % n;
  }

  private specTargets(): Array<{ name: string; x: number; y: number; z: number; yaw: number; pitch: number; eye: number; alive: boolean }> {
    const out: Array<{ name: string; x: number; y: number; z: number; yaw: number; pitch: number; eye: number; alive: boolean }> = [];
    if (this.mode === 'play' && !this.inOnlineSession()) {
      out.push({
        name: 'YOU',
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        eye: this.player.eye,
        alive: this.player.alive,
      });
    }
    for (const bot of this.bots) {
      if (!bot.active) continue;
      out.push({
        name: bot.name,
        x: bot.pos.x,
        y: bot.pos.y,
        z: bot.pos.z,
        yaw: bot.yaw,
        pitch: bot.pitch,
        eye: STAND_EYE,
        alive: bot.alive,
      });
    }
    return out;
  }

  private followedBotId(): number {
    const target = this.followTarget();
    if (!target) return -1;
    const bot = this.bots.find((b) => b.active && b.name === target.name);
    return bot ? bot.id : -1;
  }

  private followTarget() {
    const list = this.specTargets();
    if (list.length === 0) return null;
    if (this.specIndex >= list.length) this.specIndex = 0;
    const current = list[this.specIndex]!;
    if (current.alive) return current;
    const live = list.find((t) => t.alive);
    return live ?? current;
  }

  private applySpectatorCamera(
    target: { x: number; y: number; z: number; yaw: number; pitch: number; eye: number },
    dt: number,
  ): void {
    const cam = this.renderer.camera;
    if (this.specCam === 'pov') {
      cam.position.set(target.x, target.y + target.eye, target.z);
      cam.rotation.y = target.yaw;
      cam.rotation.x = target.pitch;
      cam.rotation.z = 0;
    } else {
      const backX = Math.sin(target.yaw) * 110;
      const backZ = Math.cos(target.yaw) * 110;
      _specCam.set(target.x + backX, target.y + target.eye + 46, target.z + backZ);
      cam.position.lerp(_specCam, 1 - Math.exp(-8 * dt));
      cam.lookAt(target.x, target.y + target.eye, target.z);
    }
    if (Math.abs(cam.fov - this.baseFov) > 0.05) {
      cam.fov = this.baseFov;
      cam.updateProjectionMatrix();
    }
  }

  private enemiesFor(team: 'emerald' | 'crimson'): EnemyRef[] {
    const out: EnemyRef[] = [];
    if (this.mode === 'play' && team === 'crimson') {
      out.push({
        id: 99,
        kind: 'player',
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        eye: this.player.eye,
        height: this.player.height,
        alive: this.player.alive,
      });
    }
    for (const bot of this.bots) {
      if (!bot.active || bot.team === team) continue;
      out.push({
        id: bot.id,
        kind: 'bot',
        x: bot.pos.x,
        y: bot.pos.y,
        z: bot.pos.z,
        eye: STAND_EYE,
        height: bot.height,
        alive: bot.alive,
      });
    }
    return out;
  }

  private scoreRows(): ScoreRow[] {
    _scoreRows.length = 0;
    if (this.mode === 'play') {
      _scoreRows.push({
        name: 'YOU',
        team: 'EMERALD',
        kills: this.player.kills,
        deaths: this.player.deaths,
        headshots: this.player.headshots,
        cash: this.player.cash,
        alive: this.player.alive,
        you: true,
      });
    }
    for (const bot of this.bots) {
      if (!bot.active) continue;
      _scoreRows.push({
        name: bot.name,
        team: bot.team === 'emerald' ? 'EMERALD' : 'CRIMSON',
        kills: bot.kills,
        deaths: bot.deaths,
        headshots: bot.headshots,
        cash: bot.cash,
        alive: bot.alive,
      });
    }
    _scoreRows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    return _scoreRows;
  }

  private listenerPose(): { x: number; y: number; z: number; yaw: number; pitch: number } {
    const follow = this.spectating ? this.followTarget() : null;
    if (follow) return { x: follow.x, y: follow.y + follow.eye, z: follow.z, yaw: follow.yaw, pitch: follow.pitch };
    return {
      x: this.player.pos.x,
      y: this.player.pos.y + this.player.eye,
      z: this.player.pos.z,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
    };
  }

  private resolvePlayerCrowd(): void {
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive) continue;
      separateCircles(this.player.pos, bot.pos, PLAYER_RADIUS * 2 + 8, 0.15);
    }
    depenetrate(this.player.pos, this.player.height, PLAYER_RADIUS, this.brushes);
  }

  private bindOnline(): void {
    if (isLocalHost()) document.getElementById('dev-login')?.classList.remove('hidden');
    document.getElementById('connect-wallet')?.addEventListener('click', () => {
      void this.login(false);
    });
    document.getElementById('play-guest')?.addEventListener('click', () => {
      void this.loginGuest();
    });
    document.getElementById('dev-login')?.addEventListener('click', () => {
      void this.login(true);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-visor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cosmetics.visor = btn.dataset.visor as VisorId;
        document.querySelectorAll('[data-visor]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
        this.persistCosmetics();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-armor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cosmetics.armor = btn.dataset.armor as ArmorId;
        document.querySelectorAll('[data-armor]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
        this.persistCosmetics();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-headgear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cosmetics.headgear = btn.dataset.headgear as HeadgearId;
        document.querySelectorAll('[data-headgear]').forEach((b) => b.classList.toggle('on', b === btn));
        this.refreshLoadoutPreview();
        this.persistCosmetics();
      });
    });
    document.getElementById('creator-callsign')?.addEventListener('input', () => {
      void this.checkCallsign();
    });
    document.getElementById('creator-save')?.addEventListener('click', () => {
      void this.saveCharacter();
    });
  }

  private async login(mock: boolean): Promise<void> {
    try {
      const signed = mock ? await connectMockWallet() : await connectPhantom();
      const auth = await verifyLogin(signed.wallet, signed.nonce, signed.signature);
      this.token = auth.token;
      this.wallet = signed.wallet;
      this.profile = null;
      sessionStorage.removeItem('liquidated.guestToken');
      localStorage.setItem('liquidated.token', this.token);
      localStorage.setItem('liquidated.wallet', this.wallet);
      this.refreshLobbyMeta();
      if (auth.profile) {
        this.applyProfile(auth.profile as PlayerProfile);
        this.enterLobbyFromAuth();
      } else {
        this.profile = null;
        this.showCreator();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      const status = document.getElementById('creator-callsign-status');
      if (status) status.textContent = msg;
      else window.alert(msg);
    }
  }

  private applyProfile(profile: PlayerProfile): void {
    profile.stats.level = profile.stats.level ?? 1;
    profile.stats.xp = profile.stats.xp ?? 0;
    this.profile = profile;
    this.runLevel = profile.stats.level;
    this.runXp = profile.stats.xp;
    this.cosmetics = { visor: profile.visor, armor: profile.armor, headgear: profile.headgear };
    this.accent = VISOR_COLORS[profile.visor];
    this.syncLoadoutUi();
    this.refreshLoadoutPreview();
    this.refreshLobbyMeta();
  }

  private enterLobbyFromAuth(): void {
    document.getElementById('creator')?.classList.add('hidden');
    this.returnLobby();
  }

  private async checkCallsign(): Promise<void> {
    const input = document.getElementById('creator-callsign') as HTMLInputElement | null;
    const status = document.getElementById('creator-callsign-status');
    if (!input || !status) return;
    const callsign = input.value.trim();
    if (!/^[A-Za-z0-9]{3,16}$/.test(callsign)) {
      status.textContent = '3–16 letters or numbers';
      return;
    }
    const res = await fetch(`${apiBase()}/profile/check?callsign=${encodeURIComponent(callsign)}`);
    const data = (await res.json()) as { available?: boolean };
    status.textContent = data.available ? 'Callsign available' : 'Callsign taken';
  }

  private async saveCharacter(): Promise<void> {
    const input = document.getElementById('creator-callsign') as HTMLInputElement | null;
    const status = document.getElementById('creator-callsign-status');
    const callsign = input?.value.trim() ?? '';
    const res = await fetch(`${apiBase()}/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: this.token, callsign, ...this.cosmetics }),
    });
    const data = (await res.json()) as { profile?: PlayerProfile; error?: string };
    if (!res.ok || !data.profile) {
      if (status) status.textContent = data.error ?? 'Could not save';
      return;
    }
    this.applyProfile(data.profile);
    this.enterLobbyFromAuth();
  }

  private async loginGuest(): Promise<boolean> {
    try {
      const res = await fetch(`${apiBase()}/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.cosmetics),
      });
      const data = (await res.json()) as { token?: string; profile?: PlayerProfile; error?: string };
      if (!res.ok || !data.token || !data.profile) {
        window.alert(data.error ?? 'Could not start a guest session');
        return false;
      }
      this.token = data.token;
      this.wallet = data.profile.wallet;
      sessionStorage.setItem('liquidated.guestToken', this.token);
      localStorage.removeItem('liquidated.token');
      localStorage.removeItem('liquidated.wallet');
      this.applyProfile(data.profile);
      return true;
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not start a guest session');
      return false;
    }
  }

  private spectateLive(): void {
    void this.startGauntlet();
  }

  private inOnlineSession(): boolean {
    return false;
  }


  private async restoreSession(): Promise<void> {
    const guestToken = sessionStorage.getItem('liquidated.guestToken') ?? '';
    const token = localStorage.getItem('liquidated.token') ?? guestToken;
    const wallet = localStorage.getItem('liquidated.wallet') ?? '';
    if (!token) return;
    try {
      const res = await fetch(`${apiBase()}/profile?token=${encodeURIComponent(token)}`);
      const data = (await res.json()) as { profile?: PlayerProfile | null };
      if (!res.ok) return;
      this.token = token;
      this.wallet = data.profile?.wallet || wallet;
      if (data.profile) {
        this.applyProfile(data.profile);
        if (!this.started) this.enterLobbyFromAuth();
      } else if (this.wallet && !this.wallet.startsWith('guest_')) {
        this.profile = null;
        this.showCreator();
      }
    } catch {
      /* offline fallback keeps the local menu playable */
    }
  }

  private refreshLoadoutPreview(): void {
    this.accent = VISOR_COLORS[this.cosmetics.visor];
    this.lobby.setLoadout(this.previewWeapon, this.accent, this.cosmetics);
  }

  private persistLoadout(): void {
    localStorage.setItem(
      'liquidated.loadout',
      JSON.stringify({ primary: this.primary, secondary: this.secondary, cosmetics: this.cosmetics }),
    );
  }

  private persistCosmetics(): void {
    this.persistLoadout();
    if (this.profile) {
      this.profile = { ...this.profile, ...this.cosmetics };
    }
    if (!this.token || !this.profile) return;
    void fetch(`${apiBase()}/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: this.token, callsign: this.profile.callsign, ...this.cosmetics }),
    }).catch(() => {
      /* join still sends the current cosmetics */
    });
  }

  private loadSavedLoadout(): void {
    try {
      const raw = localStorage.getItem('liquidated.loadout');
      if (!raw) return;
      const data = JSON.parse(raw) as { primary?: WeaponId; secondary?: WeaponId; cosmetics?: Cosmetics };
      if (data.primary && PRIMARY_IDS.includes(data.primary)) this.primary = data.primary;
      if (data.secondary && SECONDARY_IDS.includes(data.secondary)) this.secondary = data.secondary;
      if (
        data.cosmetics &&
        data.cosmetics.visor in VISOR_COLORS &&
        (data.cosmetics.armor === 'obsidian' ||
          data.cosmetics.armor === 'carbon' ||
          data.cosmetics.armor === 'desert' ||
          data.cosmetics.armor === 'arctic') &&
        (data.cosmetics.headgear === 'helmet' || data.cosmetics.headgear === 'hood' || data.cosmetics.headgear === 'cyber')
      ) {
        this.cosmetics = {
          visor: data.cosmetics.visor,
          armor: data.cosmetics.armor,
          headgear: data.cosmetics.headgear,
        };
      }
      this.previewWeapon = this.primary;
      this.accent = VISOR_COLORS[this.cosmetics.visor];
      this.syncLoadoutUi();
    } catch {
      /* keep defaults */
    }
  }

  private syncLoadoutUi(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-primary]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.primary === this.primary);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-secondary]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.secondary === this.secondary);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-visor]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.visor === this.cosmetics.visor);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-armor]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.armor === this.cosmetics.armor);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-headgear]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.headgear === this.cosmetics.headgear);
    });
  }

  private refreshLobbyMeta(): void {
    const liveEl = document.getElementById('status-live-text');
    if (liveEl) liveEl.textContent = `LV ${this.profile?.stats.level ?? this.runLevel} · ${rankForLevel(this.profile?.stats.level ?? this.runLevel)} · ${this.profile?.stats.xp ?? this.runXp}/${xpToNext(this.profile?.stats.level ?? this.runLevel)} XP`;
    const card = document.getElementById('player-card');
    const callsign = document.getElementById('player-callsign');
    const wallet = document.getElementById('player-wallet');
    const stats = document.getElementById('player-stats');
    const liq = document.getElementById('stat-liq');
    const kdEl = document.getElementById('stat-kd');
    const wins = document.getElementById('stat-wins');
    const pill = document.getElementById('wallet-pill');
    const pillName = document.getElementById('wallet-pill-name');
    const connect = document.getElementById('connect-wallet');
    const guestBtn = document.getElementById('play-guest');
    const dev = document.getElementById('dev-login');
    const guest = (this.wallet || this.profile?.wallet || '').startsWith('guest_');
    if (this.profile && card) {
      card.classList.remove('hidden');
      const kd = this.profile.stats.deaths === 0 ? this.profile.stats.liquidations.toFixed(2) : (this.profile.stats.liquidations / this.profile.stats.deaths).toFixed(2);
      if (callsign) callsign.textContent = this.profile.callsign;
      if (wallet) wallet.textContent = guest ? 'GUEST · STATS OFF' : truncateWallet(this.wallet || this.profile.wallet);
      if (stats) stats.textContent = guest ? 'Guest session · stats are not saved' : `LIQ ${this.profile.stats.liquidations} · D ${this.profile.stats.deaths} · K/D ${kd} · HS ${this.profile.stats.headshots} · WINS ${this.profile.stats.wins}`;
      if (liq) liq.textContent = guest ? '—' : String(this.profile.stats.liquidations);
      if (kdEl) kdEl.textContent = guest ? '—' : kd;
      if (wins) wins.textContent = guest ? '—' : String(this.profile.stats.wins);
      if (pillName) pillName.textContent = this.profile.callsign;
      pill?.classList.remove('hidden');
      connect?.classList.add('hidden');
      guestBtn?.classList.add('hidden');
      dev?.classList.add('hidden');
    } else if (this.needsAccount()) {
      if (callsign) callsign.textContent = 'NEW AGENT';
      if (liq) liq.textContent = '—';
      if (kdEl) kdEl.textContent = '—';
      if (wins) wins.textContent = '—';
      if (wallet) wallet.textContent = truncateWallet(this.wallet);
      if (pillName) pillName.textContent = 'CREATE ACCOUNT';
      pill?.classList.remove('hidden');
      connect?.classList.add('hidden');
      guestBtn?.classList.add('hidden');
      dev?.classList.add('hidden');
    } else {
      if (callsign) callsign.textContent = 'GUEST';
      if (liq) liq.textContent = '0';
      if (kdEl) kdEl.textContent = '0.00';
      if (wins) wins.textContent = '0';
      pill?.classList.add('hidden');
      connect?.classList.remove('hidden');
      guestBtn?.classList.remove('hidden');
    }
    const demo = document.getElementById('demo-tdm') as HTMLButtonElement | null;
    if (demo) demo.disabled = this.needsAccount();
  }

  private exposeDebug(): void {
    const game = this;
    (window as unknown as { __VECTOR__?: unknown }).__VECTOR__ = {
      state: () => ({
        x: game.player.pos.x,
        y: game.player.pos.y,
        z: game.player.pos.z,
        speed: game.player.speed,
        health: game.player.health,
        armor: game.player.armor,
        alive: game.player.alive,
        ads: game.player.ads,
        fps: game.fps,
        frameMs: game.frameMs,
        tickRate: game.tickRate,
        weapon: game.player.weapon,
        mag: game.player.state.mag,
        reserve: game.player.state.reserve,
        reloading: game.player.state.reload > 0,
        cash: game.player.cash,
        owned: Object.entries(game.player.owned).filter(([, on]) => on).map(([id]) => id),
        primary: game.player.primary,
        secondary: game.player.secondary,
        ping: 0,
        phase: game.phase,
        phaseTime: game.phaseTime,
        scoreYou: game.scoreEmerald,
        scoreThem: game.scoreCrimson,
        mode: game.mode,
        spectating: game.spectating,
        yaw: game.player.yaw,
        pitch: game.player.pitch,
        sprintLock: game.input.touchSprintLock,
        aimAssist: game.input.aimAssist,
        pixelRatio: game.renderer.renderer.getPixelRatio(),
        shadows: game.renderer.renderer.shadowMap.enabled,
        localSlot: game.localSlot,
        unbanked: game.unbanked,
        multiplier: game.clock.multiplier,
        wave: game.waveLabel,
        paused: game.paused,
        round: game.clock.round,
        lastTracer: game.lastTracer,
        cam: { x: game.renderer.camera.position.x, y: game.renderer.camera.position.y, z: game.renderer.camera.position.z },
        muzzleNdc: (() => {
          const v = new THREE.Vector3();
          game.view.getMuzzleNdc(v);
          return { x: v.x, y: v.y, z: v.z };
        })(),
        tracerNdc: (() => {
          const v = new THREE.Vector3(game.lastTracer.x, game.lastTracer.y, game.lastTracer.z);
          v.project(game.renderer.camera);
          return { x: v.x, y: v.y, z: v.z };
        })(),
        bots: game.bots.map((b) => ({
          id: b.id,
          x: b.pos.x,
          y: b.pos.y,
          z: b.pos.z,
          onGround: b.onGround,
          alive: b.alive,
          active: b.active,
          team: b.team,
          state: b.state,
          lane: b.lane,
          speed: Math.hypot(b.vel.x, b.vel.z),
          kind: b.kind,
        })),
      }),
      start: () => game.startGauntlet(),
      skipBuy: () => {
        game.clock.beginLive();
        game.syncClock();
        game.setBuyWindowVisible(false);
      },
      clearWave: () => {
        for (let guard = 0; guard < 64 && (game.waveQueue.length > 0 || game.bots.some((b) => b.active && b.alive)); guard++) {
          const bot = game.bots.find((b) => b.active && b.alive);
          if (!bot) {
            game.spawnNextHostile();
            continue;
          }
          bot.applyDamage(9999, 0, 1);
          game.registerKill(game.player, bot, 'P-12', false, true);
        }
      },
      killPlayer: () => game.player.applyDamage(9999, 0, 1),
      hurt: (n = 12) => game.player.applyDamage(n, 0, 1),
      killOne: () => {
        const bot = game.bots.find((b) => b.active && b.alive);
        if (bot) {
          bot.applyDamage(9999, 0, 1);
          game.registerKill(game.player, bot, 'P-12', false, true);
        }
      },
    };
  }
}

