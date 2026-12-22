import type { GameAudio } from './audio/audio.ts';
import type { Preview } from './preview.ts';
import { DEG2RAD, KILL_HEAL, START_HEALTH, START_MULT } from './constants.ts';
import { losClear } from './engine/collision.ts';
import { Effects } from './engine/effects.ts';
import { Gauntlet, killScore, waveClearBonus, weaponUnlockAfter } from './engine/gauntlet.ts';
import type { Input } from './engine/input.ts';
import { FrameLoop, type Simulation } from './engine/loop.ts';
import { MatchClock } from './engine/match.ts';
import { clamp, damp } from './engine/math.ts';
import { isPortrait, viewportSize } from './engine/mobile.ts';
import type { Renderer } from './engine/renderer.ts';
import { TouchControls } from './engine/touch.ts';
import type { Bot } from './entities/bots.ts';
import { Player } from './entities/player.ts';
import { SHOCK_RADIUS } from './entities/telegraphs.ts';
import { createArena, PLAYER_SPAWN, type Arena, type ArenaId } from './maps/map.ts';
import { buildScenery } from './maps/scenery.ts';
import { OnlineGame } from './online.ts';
import { wsUrl } from '../net/wallet.ts';
import type { Account } from './persistence/account.ts';
import { applyXp, rankForLevel } from './persistence/progression.ts';
import { credits, points } from './ui/format.ts';
import { Hud } from './ui/hud.ts';
import type { LobbyScene } from './ui/lobby.ts';
import { Menus } from './ui/menus.ts';
import { Shop } from './ui/shop.ts';
import { BOSS_SHOCKWAVE } from './weapons/ballistics.ts';
import { killReward } from './weapons/economy.ts';
import { FireControl } from './weapons/fireControl.ts';
import { Viewmodel } from './weapons/viewmodel.ts';
import { WEAPONS } from './weapons/weapons.ts';

const NO_BOTS: readonly Bot[] = [];

export class Game implements Simulation {
  private readonly lifetime: AbortController;
  private readonly loop = new FrameLoop(this);
  private readonly clock = new MatchClock();
  private readonly waves = new Gauntlet();
  private readonly player = new Player();
  private soloId: ArenaId = localStorage.getItem('liquidated.arena') === 'apex' ? 'apex' : 'mirage';
  private arena?: Arena;
  private get brushes() { return this.arena!.brushes; }
  private readonly audio: GameAudio;
  private readonly effects = new Effects();
  private readonly mobile: boolean;
  private readonly input: Input;
  private readonly touch?: TouchControls;
  private readonly renderer: Renderer;
  private readonly view: Viewmodel;
  private readonly lobby: LobbyScene;
  private readonly account: Account;
  private readonly menus: Menus;
  private readonly online: OnlineGame;
  private arming = false;
  private practice = false;
  private get playing() { return this.online.active || this.clock.playing; }
  private readonly shop: Shop;
  private readonly hud = new Hud(this.waves.bots.length);
  private readonly fire: FireControl;
  private readonly forward = { x: 0, y: 0, z: 0 };
  private readonly right = { x: 0, y: 0, z: 0 };
  private time = 0;
  private combo = 0;
  private comboT = 0;
  private bossTime = 0;
  private cue = '';
  private dragId = -1;
  private lastX = 0;
  private lastY = 0;
  private waitingForLandscape = false;
  private backgrounded = false;
  private hardcore = false;

