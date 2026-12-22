import { GameAudio } from './audio.ts';
import { Bot, type EnemyRef } from './bots.ts';
import { depenetrate, makeRayHit, raycastWorld, separateCircles } from './collision.ts';
import {
  BOT_COUNT,
  DEG2RAD,
  MAX_FRAME_DT,
  MAX_TICKS_PER_FRAME,
  MOUSE_YAW,
  PLAYER_RADIUS,
  STAND_EYE,
  TICK_DT,
  TICK_RATE,
} from './constants.ts';
import { killReward } from './economy.ts';
import { Effects } from './effects.ts';
import { inBuyZone, MatchClock, type RoundTally } from './match.ts';
import { makeActorHit, raycastActor } from './hitboxes.ts';
import { Hud, type ScoreRow } from './hud.ts';
import { Input } from './input.ts';
import { LobbyScene } from './lobby.ts';
import { buildBrushes, buildWaypoints, PLAYER_SPAWN, teamSpawns } from './map.ts';
import { isPortrait, isTouchDevice } from './mobile.ts';
import { TouchControls } from './touch.ts';
import { angDelta, clamp, damp, lookDir, randSpread } from './math.ts';
import { Player } from './player.ts';
import { Renderer } from './renderer.ts';
import { PRIMARY_IDS, SECONDARY_IDS, type GameMode, type KillEvent, type RoundPhase, type SpecCam, type WeaponId } from './types.ts';
import { Viewmodel } from './viewmodel.ts';
import { hitMultiplier, weaponSpread, WEAPONS } from './weapons.ts';
import { NetClient, SnapshotBuffer } from '../net/client.ts';
import {
  DEFAULT_COSMETICS,
  VISOR_COLORS,
  type ArmorId,
  type Cosmetics,
  type HeadgearId,
  type ChatMsg,
  type PlayerProfile,
  type ServerMsg,
  type SnapshotMsg,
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
const _zeroAxis = { x: 0, z: 0 };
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
  private net = new NetClient();
  private snaps = new SnapshotBuffer();
  private token = '';
  private wallet = '';
  private profile: PlayerProfile | null = null;
  private cosmetics: Cosmetics = { ...DEFAULT_COSMETICS };
  private localSlot = -1;
  private queued = false;
  private lastQueueJoin = 0;
  private inputSeq = 0;
  private lastSnap: SnapshotMsg | null = null;
  private matchBanner = false;
  private lastTracer = { x: 0, y: 0, z: 0, local: false };
  private viewLookDX = 0;
  private viewLookDY = 0;
  private needSpawnSync = false;
  private netReload = false;
  private demoMatch = false;
  private chatLines: ChatMsg[] = [];
  private enteredLive = false;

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
    this.net.onMessage = (msg) => this.onNet(msg);
    this.net.onStatus = (connected) => this.onNetStatus(connected);
    this.net.connect();
    void this.restoreSession();
    canvas.addEventListener('click', () => {
      if (this.mobile || !this.started || this.mode !== 'play' || this.paused || this.spectating) return;
      if (this.phase !== 'live' && this.phase !== 'buy') return;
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

  private startDemo(): void {
    if (this.net.connected) this.net.send({ type: 'leave' });
    this.localSlot = -1;
    this.queued = false;
    this.demoMatch = true;
    this.mode = 'play';
    this.spectating = false;
    this.beginMatch(false);
  }

  private startSpectate(): void {
    this.mode = 'spectate';
    this.spectating = true;
    this.specIndex = 0;
    this.specCam = 'pov';
    this.beginMatch(true);
  }

  private beginMatch(allBots: boolean): void {
    this.started = true;
    this.paused = false;
    this.matchBanner = false;
    this.clock.start();
    this.syncClock();
    this.roundDamageEmerald = 0;
    this.roundDamageCrimson = 0;
    this.kills.length = 0;
    this.audio.unlock();
    this.hud.setMenuVisible(false);
    this.hud.setMatchEnd(false, '', '');
    this.hud.setBuyVisible(false);
    this.player.pistolStart(this.accent);
    this.player.kills = 0;
    this.player.deaths = 0;
    this.player.headshots = 0;
    this.player.damageDealt = 0;
    this.player.alive = !allBots;
    if (!allBots) this.spawnLocal();
    this.view.setWeapon(this.player.weapon);
    for (const bot of this.bots) {
      bot.active = this.demoMatch ? bot.id !== 2 : allBots || bot.id !== 2;
      bot.kills = 0;
      bot.deaths = 0;
      bot.headshots = 0;
      bot.damageDealt = 0;
      bot.pistolStart();
      if (bot.active) bot.spawn(this.brushes);
    }
    if (!this.mobile && this.mode === 'play') this.input.requestLock();
    this.syncMobileUi();
  }

  private spawnLocal(): void {
    const spots = teamSpawns('emerald');
    const s = spots[0]!;
    this.player.spawn(s.x, s.y, s.z, this.brushes);
    this.player.yaw = Math.PI;
  }

  private syncClock(): void {
    this.phase = this.clock.phase;
    this.phaseTime = this.clock.phaseTime;
    this.scoreEmerald = this.clock.scoreEmerald;
    this.scoreCrimson = this.clock.scoreCrimson;
  }

  private returnLobby(): void {
    if (this.net.connected) this.net.send({ type: 'leave' });
    this.localSlot = -1;
    this.queued = false;
    this.mode = 'lobby';
    this.phase = 'lobby';
    this.started = false;
    this.paused = false;
    this.spectating = false;
    this.hud.setMatchEnd(false, '', '');
    this.hud.setMenuVisible(true);
    this.hud.setSpectator(false, '', '', false);
    this.chatLines = [];
    this.enteredLive = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.syncPrematchUi();
    this.syncMobileUi();
  }

  private syncPrematchUi(): void {
    const root = document.getElementById('prematch');
    const show = this.inPrematch();
    root?.classList.toggle('hidden', !show);
    if (!show) return;
    const status = document.getElementById('prematch-status');
    const count = document.getElementById('prematch-count');
    const roster = document.getElementById('prematch-roster');
    const phase = this.lastSnap?.phase ?? this.phase;
    const humans = this.lastSnap?.humans ?? 0;
    if (status) {
      status.textContent =
        phase === 'countdown'
          ? 'MATCH STARTING'
          : humans < 2
            ? `WAITING FOR 2+ PLAYERS  ${humans}/6`
            : `LOBBY  ${humans}/6`;
    }
    if (count) {
      const secs = Math.max(0, Math.ceil(this.lastSnap?.phaseTime ?? 0));
      count.textContent = String(secs);
      count.classList.toggle('hidden', phase !== 'countdown');
    }
    if (roster) {
      const players = this.lastSnap?.lobby ?? [];
      roster.innerHTML = Array.from({ length: 6 }, (_, i) => {
        const p = players.find((entry) => entry.slot === i);
        if (!p) return `<div class="slot empty">OPEN SLOT</div>`;
        return `<div class="slot ${p.team}"><b>${p.name}</b><span>${p.team.toUpperCase()}</span></div>`;
      }).join('');
    }
    const log = document.getElementById('chat-log');
    if (log) {
      log.innerHTML = this.chatLines
        .map((line) => `<div class="${line.team}"><b>${line.name}</b> ${escapeHtml(line.text)}</div>`)
        .join('');
      log.scrollTop = log.scrollHeight;
    }
  }

  private onResize = (): void => {
    this.renderer.resize();
    this.view.setAspect(window.innerWidth / window.innerHeight);
    this.lobby.setAspect(window.innerWidth / window.innerHeight);
    this.syncMobileUi();
  };

  private onPointerLock = (): void => {
    if (this.mobile || this.inPrematch()) return;
    const buyOpen = !document.getElementById('buy-menu')?.classList.contains('hidden');
    if (!this.input.pointerLocked && this.started && this.phase !== 'match' && !buyOpen && this.mode === 'play') {
      this.paused = true;
      this.hud.setMenuVisible(true);
    }
    if (this.input.pointerLocked) {
      this.paused = false;
      this.hud.setMenuVisible(false);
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

    this.acc += dt;
    let ticks = 0;
    while (this.acc >= TICK_DT && ticks < MAX_TICKS_PER_FRAME) {
      this.tick(TICK_DT);
      this.acc -= TICK_DT;
      ticks += 1;
      this.tickCount += 1;
    }
    if (ticks === MAX_TICKS_PER_FRAME) this.acc = 0;
    this.flushOnlineInput();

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
    if (this.mode === 'lobby' || this.spectating || this.inPrematch()) return;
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
    if (this.mode === 'lobby' || this.inPrematch()) return;
    if (this.inOnlineSession()) {
      this.tickOnline(dt);
      return;
    }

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
      this.spectating = true;
    } else if (playing && !this.paused && (this.phase === 'live' || this.phase === 'buy') && !this.spectating) {
      const adsTarget = this.input.adsDown && this.player.weapon !== 'knife' && this.player.state.reload <= 0 ? 1 : 0;
      this.player.ads = damp(this.player.ads, adsTarget, 14, dt);
      if (this.input.weaponSlot === 1) {
        const id = this.player.slotWeapon(1);
        if (id) this.switchWeapon(id);
      }
      if (this.input.weaponSlot === 2) this.switchWeapon(this.player.secondary);
      if (this.input.weaponSlot === 3) this.switchWeapon('knife');
      if (this.input.buyPressed) this.openBuy();
      if (this.phase === 'buy') {
        this.player.tickMove(dt, 0, 0, false, false, false, this.brushes, _forward, _right, this.mobile, 1);
        this.player.tickWeapons(dt, this.simTime);
      } else {
      if (this.input.reloadPressed) this.player.reloadQueued = true;
      if (this.player.reloadQueued && this.player.tryReload()) {
        this.audio.reloadClick(0);
        this.reloadStage = 1;
        this.view.setReload(1);
      } else if (
        this.player.reloadQueued &&
        (this.player.weapon === 'knife' ||
          this.player.state.mag >= this.player.def.magSize ||
          this.player.state.reserve <= 0)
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
        const elapsed = 1 - t;
        if (this.reloadStage === 1 && elapsed >= 0.28) {
          this.audio.reloadClick(1);
          this.reloadStage = 2;
        }
        if (this.reloadStage === 2 && elapsed >= 0.58) {
          this.audio.reloadClick(2);
          this.reloadStage = 3;
        }
        if (this.player.state.reload < dt * 2) {
          this.audio.reloadClick(3);
          this.reloadStage = 0;
        }
      } else {
        this.view.setReload(0);
        this.reloadStage = 0;
      }
      }
    } else if (this.mode === 'play') {
      this.player.tickWeapons(dt, this.simTime);
    }

    for (const bot of this.bots) {
      if (!bot.active) continue;
      bot.frozen = this.phase !== 'live' || this.paused || this.clock.wipeBeat > 0;
      if (this.phase === 'buy') bot.autoBuy();
      const enemies = this.enemiesFor(bot.team);
      const shot = bot.tick(dt, this.brushes, this.nav.points, this.nav.edges, enemies, this.bots);
      bot.resolveCrowd(this.bots, enemies, this.brushes);
      if (bot.alive && bot.onGround && bot.stepDistance > 90) {
        bot.stepDistance = 0;
        this.audio.footstep(bot.pos.x, bot.pos.y, bot.pos.z, false, bot.id % 2 === 0);
      }
      if (shot && this.phase === 'live' && this.clock.wipeBeat <= 0) {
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
      this.paused = !this.paused;
      this.hud.setMenuVisible(this.paused);
      this.syncMobileUi();
    });
    this.syncMobileUi();
  }

  private syncMobileUi(): void {
    const portrait = this.mobile && isPortrait();
    document.getElementById('rotate-prompt')?.classList.toggle('hidden', !portrait);
    const showTouch =
      this.mobile && this.started && !this.paused && !portrait && this.phase !== 'match' && this.mode === 'play' && !this.spectating;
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
      this.view.setWeapon(id);
      this.audio.drawClick();
    }
  }

  private handleFire(): void {
    const def = this.player.def;
    const st = this.player.state;
    if (this.player.switchTimer > 0 || st.reload > 0) return;
    const stab = def.id === 'knife' && this.input.adsDown && this.input.firePressed;
    const want = stab || (def.automatic ? this.input.fireDown : this.input.firePressed);
    if (!want) return;
    if (st.cooldown > 0) return;
    if (def.id !== 'knife' && st.mag <= 0) {
      if (this.input.firePressed) this.audio.dryFire();
      this.player.reloadQueued = true;
      if (this.player.tryReload()) {
        this.audio.reloadClick(0);
        this.reloadStage = 1;
        this.view.setReload(1);
      }
      return;
    }

    this.player.spawnProtect = 0;
    if (def.id !== 'knife') st.mag -= 1;
    st.cooldown = def.fireInterval;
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
    if (this.inOnlineSession()) {
      if (def.id !== 'knife') {
        const hit = this.traceVisual(ox, oy, oz, _dir.x, _dir.y, _dir.z, def.range);
        const tx = hit ? _bestHit.px : ox + _dir.x * 900;
        const ty = hit ? _bestHit.py : oy + _dir.y * 900;
        const tz = hit ? _bestHit.pz : oz + _dir.z * 900;
        const sx = tx - _muzzleWorld.x;
        const sy = ty - _muzzleWorld.y;
        const sz = tz - _muzzleWorld.z;
        const slen = Math.hypot(sx, sy, sz) || 1;
        const lead = Math.min(70, Math.max(36, slen * 0.12));
        this.effects.spawnTracer(
          _muzzleWorld.x + (sx / slen) * lead,
          _muzzleWorld.y + (sy / slen) * lead,
          _muzzleWorld.z + (sz / slen) * lead,
          tx,
          ty,
          tz,
        );
      }
      return;
    }

    if (def.id === 'knife') {
      const dmg = stab ? 95 : def.damage;
      st.cooldown = stab ? 0.7 : def.fireInterval;
      this.hitscan(ox, oy, oz, _dir.x, _dir.y, _dir.z, stab ? 78 : def.range, dmg, def.name, true);
      return;
    }

    const hit = this.hitscan(ox, oy, oz, _dir.x, _dir.y, _dir.z, def.range, def.damage, def.name, false);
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

  private traceVisual(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
  ): boolean {
    const world = raycastWorld(ox, oy, oz, dx, dy, dz, range, this.brushes, _worldHit);
    let best = world ? _worldHit.dist : range;
    _bestHit.hit = false;
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive || bot.id === this.localSlot) continue;
      if (bot.team === this.localTeam()) continue;
      if (raycastActor(ox, oy, oz, dx, dy, dz, best, bot.id, bot.pos.x, bot.pos.y, bot.pos.z, bot.height, _actorHit)) {
        best = _actorHit.dist;
        _bestHit.hit = true;
        _bestHit.px = _actorHit.px;
        _bestHit.py = _actorHit.py;
        _bestHit.pz = _actorHit.pz;
      }
    }
    if (_bestHit.hit) return true;
    if (world) {
      _bestHit.px = _worldHit.px;
      _bestHit.py = _worldHit.py;
      _bestHit.pz = _worldHit.pz;
      return true;
    }
    return false;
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
      const dmg = damage * hitMultiplier(_bestHit.group);
      const hx = bot.pos.x - this.player.pos.x;
      const hz = bot.pos.z - this.player.pos.z;
      const hlen = Math.hypot(hx, hz) || 1;
      if (bot.isDead) return true;
      const killed = bot.applyDamage(dmg, hx / hlen, hz / hlen);
      this.renderer.flashBot(bot.id, _bestHit.group === 'head');
      this.player.damageDealt += dmg;
      this.roundDamageEmerald += dmg;
      this.effects.spawnPopup(_bestHit.px, _bestHit.py + 8, _bestHit.pz, dmg, _bestHit.group === 'head');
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
      const dmg = WEAPONS[bot.weapon].damage * hitMultiplier(group);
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

  private pushKill(killer: string, victim: string, weapon: string, headshot: boolean): void {
    this.kills.unshift({ killer, victim, weapon, headshot, ttl: 4 });
    if (this.kills.length > 6) this.kills.pop();
  }

  private render(dt: number, alpha: number): void {
    document.body.classList.toggle('lobby', this.mode === 'lobby' || this.inPrematch());
    document.body.classList.toggle('prematch', this.inPrematch());
    document.body.classList.toggle('spectating', this.spectating);
    this.syncPrematchUi();
    if (this.mode === 'lobby' || (!this.started && this.phase === 'lobby')) {
      this.lobby.setRoster(null);
      this.lobby.setLoadout(this.previewWeapon, this.accent, this.cosmetics);
      this.refreshLobbyMeta();
      this.lobby.update(dt);
      this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
      this.hud.setSpectator(false, '', '', false);
      this.hud.setTelemetry(this.fps, this.net.pingMs, true);
      this.syncPrematchUi();
      this.syncMobileUi();
      return;
    }
    if (this.inPrematch()) {
      this.lobby.setRoster(this.lastSnap?.lobby ?? []);
      this.lobby.update(dt);
      this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
      this.hud.setTelemetry(this.fps, this.net.pingMs, true);
      this.syncPrematchUi();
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
    if (this.inOnlineSession()) this.applyInterpolated();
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
    const banner = this.inOnlineSession() ? (this.lastSnap?.banner ?? '') : this.clock.hudLine();
    this.hud.setRoundHud(this.phaseTime, this.scoreEmerald, this.scoreCrimson, banner, this.player.cash);
    this.hud.setTelemetry(this.fps, this.net.pingMs, this.mode === 'play' || this.mode === 'spectate');
    this.hud.buyButton.classList.toggle('hidden', this.mode !== 'play' || this.phase !== 'buy' || this.spectating || !this.player.alive);
    this.hud.setExtractHint(false);
    this.renderer.setExtractVisible(false);
    if (this.spectating) {
      const target = this.followTarget();
      this.hud.setSpectator(true, target?.name ?? 'SPECTATING', this.specCam === 'pov' ? 'POV' : 'CHASE', this.mode === 'spectate');
    } else {
      this.hud.setSpectator(false, '', '', false);
    }
    this.syncMobileUi();
  }

  private bindMenus(): void {
    this.hud.buyButton.addEventListener('click', () => this.openBuy());
    document.getElementById('shop-close')?.addEventListener('click', () => this.closeBuy());
    document.getElementById('play-tdm')?.addEventListener('click', () => {
      if (this.started && this.phase === 'live' && this.mode === 'play') {
        this.paused = false;
        this.hud.setMenuVisible(false);
        if (!this.mobile) this.input.requestLock();
        this.syncMobileUi();
        return;
      }
      void this.joinFight();
    });
    document.getElementById('demo-tdm')?.addEventListener('click', () => this.startDemo());
    document.getElementById('spectate-match')?.addEventListener('click', () => this.spectateLive());
    document.getElementById('chat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chat-input') as HTMLInputElement | null;
      const text = input?.value.trim() ?? '';
      if (!text || !this.net.connected) return;
      this.net.send({ type: 'chat', text });
      if (input) input.value = '';
    });
    document.getElementById('play-again')?.addEventListener('click', () => {
      if (this.demoMatch) this.startDemo();
      else if (this.inOnlineSession() && this.phase === 'match') this.net.send({ type: 'rematch' });
      else void this.joinFight();
    });
    document.getElementById('return-lobby')?.addEventListener('click', () => this.returnLobby());
    document.getElementById('spec-prev')?.addEventListener('click', () => this.cycleSpec(-1));
    document.getElementById('spec-next')?.addEventListener('click', () => this.cycleSpec(1));
    document.getElementById('spec-cam')?.addEventListener('click', () => {
      this.specCam = this.specCam === 'pov' ? 'chase' : 'pov';
    });
    document.getElementById('spec-join')?.addEventListener('click', () => {
      void this.joinFight();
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
    if (!this.started || this.paused || this.inOnlineSession()) return;
    if (this.phase === 'lobby' || this.phase === 'countdown' || this.phase === 'match') return;
    const event = this.clock.tick(dt, this.localTally());
    this.syncClock();
    if (event === 'round_end') this.awardLocalRound();
    if (event === 'next_buy') this.beginLocalRound();
    if (event === 'match') this.endMatch();
    if (event === 'live') this.closeBuy();
  }

  private localTally(): RoundTally {
    let emeraldAlive = this.mode === 'play' && this.player.alive ? 1 : 0;
    let crimsonAlive = 0;
    for (const bot of this.bots) {
      if (!bot.active || !bot.alive) continue;
      if (bot.team === 'emerald') emeraldAlive += 1;
      else crimsonAlive += 1;
    }
    return {
      emeraldAlive,
      crimsonAlive,
      emeraldDamage: this.roundDamageEmerald,
      crimsonDamage: this.roundDamageCrimson,
    };
  }

  private awardLocalRound(): void {
    const winner = this.clock.roundWinner;
    const pay = (team: 'emerald' | 'crimson', cashOwner: { cash: number }) => {
      const win = winner === team;
      cashOwner.cash += win
        ? this.clock.lastWinBonus
        : team === 'emerald'
          ? this.clock.lastLossBonusEmerald
          : this.clock.lastLossBonusCrimson;
    };
    if (this.mode === 'play') pay('emerald', this.player);
    for (const bot of this.bots) {
      if (!bot.active) continue;
      pay(bot.team, bot);
    }
  }

  private beginLocalRound(): void {
    this.roundDamageEmerald = 0;
    this.roundDamageCrimson = 0;
    this.hud.setBuyVisible(false);
    if (this.mode === 'play') {
      this.player.resetForRound(this.player.diedThisRound || !this.player.alive);
      this.spawnLocal();
      this.view.setWeapon(this.player.weapon);
      this.spectating = false;
    }
    for (const bot of this.bots) {
      if (!bot.active) continue;
      bot.resetForRound(bot.diedThisRound || !bot.alive);
      bot.spawn(this.brushes);
    }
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
    this.pushKill(killerName, victimName, weapon, headshot);
    if (localAttacker) {
      this.hud.showKill(victimName, headshot);
      this.audio.killChime(headshot);
      this.effects.spawnPopup(this.player.pos.x, this.player.pos.y + 80, this.player.pos.z, reward, headshot, `+$${reward}`);
    }
    const tally = this.localTally();
    if (tally.emeraldAlive <= 0 || tally.crimsonAlive <= 0) this.clock.noteWipe();
  }

  private endMatch(): void {
    this.phase = 'match';
    const winner =
      this.scoreEmerald === this.scoreCrimson
        ? 'DRAW'
        : this.scoreEmerald > this.scoreCrimson
          ? 'EMERALD VICTORY'
          : 'CRIMSON VICTORY';
    const rows = this.scoreRows().slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const mvp = rows[0];
    const shots = Math.max(1, this.player.kills);
    const hs = this.mode === 'play' ? Math.round((this.player.headshots / shots) * 100) : 0;
    const kd = this.player.deaths === 0 ? this.player.kills.toFixed(2) : (this.player.kills / this.player.deaths).toFixed(2);
    this.hud.setMatchEnd(
      true,
      `MATCH COMPLETE — ${winner}`,
      `${this.scoreEmerald} — ${this.scoreCrimson}`,
      `<div>TOP LIQUIDATOR  ${mvp ? mvp.name : '—'}</div><div>K/D  ${this.mode === 'play' ? kd : '—'}</div><div>HEADSHOT  ${this.mode === 'play' ? `${hs}%` : '—'}</div>`,
    );
    this.hud.setMenuVisible(false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.syncMobileUi();
  }

  private openBuy(): void {
    if (this.phase !== 'buy' || this.mode !== 'play' || !this.player.alive) return;
    if (!inBuyZone('emerald', this.player.pos.z) && !this.inOnlineSession()) return;
    if (this.inOnlineSession()) {
      const local = this.lastSnap?.fighters.find((f) => f.id === this.localSlot);
      if (!local || !inBuyZone(local.team, local.z)) return;
    }
    this.paused = false;
    this.hud.setMenuVisible(false);
    this.hud.setBuyVisible(true);
    this.refreshShop();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private closeBuy(): void {
    this.hud.setBuyVisible(false);
    if (!this.mobile && this.started && this.phase !== 'match' && this.mode === 'play') this.input.requestLock();
    this.syncMobileUi();
  }

  private refreshShop(): void {
    const items = [
      { id: 'pistol', label: 'P-12 Sidearm', price: WEAPONS.pistol.price, owned: this.player.secondary === 'pistol' && this.player.owned.pistol },
      { id: 'deagle', label: 'D-50 Heavy', price: WEAPONS.deagle.price, owned: this.player.secondary === 'deagle' },
      { id: 'smg', label: 'K-9 SMG', price: WEAPONS.smg.price, owned: this.player.primary === 'smg' },
      { id: 'rifle', label: 'V-47 Rifle', price: WEAPONS.rifle.price, owned: this.player.primary === 'rifle' },
      { id: 'm4', label: 'M4-S Tactical', price: WEAPONS.m4.price, owned: this.player.primary === 'm4' },
    ];
    this.hud.fillShop(`$${this.player.cash}`, items, (id) => this.buyItem(id));
  }

  private buyItem(id: string): void {
    const wid = id as WeaponId;
    if (!WEAPONS[wid] || this.phase !== 'buy') return;
    if (this.inOnlineSession()) {
      this.net.send({ type: 'buy', weapon: wid });
      return;
    }
    if (!this.player.buyWeapon(wid)) return;
    this.view.setWeapon(this.player.weapon);
    this.refreshShop();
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
      this.net.send({ type: 'auth', token: this.token });
      sessionStorage.removeItem('liquidated.guestToken');
      localStorage.setItem('liquidated.token', this.token);
      localStorage.setItem('liquidated.wallet', this.wallet);
      if (auth.profile) {
        this.applyProfile(auth.profile as PlayerProfile);
        this.enterLobbyFromAuth();
      } else {
        document.getElementById('creator')?.classList.remove('hidden');
        this.refreshLoadoutPreview();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      const status = document.getElementById('creator-callsign-status');
      if (status) status.textContent = msg;
      else window.alert(msg);
    }
  }

  private applyProfile(profile: PlayerProfile): void {
    this.profile = profile;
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

  private async joinFight(): Promise<void> {
    const ready = await this.ensureOnlineReady();
    if (!ready) return;
    if (!this.net.connected) {
      window.alert('Arena server is offline. Use DEMO for a 1v1 against a lane bot.');
      return;
    }
    this.demoMatch = false;
    this.net.send({ type: 'auth', token: this.token });
    this.net.send(this.joinPayload());
  }

  private async ensureOnlineReady(): Promise<boolean> {
    if (this.token && this.profile) return true;
    return this.loginGuest();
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
      if (this.net.connected) this.net.send({ type: 'auth', token: this.token });
      return true;
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not start a guest session');
      return false;
    }
  }

  private spectateLive(): void {
    if (!this.net.connected) {
      this.startSpectate();
      return;
    }
    this.net.send({ type: 'spectate' });
    this.beginOnline(true);
  }

  private beginOnline(spectate: boolean): void {
    this.started = true;
    this.paused = false;
    this.mode = spectate ? 'spectate' : 'play';
    this.spectating = spectate;
    this.phase = spectate ? 'live' : 'lobby';
    this.enteredLive = spectate;
    this.needSpawnSync = !spectate;
    this.hud.setMenuVisible(false);
    this.hud.setMatchEnd(false, '', '');
    this.audio.unlock();
    if (!spectate) {
      this.player.pistolStart(this.accent);
      this.view.setWeapon(this.player.weapon);
      this.syncLocalFromSnap();
    }
    this.syncPrematchUi();
    this.syncMobileUi();
  }

  private inPrematch(): boolean {
    if (!this.inOnlineSession() || this.mode !== 'play' || this.queued) return false;
    const phase = this.lastSnap?.phase ?? this.phase;
    return phase === 'lobby' || phase === 'countdown';
  }

  private localTeam(): 'emerald' | 'crimson' {
    const local = this.lastSnap?.fighters.find((f) => f.id === this.localSlot)
      ?? this.lastSnap?.lobby.find((p) => p.slot === this.localSlot);
    if (local) return local.team;
    return this.localSlot >= 3 ? 'crimson' : 'emerald';
  }

  private inOnlineSession(): boolean {
    if (!this.net.connected || !this.started) return false;
    if (this.mode === 'spectate') return true;
    return this.mode === 'play' && (this.localSlot >= 0 || this.queued);
  }

  private currentSlot(): 1 | 2 | 3 {
    if (this.player.weapon === 'knife') return 3;
    if (this.player.weapon === this.player.secondary) return 2;
    return 1;
  }

  private syncLocalFromSnap(): void {
    const local = this.lastSnap?.fighters.find((f) => f.id === this.localSlot);
    if (!local) return;
    this.player.spawn(local.x, local.y, local.z, this.brushes);
    this.player.yaw = local.yaw;
    this.player.pitch = local.pitch;
    this.needSpawnSync = false;
  }

  private tickOnline(dt: number): void {
    this.tickSpectatorInput();
    if (this.input.debugToggle) this.hud.showDebug = !this.hud.showDebug;
    if (this.input.reloadPressed) this.netReload = true;

    if (this.mode === 'play' && !this.player.alive) {
      this.player.deathTime += dt;
      this.player.prevPos.x = this.player.pos.x;
      this.player.prevPos.y = this.player.pos.y;
      this.player.prevPos.z = this.player.pos.z;
      this.player.punchP = 0;
      this.player.punchY = 0;
      this.spectating = true;
      return;
    }

    if (this.mode !== 'play' || this.queued || this.localSlot < 0) return;

    const playing =
      this.started &&
      this.mode === 'play' &&
      (this.input.pointerLocked || this.mobile) &&
      !(this.mobile && isPortrait());

    if (playing && !this.paused && (this.phase === 'live' || this.phase === 'buy') && !this.spectating) {
      const adsTarget = this.input.adsDown && this.player.weapon !== 'knife' && this.player.state.reload <= 0 ? 1 : 0;
      this.player.ads = damp(this.player.ads, adsTarget, 14, dt);
      if (this.input.weaponSlot === 1) {
        const id = this.player.slotWeapon(1);
        if (id) this.switchWeapon(id);
      }
      if (this.input.weaponSlot === 2) this.switchWeapon(this.player.secondary);
      if (this.input.weaponSlot === 3) this.switchWeapon('knife');
      if (this.input.buyPressed) this.openBuy();
      if (this.phase === 'buy') {
        this.player.tickMove(dt, 0, 0, false, false, false, this.brushes, _forward, _right, this.mobile, 1);
        this.player.tickWeapons(dt, this.simTime);
      } else {
      if (this.input.reloadPressed) this.player.reloadQueued = true;
      if (this.player.reloadQueued && this.player.tryReload()) {
        this.audio.reloadClick(0);
        this.reloadStage = 1;
        this.view.setReload(1);
      } else if (
        this.player.reloadQueued &&
        (this.player.weapon === 'knife' ||
          this.player.state.mag >= this.player.def.magSize ||
          this.player.state.reserve <= 0)
      ) {
        this.player.reloadQueued = false;
      }

      if (this.mobile && this.player.onGround && this.input.touchBrake) {
        this.player.vel.x = 0;
        this.player.vel.z = 0;
        this.input.touchBrake = false;
      }
      const axis = this.input.axis();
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
        const elapsed = 1 - t;
        if (this.reloadStage === 1 && elapsed >= 0.28) {
          this.audio.reloadClick(1);
          this.reloadStage = 2;
        }
        if (this.reloadStage === 2 && elapsed >= 0.58) {
          this.audio.reloadClick(2);
          this.reloadStage = 3;
        }
        if (this.player.state.reload < dt * 2) {
          this.audio.reloadClick(3);
          this.reloadStage = 0;
        }
      } else {
        this.view.setReload(0);
        this.reloadStage = 0;
      }
      }
    } else if (this.mode === 'play') {
      this.player.ads = damp(this.player.ads, 0, 14, dt);
      this.player.tickWeapons(dt, this.simTime);
    }
  }

  private flushOnlineInput(): void {
    if (!this.inOnlineSession() || this.mode !== 'play' || this.queued || this.localSlot < 0 || this.inPrematch()) return;
    const playing =
      this.started &&
      (this.input.pointerLocked || this.mobile) &&
      !this.paused &&
      this.player.alive &&
      !this.spectating &&
      (this.phase === 'live' || this.phase === 'buy') &&
      !(this.mobile && isPortrait());
    const axis = playing && this.phase === 'live' ? this.input.axis() : _zeroAxis;
    const moveMag = Math.hypot(axis.x, axis.z);
    const wishX = this.mobile && moveMag > 1e-4 ? axis.x / moveMag : axis.x;
    const wishZ = this.mobile && moveMag > 1e-4 ? axis.z / moveMag : axis.z;
    this.inputSeq += 1;
    this.net.send({
      type: 'input',
      seq: this.inputSeq,
      mx: wishX,
      mz: wishZ,
      yaw: this.player.yaw,
      pitch: this.player.pitch,
      fire: playing && this.phase === 'live' && this.input.fireDown,
      ads: playing && this.phase === 'live' && this.input.adsDown,
      jump: playing && this.phase === 'live' && this.input.jumpHeld,
      crouch: playing && this.phase === 'live' && this.input.crouching,
      reload: playing && this.phase === 'live' && (this.netReload || this.player.reloadQueued || this.input.reloadPressed),
      walk: playing && (this.mobile ? false : this.input.walking),
      slot: this.currentSlot(),
      mobile: this.mobile,
    });
    this.netReload = false;
  }

  private onNet(msg: ServerMsg): void {
    if (msg.type === 'joined') {
      const wasQueued = this.queued;
      const firstJoin = !this.started;
      this.localSlot = msg.slot;
      this.queued = msg.queued;
      document.getElementById('queue-hint')?.classList.toggle('hidden', !msg.queued);
      if (firstJoin || wasQueued !== msg.queued) this.beginOnline(msg.queued);
      return;
    }
    if (msg.type === 'chat') {
      this.chatLines.push(msg);
      if (this.chatLines.length > 40) this.chatLines.shift();
      this.syncPrematchUi();
      return;
    }
    if (msg.type === 'snapshot') {
      this.lastSnap = msg;
      if (this.queued && (msg.phase === 'lobby' || msg.phase === 'countdown') && this.token) {
        const now = performance.now();
        if (now - this.lastQueueJoin > 1000) {
          this.lastQueueJoin = now;
          this.net.send(this.joinPayload());
        }
      }
      if (this.inOnlineSession()) {
        this.snaps.push(msg);
        this.applyAuthoritative(msg);
      }
      if (this.mode === 'lobby') this.refreshLobbyMeta();
    }
  }

  private applyAuthoritative(snap: SnapshotMsg): void {
    this.phaseTime = snap.phaseTime;
    this.scoreEmerald = snap.scoreEmerald;
    this.scoreCrimson = snap.scoreCrimson;
    if (this.started) this.phase = snap.phase;
    this.clock.phase = snap.phase;
    this.clock.phaseTime = snap.phaseTime;
    this.clock.round = snap.round || 1;
    this.clock.scoreEmerald = snap.scoreEmerald;
    this.clock.scoreCrimson = snap.scoreCrimson;
    this.clock.banner = snap.banner;
    const liveNow = snap.phase === 'buy' || snap.phase === 'live' || snap.phase === 'round_end' || snap.phase === 'match';
    if (liveNow && !this.enteredLive && this.mode === 'play' && !this.queued) {
      this.enteredLive = true;
      this.needSpawnSync = true;
      this.player.pistolStart(this.accent);
      this.view.setWeapon(this.player.weapon);
      this.syncLocalFromSnap();
      this.hud.setMatchEnd(false, '', '');
      if (!this.mobile) this.input.requestLock();
    }
    if (!liveNow) this.enteredLive = false;
    if (snap.phase !== 'match') this.hud.setMatchEnd(false, '', '');
    for (const bot of this.bots) bot.active = false;
    for (const fighter of snap.fighters) {
      const bot = this.bots[fighter.id];
      if (!bot) continue;
      bot.active = true;
      bot.name = fighter.name;
      bot.team = fighter.team;
      bot.health = fighter.health;
      bot.armor = fighter.armor;
      bot.alive = fighter.alive;
      bot.weapon = fighter.weapon;
      bot.kills = fighter.kills;
      bot.deaths = fighter.deaths;
      bot.headshots = fighter.headshots;
      bot.cash = fighter.cash;
      bot.primary = fighter.primary;
      bot.secondary = fighter.secondary;
      this.renderer.setFighterLook(fighter.id, fighter.team === 'emerald', fighter.cosmetics, fighter.weapon);
    }
    const local = snap.fighters.find((f) => f.id === this.localSlot);
    if (local && this.mode === 'play' && !this.queued) {
      const wasAlive = this.player.alive;
      this.player.health = local.health;
      this.player.armor = local.armor;
      this.player.alive = local.alive;
      this.player.kills = local.kills;
      this.player.deaths = local.deaths;
      this.player.headshots = local.headshots;
      this.player.cash = local.cash;
      this.player.isDead = !local.alive;
      if (local.primary) this.player.primary = local.primary;
      this.player.secondary = local.secondary;
      this.player.owned.pistol = local.secondary === 'pistol' || local.weapon === 'pistol' || !local.primary;
      this.player.owned.deagle = local.secondary === 'deagle';
      this.player.owned.smg = local.primary === 'smg';
      this.player.owned.rifle = local.primary === 'rifle';
      this.player.owned.m4 = local.primary === 'm4';
      if (this.player.weapon !== local.weapon && this.player.owned[local.weapon]) {
        this.player.weapon = local.weapon;
        this.view.setWeapon(local.weapon);
      }
      const held = this.player.weapons[local.weapon];
      if (held) {
        const predicting = held.reload > 0 || held.cooldown > 0.02;
        if (!predicting) {
          held.mag = local.mag;
          held.reserve = local.reserve;
          held.reload = local.reload;
        } else if (local.reload > 0 && held.reload <= 0) {
          held.reload = local.reload;
        }
      }
      const dx = local.x - this.player.pos.x;
      const dz = local.z - this.player.pos.z;
      const err = Math.hypot(dx, dz);
      if (this.needSpawnSync || !local.alive || (!wasAlive && local.alive) || err > 96) {
        this.player.pos.x = local.x;
        this.player.pos.y = local.y;
        this.player.pos.z = local.z;
        this.player.prevPos.x = local.x;
        this.player.prevPos.y = local.y;
        this.player.prevPos.z = local.z;
        this.player.vel.x = local.vx;
        this.player.vel.y = local.vy;
        this.player.vel.z = local.vz;
        this.needSpawnSync = false;
      }
      if (!local.alive) this.spectating = true;
      else if (this.mode === 'play') this.spectating = false;
    }
    for (const ev of snap.events) {
      if (ev.kind === 'shot') {
        const localShot = ev.id === this.localSlot && this.mode === 'play' && !this.spectating;
        if (!localShot) {
          const fighter = this.lastSnap?.fighters.find((f) => f.id === ev.id);
          const yaw = fighter?.yaw ?? 0;
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          const fx = -Math.sin(yaw);
          const fz = -Math.cos(yaw);
          const sx = ev.ox + rx * 10 + fx * 28;
          const sy = ev.oy - 6;
          const sz = ev.oz + rz * 10 + fz * 28;
          this.effects.spawnTracer(sx, sy, sz, ev.tx, ev.ty, ev.tz);
          this.audio.gunshot(ev.ox, ev.oy, ev.oz, ev.weapon, false);
        }
      } else if (ev.kind === 'kill') {
        this.pushKill(ev.killer, ev.victim, ev.weapon, ev.headshot);
        const local = snap.fighters.find((f) => f.id === this.localSlot);
        if (local && ev.killer === local.name) {
          const reward = killReward(ev.headshot);
          this.hud.showKill(ev.victim, ev.headshot);
          this.audio.killChime(ev.headshot);
          this.effects.spawnPopup(this.player.pos.x, this.player.pos.y + 80, this.player.pos.z, reward, ev.headshot, `+$${reward}`);
        }
      } else if (ev.kind === 'hit' && ev.attacker === this.localSlot) {
        this.hud.flashHit(ev.killed, ev.headshot);
      }
    }
    if (snap.phase === 'match' && this.started && !this.matchBanner) {
      this.matchBanner = true;
      this.endMatch();
    }
    if (snap.phase === 'buy' || snap.phase === 'live') this.matchBanner = false;
  }

  private applyInterpolated(): void {
    const snap = this.snaps.sample();
    if (!snap) return;
    for (const fighter of snap.fighters) {
      const bot = this.bots[fighter.id];
      if (!bot) continue;
      bot.prevPos.x = bot.pos.x;
      bot.prevPos.y = bot.pos.y;
      bot.prevPos.z = bot.pos.z;
      bot.pos.x = fighter.x;
      bot.pos.y = fighter.y;
      bot.pos.z = fighter.z;
      bot.yaw = fighter.yaw;
      bot.pitch = fighter.pitch;
      bot.vel.x = fighter.vx;
      bot.vel.y = fighter.vy;
      bot.vel.z = fighter.vz;
      bot.onGround = fighter.onGround;
      bot.height = fighter.height;
      bot.alive = fighter.alive;
    }
  }

  private onNetStatus(connected: boolean): void {
    this.refreshLobbyMeta();
    if (!connected) return;
    if (this.token) this.net.send({ type: 'auth', token: this.token });
    if (this.started && this.profile && (this.mode === 'play' || this.queued)) {
      this.net.send(this.joinPayload());
      return;
    }
    if (this.started && this.mode === 'spectate') {
      this.net.send({ type: 'spectate' });
      return;
    }
    this.net.send({ type: 'spectate' });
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
      if (this.net.connected) this.net.send({ type: 'auth', token });
      if (data.profile) {
        this.applyProfile(data.profile);
        if (!this.started) this.enterLobbyFromAuth();
      }
    } catch {
      /* offline fallback keeps the local menu playable */
    }
  }

  private joinPayload(): Record<string, string> {
    return {
      type: 'join',
      primary: this.primary,
      secondary: this.secondary,
      visor: this.cosmetics.visor,
      armor: this.cosmetics.armor,
      headgear: this.cosmetics.headgear,
    };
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
    const snap = this.lastSnap;
    const online = snap?.online ?? 0;
    const humans = snap?.humans ?? 0;
    const scoreE = snap?.scoreEmerald ?? 0;
    const scoreC = snap?.scoreCrimson ?? 0;
    const onlineEl = document.getElementById('status-online');
    const scoreEl = document.getElementById('status-score');
    const slotsEl = document.getElementById('status-slots');
    const liveEl = document.getElementById('status-live-text');
    if (onlineEl) onlineEl.textContent = `PLAYERS ONLINE ${online}`;
    if (scoreEl) scoreEl.textContent = `EMERALD ${scoreE} — ${scoreC} CRIMSON`;
    if (slotsEl) slotsEl.textContent = `${humans} / 6 FIGHTERS IN ARENA`;
    if (liveEl) liveEl.textContent = `${online} ONLINE · ${humans}/6 IN ARENA · ${scoreE} - ${scoreC}`;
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
    } else {
      if (callsign) callsign.textContent = 'GUEST';
      if (liq) liq.textContent = '0';
      if (kdEl) kdEl.textContent = '0.00';
      if (wins) wins.textContent = '0';
      pill?.classList.add('hidden');
      connect?.classList.remove('hidden');
      guestBtn?.classList.remove('hidden');
    }
    const join = document.getElementById('play-tdm') as HTMLButtonElement | null;
    if (join) join.disabled = false;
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
        cash: game.player.cash,
        ping: game.net.pingMs,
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
          z: b.pos.z,
          alive: b.alive,
          active: b.active,
          team: b.team,
          state: b.state,
          lane: b.lane,
          speed: Math.hypot(b.vel.x, b.vel.z),
        })),
      }),
    };
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
}