  constructor(shared: { preview: Preview; lifetime: AbortController; account: Account; input: Input; audio: GameAudio }) {
    this.lifetime = shared.lifetime;
    this.account = shared.account;
    this.audio = shared.audio;
    this.renderer = shared.preview.renderer;
    this.lobby = shared.preview.lobby;
    this.renderer.camera.rotation.order = 'YXZ';
    this.input = shared.input;
    this.mobile = this.input.mobile;
    const { signal } = this.lifetime;
    if (this.mobile) this.touch = new TouchControls(this.input, signal);
    const { w, h } = viewportSize();
    this.view = new Viewmodel(w / h);
    this.renderer.scene.add(this.effects.group);
    this.fire = new FireControl({
      player: this.player, bots: this.waves.bots, brushes: [], input: this.input,
      renderer: this.renderer, view: this.view, effects: this.effects, audio: this.audio,
      hud: this.hud, kill: this.kill,
    });
    this.menus = new Menus(this.account, this.lobby, this.input, this.audio, signal, {
      arm: this.arm, join: this.join, practice: () => this.deploy(true), quality: value => this.renderer.configure(value),
    });
    this.online = new OnlineGame({
      player: this.player, input: this.input, view: this.view, renderer: this.renderer,
      audio: this.audio, effects: this.effects, fire: this.fire, hud: this.hud,
      select: id => this.selectArena(id), changed: this.roomChanged,
      failed: message => { this.leave(); this.menus.notice(message); },
    });
    for (const id of ['land-region', 'play-region']) document.getElementById(id)!.textContent = 'Public room · Up to 8 players';
    this.shop = new Shop(this.player, () => {
      this.fire.equip();
      this.resume();
      this.audio.drawClick();
    }, signal);
    this.bind(this.renderer.canvas, signal);
    this.syncUI();
    this.diagnostics();
  }

  start(): void {
    this.loop.start();
    Object.assign(window, { __VECTOR_READY__: true });
  }

  dispose(): void {
    if (this.lifetime.signal.aborted) return;
    this.loop.stop();
    this.lifetime.abort();
    this.online.leave();
    this.release();
    this.input.dispose();
    this.audio.dispose();
    this.hud.dispose();
    this.renderer.dispose(this.lobby.scene, this.view.scene);
    Reflect.deleteProperty(window, '__VECTOR__');
    Reflect.deleteProperty(window, '__VECTOR_READY__');
  }

  private bind(canvas: HTMLCanvasElement, signal: AbortSignal): void {
    const click = (id: string, fn: () => void) => document.getElementById(id)?.addEventListener('click', fn, { signal });
    click('deploy', () => this.deploy());
    click('play-again', () => this.deploy(this.practice));
    click('room-cancel', this.leave);
    click('pause-btn', this.pause);
    click('pause-resume', this.resume);
    click('pause-exit', this.leave);
    click('return-lobby', this.leave);
    click('buy-btn', this.openShop);
    click('shop-close', this.resume);
    click('rotate-cancel', this.leave);
    window.addEventListener('keydown', this.armoryKey, { capture: true, signal });
    const selector = document.querySelector<HTMLSelectElement>('#map-select')!;
    selector.value = this.soloId;
    this.menus.setArena(this.soloId);
    selector.addEventListener('change', () => {
      if (this.clock.phase !== 'lobby' || this.online.active) return;
      const id = selector.value === 'apex' ? 'apex' : 'mirage';
      this.soloId = id;
      this.menus.setArena(id);
      localStorage.setItem('liquidated.arena', id);
    }, { signal });
    canvas.addEventListener('pointerdown', e => {
      if (this.clock.phase !== 'lobby' || this.online.active || this.dragId !== -1) return;
      this.dragId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      canvas.setPointerCapture(this.dragId);
    }, { signal });
    canvas.addEventListener('pointermove', e => {
      if (this.dragId !== e.pointerId || this.clock.phase !== 'lobby' || this.online.active) return;
      this.lobby.addYaw((e.clientX - this.lastX) * 0.01, (e.clientY - this.lastY) * 0.01);
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }, { signal });
    canvas.addEventListener('lostpointercapture', () => {
      this.dragId = -1;
      this.lobby.releaseDrag();
    }, { signal });
    window.addEventListener('resize', this.resize, { signal });
    window.visualViewport?.addEventListener('resize', this.resize, { signal });
    window.visualViewport?.addEventListener('scroll', this.resize, { signal });
    window.addEventListener('blur', () => {
      if (this.mobile && this.playing && !this.clock.paused) this.backgrounded = true;
      this.pause();
    }, { signal });
    window.addEventListener('pagehide', e => {
      if (!e.persisted) this.dispose();
      else this.pause();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.mobile && this.playing && !this.clock.paused) this.backgrounded = true;
        this.pause();
      } else if (this.backgrounded && this.playing && !this.shop.open) {
        if (isPortrait()) this.waitingForLandscape = true;
        else this.resume();
      }
    }, { signal });
    window.addEventListener('pointerdown', () => {
      if (this.playing && !this.clock.paused) this.audio.resumeIfInterrupted();
    }, { signal, passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (this.mobile || this.arming) return;
      if (!this.input.pointerLocked) this.pause();
      else if (!this.playing || this.clock.paused) this.release();
    }, { signal });
    document.addEventListener('pointerlockerror', this.pause, { signal });
  }

  private selectArena(id: ArenaId) {
    const newBots = !this.online.active && !this.renderer.botRigs.length;
    if (newBots) this.renderer.spawnBots(this.waves.bots);
    const switched = this.arena?.id !== id;
    if (switched) {
      this.arena = createArena(id);
      this.waves.spawns = this.arena.spawns;
      this.fire.setBrushes(this.brushes);
      this.renderer.selectMap(id, buildScenery(this.arena, this.renderer.renderer.capabilities.getMaxAnisotropy()));
    }
    if (switched || newBots) this.renderer.prepare(this.lobby.scene, this.lobby.camera, this.view.scene, this.view.camera);
    if (!this.online.active) void this.arena!.nav;
    return this.brushes;
  }

  // Pointer lock and Web Audio need the original click, before guest sign-in.
  private arm = (): void => {
    this.arming = true;
    this.audio.startMusic('combat');
    if (!this.mobile) void this.input.requestLock();
  };

  private cancelArm = (): void => {
    this.arming = false;
    this.release();
    this.audio.stopMusic();
  };

  join = (): void => {
    if (!this.account.profile || this.playing) { this.cancelArm(); return; }
    this.arming = this.practice = this.clock.paused = false;
    this.input.reset();
    this.effects.reset();
    this.hud.reset();
    this.hud.setMatchEnd(false, '', '');
    for (const bot of this.waves.bots) bot.active = bot.alive = false;
    this.renderer.syncBots(this.waves.bots, 0, 0);
    this.online.start({
      url: wsUrl(), region: '', token: this.account.sessionToken,
      primary: this.account.primary, secondary: this.account.secondary,
    });
  };

  private roomChanged = (): void => {
    if (this.online.waiting) this.release();
    if (this.online.ready) {
      if (this.mobile && isPortrait()) {
        this.waitingForLandscape = true;
        this.pause();
      } else if (!this.input.lookActive || document.hidden) this.pause();
    }
    this.syncUI();
  };

  private resize = (): void => {
    this.renderer.resize();
    const { w, h } = viewportSize();
    this.view.setAspect(w / h);
    this.lobby.setAspect(w / h);
    if (this.mobile && isPortrait()) this.pause();
    else if (this.waitingForLandscape) this.resume();
    this.syncUI();
  };

  private syncUI(): void {
    const { paused, phase } = this.clock;
    const lobby = phase === 'lobby' && !this.online.active;
    const playing = this.online.active ? this.online.ready : this.clock.playing;
    const portrait = this.mobile && isPortrait();
    this.input.enabled = playing && !paused && !portrait;
    this.loop.setInteractive(this.input.enabled);
    document.body.classList.toggle('lobby', lobby);
    document.body.classList.toggle('cursor-free', !playing || paused);
    this.hud.setMenuVisible(lobby);
    document.getElementById('pause-menu')!.classList.toggle('hidden', !playing || !paused || this.shop.open || portrait);
    document.getElementById('pause-btn')!.classList.toggle('hidden', !this.mobile || !playing || paused || portrait);
    document.getElementById('rotate-prompt')!.classList.toggle('hidden', !playing || !portrait);
    this.touch?.setVisible(playing && !paused && !portrait);
  }

  private deploy = (practice = false): void => {
    if (!this.account.profile || this.playing) return;
    this.practice = practice;
    this.selectArena(this.soloId);
    this.hud.setOnline(false, this.mobile);
    this.hud.setPractice(practice);
    this.input.reset();
    this.effects.reset();
    this.hud.reset();
    this.hud.setMatchEnd(false, '', '');
    this.time = this.combo = this.comboT = this.bossTime = 0;
    this.cue = '';
    this.hardcore = !practice && this.menus.hardcore.checked;
    this.clock.start(this.hardcore ? 10 : START_MULT);
    const p = this.player;
    p.gauntletStart(this.account.accent, this.hardcore ? 50 : START_HEALTH);
    p.kills = p.headshots = p.deaths = p.damageDealt = 0;
    p.spawn(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z, this.brushes);
    p.yaw = Math.PI;
    this.waves.start(1, p, this.brushes);
    this.fire.equip();
    this.audio.startMusic('combat');
    this.objective();
    if (this.mobile && isPortrait()) {
      this.waitingForLandscape = true;
      this.pause();
      return;
    }
    this.syncUI();
    this.capture();
  };

  private capture(): void {
    if (!this.mobile) void this.input.requestLock().then(ok => { if (!ok) this.pause(); });
  }

  private release(): void {
    this.input.reset();
    if (this.input.pointerLocked) document.exitPointerLock();
  }

  private openShop = (): void => {
    if (!this.clock.playing || this.clock.paused || !this.player.alive) return;
    this.shop.show();
    this.pause();
  };

  // Consume shop numbers before the gameplay listener can also switch a slot.
  private armoryKey = (event: KeyboardEvent): void => {
    if (!this.clock.playing || event.metaKey || event.altKey || event.ctrlKey) return;
    const code = event.code;
    const close = code === 'Escape' && this.clock.paused;
    const index = this.shop.open && code.startsWith('Digit') ? Number(code[5]) - 1 : -1;
    if (code !== 'KeyB' && !close && index < 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || this.mobile && isPortrait()) return;
    if (index >= 0) this.shop.select(index);
    else if (this.shop.open || close) this.resume();
    else this.openShop();
  };

  private pause = (): void => {
    if (!this.playing || this.clock.paused) return;
    this.clock.paused = true;
    this.audio.setMusicPaused(true);
    this.release();
    this.syncUI();
  };

  private resume = (): void => {
    if (!this.clock.paused || document.hidden || (this.mobile && isPortrait())) return;
    this.backgrounded = this.waitingForLandscape = false;
    this.shop.hide();
    this.input.reset();
    this.clock.paused = false;
    this.audio.setMusicPaused(false);
    this.syncUI();
    this.capture();
  };

  private leave = (): void => {
    if (this.online.active) {
      this.online.leave();
      void this.account.reloadProfile().then(() => {
        if (!this.lifetime.signal.aborted) this.menus.refreshProfile();
      });
    } else if (this.clock.playing && this.clock.score) this.bank(false);
    this.practice = false;
    this.hud.setPractice(false);
    this.backgrounded = this.waitingForLandscape = false;
    this.shop.hide();
    this.clock.leave();
    this.hud.setMatchEnd(false, '', '');
    this.audio.stopMusic();
    this.release();
    this.menus.refreshProfile();
    this.syncUI();
  };

  private finish(): void {
    this.shop.hide();
    this.bank(true);
    this.audio.stopMusic();
    this.release();
    this.syncUI();
    const level = this.account.profile!.stats.level;
    this.hud.setCountdown('');
    this.hud.setMatchEnd(true, 'LIQUIDATED', points(this.clock.score),
      `WAVE ${this.clock.round} · ${this.player.kills} KILLS\nLV ${level} · ${rankForLevel(level)}`);
  }

  private bank(final: boolean): void {
    if (this.practice || this.online.active) return;
    void this.account.bank(this.clock.score, final, this.player.kills, this.player.headshots).then(() => {
      if (!this.lifetime.signal.aborted) this.menus.refreshBoard();
    });
  }

  sampleInput(dt: number): void {
    if (this.input.pausePressed) {
      this.input.pausePressed = false;
      if (this.clock.paused) this.resume();
      else this.pause();
    }
    if (this.input.enabled && this.input.lookActive && this.player.alive) this.fire.look(dt, !this.online.active);
    else this.input.consumeMouse();
  }

  simulate(dt: number): void {
    if (this.online.active) {
      this.online.tick(this.input.enabled && this.input.lookActive, this.menus.autoFire);
      return;
    }
    if (!this.clock.playing || this.clock.paused || !this.input.lookActive) return;
    const p = this.player, input = this.input;
    this.time += dt;
    const event = this.clock.tick(dt, this.waves.killed === this.waves.quota, p.alive);
    if (event === 'death') { this.finish(); return; }
    if (event === 'wave_clear') this.advanceWave();
    const cue = this.clock.countdownLabel();
    if (cue !== this.cue) {
      this.cue = cue;
      this.hud.setCountdown(cue);
      if (cue) this.audio.countdown(this.clock.phase === 'live');
    }
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    if (input.debugToggle) this.hud.showDebug = !this.hud.showDebug;
    const live = this.clock.phase === 'live';
    const axis = input.axis();
    p.tickMove(dt, axis.x, axis.z, !this.mobile && input.walking, input.crouching, input.jumpHeld || input.jumpPressed,
      this.brushes, this.forward, this.right, this.mobile, this.mobile ? Math.hypot(axis.x, axis.z) : 1);
    this.audio.setListener(p.pos.x, p.pos.y + p.eye, p.pos.z, p.yaw);
    if (!input.walking && p.onGround && p.stepDistance > 78 && p.speed > 40) {
      p.stepDistance = 0;
      this.audio.footstep(p.pos.x, p.pos.y, p.pos.z, true, p.footLeft, this.brushes);
      p.footLeft = !p.footLeft;
    }
    this.fire.tick(dt, this.time, live, this.mobile && this.menus.autoFire);
    input.endFrame();
    if (!live) return;
    this.waves.reinforce(p, this.brushes);
    this.waves.track(p);
    const bots = this.waves.bots;
    for (const bot of bots) {
      if (!bot.active) continue;
      const shot = bot.tick(dt, this.brushes, this.arena!.nav.points, this.arena!.nav.edges, this.waves.targets, bots);
      if (!bot.alive) {
        if (bot.deathTime > 1.4) bot.active = false;
        continue;
      }
      bot.resolveCrowd(bots, this.waves.targets, this.brushes);
      if (bot.onGround && bot.stepDistance > 90) {
        bot.stepDistance = 0;
        this.audio.footstep(bot.pos.x, bot.pos.y, bot.pos.z, false, bot.id % 2 === 0, this.brushes);
      }
      if (shot) this.fire.enemyFire(bot, this.clock.round, shot);
      if (bot.kind === 'warden') this.bossPulse(bot, dt);
      if (!p.alive) break;
    }
  }

  private bossPulse(bot: Bot, dt: number): void {
    const s = bot.shock;
    if (s.radius > 0) {
      s.radius += dt * 408;
      const p = this.player;
      if (!s.tested && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) <= s.radius) {
        s.tested = true;
        if (Math.abs(p.pos.y - s.y) < 11 &&
          losClear(s.x, s.y + 12, s.z, p.pos.x, p.pos.y + 12, p.pos.z, this.brushes)) {
          p.applyDamage(BOSS_SHOCKWAVE, s.x, s.z);
          this.audio.hurt(false);
          this.view.flinchHit();
        }
      }
      if (s.radius >= SHOCK_RADIUS) s.radius = 0;
      return;
    }
    this.bossTime += dt;
    if (this.bossTime < 4.2) return;
    if (!bot.aoe) {
      s.x = bot.pos.x; s.y = bot.pos.y; s.z = bot.pos.z;
      this.audio.countdown(false);
    }
    bot.aoe = 5 - this.bossTime;
    if (bot.aoe > 0) return;
    this.bossTime = bot.aoe = 0;
    s.tested = false;
    s.radius = 1;
    this.audio.gunshot(s.x, s.y, s.z, 'rail', false);
  }

  private kill = (bot: Bot, head: boolean): void => {
    const p = this.player;
    p.kills++;
    if (head) p.headshots++;
    p.cash += killReward(head);
    const health = p.health;
    p.heal(KILL_HEAL);
    const earned = killScore(head, this.clock.multiplier, bot.kind === 'warden');
    this.clock.score += earned;
    this.waves.killed++;
    this.combo++;
    this.comboT = 3.2;
    this.gainXP(100 + (head ? 50 : 0) + this.combo * 10);
    this.hud.showKill(bot, head, p.def.name, earned, this.combo, p.health - health);
    this.audio.killConfirm(bot.kind, head);
    this.objective();
  };

  private gainXP(amount: number): void {
    if (!this.practice && applyXp(this.account.profile!.stats, amount)) this.audio.levelUp();
  }

  private advanceWave(): void {
    const bonus = waveClearBonus(this.clock.round);
    const unlock = weaponUnlockAfter(this.clock.round);
    this.player.cash += bonus;
    this.player.armor = Math.min(100, this.player.armor + 15);
    this.player.refillOwned();
    this.clock.score += bonus;
    this.gainXP(250 + this.combo * 15);
    this.audio.waveClear();
    let reward = '';
    if (unlock && !this.player.owned[unlock]) {
      this.player.rewardWeapon(unlock);
      if (this.player.weapon === unlock) this.fire.equip();
      reward = `${WEAPONS[unlock].name} unlocked`;
      this.audio.weaponUnlock();
    }
    this.clock.advance();
    this.bossTime = 0;
    this.waves.start(this.clock.round, this.player, this.brushes);
    this.audio.setMusicMood(this.clock.round % 5 === 0 ? 'boss' : 'combat');
    this.hud.showRoundCallout(`WAVE ${this.clock.round}`, `+${credits(bonus)}${reward ? ` · ${reward}` : ''}`, 1.4);
    this.objective();
  }

  private objective(): void {
    const remaining = this.waves.quota - this.waves.killed;
    this.hud.setWave(this.mobile, this.clock.round, remaining, this.waves.quota, this.account.profile!.stats.level, this.hardcore);
  }

  draw(dt: number, alpha: number): void {
    const online = this.online.active;
    if (this.clock.phase === 'lobby' && !online) {
      if (document.hidden) return;
      this.lobby.update(dt);
      this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
      return;
    }
    if (!this.input.enabled) return;
    const p = this.player, cam = this.renderer.camera;
    cam.position.set(
      p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha,
      p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha + p.eye + p.stepOffset,
      p.prevPos.z + (p.pos.z - p.prevPos.z) * alpha,
    );
    const lateral = p.vel.x * Math.cos(p.yaw) - p.vel.z * Math.sin(p.yaw);
    cam.rotation.set(p.pitch + p.punchP, p.yaw + p.punchY, clamp(-lateral / 215, -1, 1) * DEG2RAD, 'YXZ');
    const scoped = p.def.scoped && p.ads > 0.55;
    this.view.hideForScope = scoped;
    this.hud.setScope(scoped);
    const target = scoped ? this.menus.fov / 2.5 : this.menus.fov - p.ads * 18;
    if (Math.abs(cam.fov - target) > 0.02) {
      cam.fov = damp(cam.fov, target, 20, dt);
      cam.updateProjectionMatrix();
    }
    if (online) {
      this.online.draw(dt);
      const offset = this.online.offset;
      cam.position.x += offset.x;
      cam.position.y += offset.y;
      cam.position.z += offset.z;
    } else this.renderer.syncBots(this.waves.bots, alpha, dt);
    this.renderer.syncPlayerShadow(p.pos.x, p.pos.y, p.pos.z, p.alive && p.onGround);
    this.effects.update(dt);
    this.view.update(dt, this.fire.lookX, this.fire.lookY, p.speed, p.onGround, p.alive, p.ads);
    this.renderer.render(this.view.scene, this.view.camera, p.alive);
    this.renderer.measure(this.loop.frameMs);
    const gap = (4 + Math.min(18, p.speed * 0.045) + Math.abs(p.punchP) * 180 + Math.abs(p.punchY) * 180
      + (p.onGround ? 0 : 8) + (p.state.sprayIndex ? 2 : 0)) * (1 - p.ads * 0.45);
    this.hud.update(dt, p, online ? NO_BOTS : this.waves.bots, this.effects.popups, cam, this.input.scoreboard,
      this.loop.fps, this.loop.frameMs, this.loop.tickRate, gap);
    if (!online) this.hud.setRoundHud(this.clock.phaseTime, this.clock.score, this.waves.quota - this.waves.killed, p.cash);
  }

  private diagnostics(): void {
    const p = this.player, clock = this.clock, gl = this.renderer.renderer;
    const killOne = () => {
      const bot = this.waves.bots.find(b => b.active && b.alive);
      if (!bot || !bot.applyDamage(9999, 0, 1)) return;
      this.kill(bot, false);
      this.waves.reinforce(p, this.brushes);
    };
    const debug = {
      metrics: () => this.loop.metrics(),
      sampleCount: () => this.loop.sampleCount,
      resetSamples: () => this.loop.resetSamples(),
      state: () => ({
        ...p.pos, speed: p.speed, health: p.health, armor: p.armor, alive: p.alive, ads: p.ads,
        yaw: p.yaw, pitch: p.pitch, eye: p.eye, onGround: p.onGround, weapon: p.weapon,
        mag: p.state.mag, reserve: p.state.reserve, reloading: p.state.reload > 0, cash: p.cash, kills: p.kills,
        maxHealth: p.maxHealth, shop: this.shop.open,
        owned: Object.keys(p.owned).filter(id => p.owned[id as keyof typeof p.owned]),
        fps: this.loop.fps, frameMs: this.loop.frameMs, tickRate: this.loop.tickRate,
        pixelRatio: gl.getPixelRatio(), draws: gl.info.render.calls, triangles: gl.info.render.triangles, ...gl.info.memory,
        mode: this.online.active ? 'tdm' : clock.phase === 'lobby' ? 'lobby' : this.practice ? 'practice' : 'play',
        quality: this.renderer.quality, arena: this.playing ? this.arena?.id : this.soloId,
        phase: this.online.frame?.phase ?? clock.phase, phaseTime: this.online.frame?.phaseTime ?? clock.phaseTime,
        online: this.online.active ? this.online.diagnostics() : null,
        paused: clock.paused, round: clock.round, quota: this.waves.quota, remaining: this.waves.quota - this.waves.killed,
        multiplier: clock.multiplier, unbanked: clock.score, aimAssist: this.input.aimAssist,
        bots: this.waves.bots.map(b => ({ id: b.id, ...b.pos, active: b.active, alive: b.alive, kind: b.kind,
          state: b.state, health: b.health, onGround: b.onGround, telegraph: b.telegraph, aoe: b.aoe })),
      }),
      ...import.meta.env.DEV && {
        start: this.deploy, killOne, hurt: (n = 12) => p.applyDamage(n),
        killPlayer: () => { p.damageGrace = 0; p.applyDamage(9999); },
        clearWave: () => { for (let i = this.waves.killed; i < this.waves.quota; i++) killOne(); },
      },
    };
    Object.assign(window, { __VECTOR__: debug });
  }
}
