import type { GameAudio } from './audio/audio.ts';
import type { Preview } from './preview.ts';
import { DEG2RAD, KILL_HEAL, START_HEALTH, START_MULT } from './constants.ts';
import { losClear } from './engine/collision.ts';
import { Effects } from './engine/effects.ts';
import { KillEffects } from './engine/killEffects.ts';
import { Pickups } from './engine/pickups.ts';
import { Portrait } from './engine/portrait.ts';
import { Gauntlet, killScore, waveClearBonus, weaponUnlockAfter } from './engine/gauntlet.ts';
import type { Input } from './engine/input.ts';
import { FrameLoop, type Simulation } from './engine/loop.ts';
import { MatchClock } from './engine/match.ts';
import { clamp, damp } from './engine/math.ts';
import { applyViewportCss, isPortrait, viewportSize, watchViewport } from './engine/mobile.ts';
import type { Renderer } from './engine/renderer.ts';
import { TouchControls } from './engine/touch.ts';
import type { Bot } from './entities/bots.ts';
import { Player } from './entities/player.ts';
import { SHOCK_RADIUS } from './entities/telegraphs.ts';
import { createArena, PLAYER_SPAWN, SOLO_ARENAS, type Arena, type ArenaId } from './maps/map.ts';
import { FREE_PRIMARIES, MODES } from './modes.ts';
import { buildScenery } from './maps/scenery.ts';
import { OnlineGame } from './online.ts';
import type { JoinTarget } from '../net/protocol.ts';
import type { Account } from './persistence/account.ts';
import type { WeaponId } from './types.ts';
import { Chat } from './ui/chat.ts';
import { el } from './ui/dom.ts';
import { credits, points } from './ui/format.ts';
import { Hud } from './ui/hud.ts';
import { LoadoutPicker } from './ui/loadout.ts';
import type { LobbyScene } from './ui/lobby.ts';
import { Menus } from './ui/menus.ts';
import type { PhoneScreen } from './ui/phone.ts';
import { QuickBuy } from './ui/quickBuy.ts';
import { Thumbnails } from './ui/thumbs.ts';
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
  private soloId: ArenaId = SOLO_ARENAS.find(id => id === localStorage.getItem('liquidated.arena')) ?? 'mirage';
  private arena?: Arena;
  private get brushes() { return this.arena!.brushes; }
  private readonly audio: GameAudio;
  private readonly effects = new Effects();
  private readonly killEffects = new KillEffects();
  private readonly pickups: Pickups;
  private readonly portrait = new Portrait();
  private readonly thumbs: Thumbnails;
  private readonly chat: Chat;
  private readonly mobile: boolean;
  private readonly input: Input;
  private readonly phone?: PhoneScreen;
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
  private readonly shop: QuickBuy;
  private readonly hud: Hud;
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
  /** The outfit changed since the first-person arms and guns were last dressed. */
  private stale = true;
  private pendingStart?: () => void;
  private waitingForLandscape = false;
  private backgrounded = false;
  private hardcore = false;

  constructor(shared: { preview: Preview; lifetime: AbortController; account: Account; input: Input; audio: GameAudio; phone?: PhoneScreen }) {
    this.lifetime = shared.lifetime;
    this.account = shared.account;
    this.audio = shared.audio;
    this.renderer = shared.preview.renderer;
    this.lobby = shared.preview.lobby;
    this.renderer.camera.rotation.order = 'YXZ';
    this.input = shared.input;
    this.mobile = this.input.mobile;
    this.phone = shared.phone;
    const { signal } = this.lifetime;
    if (this.mobile) this.touch = new TouchControls(this.input, signal);
    const { w, h } = viewportSize();
    this.view = new Viewmodel(w / h);
    this.renderer.scene.add(this.effects.group, this.killEffects.group);
    this.pickups = new Pickups(this.renderer.scene);
    this.thumbs = new Thumbnails(this.renderer.renderer);
    this.hud = new Hud(this.waves.bots.length, this.thumbs, signal);
    this.fire = new FireControl({
      player: this.player, bots: this.waves.bots, brushes: [], input: this.input,
      renderer: this.renderer, view: this.view, effects: this.effects, audio: this.audio,
      hud: this.hud, kill: this.kill,
    });
    this.menus = new Menus(this.account, this.lobby, this.thumbs, this.input, this.audio, signal, {
      arm: this.arm, join: this.join, practice: () => this.deploy(true), quality: value => this.renderer.configure(value),
      dressed: () => { this.stale = true; },
    });
    this.chat = new Chat(el('match-chat'), 'match', (channel, text) => this.online.say(channel === 'team', text), signal);
    this.chat.onTyping = typing => {
      this.input.reset();
      this.touch?.setVisible(this.input.enabled && !typing);
    };
    this.hud.match.notice = text => this.chat.notice(text);
    const picker = new LoadoutPicker(this.choose, signal);
    this.online = new OnlineGame({
      player: this.player, input: this.input, view: this.view, renderer: this.renderer, audio: this.audio,
      effects: this.effects, killEffects: this.killEffects, pickups: this.pickups, portrait: this.portrait,
      fire: this.fire, hud: this.hud, chat: this.chat, picker,
      select: id => this.selectArena(id), loadout: () => this.account, choose: this.choose, changed: this.roomChanged,
      failed: message => { this.leave(); this.menus.notice(message); },
    });
    this.shop = new QuickBuy(this.player, () => {
      this.fire.equip();
      this.resume();
      this.audio.drawClick();
    }, signal);
    this.bind(this.renderer.canvas, signal);
    this.resize();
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
    this.thumbs.dispose();
    this.portrait.dispose();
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
    click('buy-close', this.resume);
    click('chat-btn', () => this.chat.open('match'));
    click('rotate-cancel', this.leave);
    window.addEventListener('keydown', this.armoryKey, { capture: true, signal });
    const selector = document.querySelector<HTMLSelectElement>('#map-select')!;
    selector.value = this.soloId;
    this.menus.setArena(this.soloId);
    selector.addEventListener('change', () => {
      if (this.clock.phase !== 'lobby' || this.online.active) return;
      const id = SOLO_ARENAS.find(a => a === selector.value) ?? 'mirage';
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
    watchViewport(this.resize, signal);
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
      } else if (this.pendingStart || this.waitingForLandscape) this.resize();
      else if (this.backgrounded && this.playing && !this.shop.open) {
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

  private selectArena(id: ArenaId): Arena {
    const newBots = !this.online.active && !this.renderer.botRigs.length;
    if (newBots) this.renderer.spawnBots(this.waves.bots);
    const switched = this.arena?.id !== id;
    if (switched) {
      this.arena = createArena(id);
      this.waves.spawns = this.arena.spawns;
      this.fire.setBrushes(this.brushes);
      this.renderer.selectMap(this.arena, buildScenery(this.arena, this.renderer.renderer.capabilities.getMaxAnisotropy()));
    }
    if (this.stale) this.view.dress(this.account.outfit);
    if (switched || newBots || this.stale) this.renderer.prepare(this.lobby.scene, this.lobby.camera, this.view.scene, this.view.camera);
    this.stale = false;
    if (!this.online.active) void this.arena!.nav;
    return this.arena!;
  }

  /** From the death card, the match menu or the number row. */
  private choose = (id: WeaponId): void => {
    if (FREE_PRIMARIES.includes(id)) this.account.primary = id;
    else this.account.secondary = id;
    this.account.saveLoadout();
    this.audio.drawClick();
    this.online.changeLoadout();
  };

  // Pointer lock and Web Audio need the original click, before guest sign-in.
  private arm = (): void => {
    this.arming = true;
    this.audio.unlock();
    if (this.phone) void this.phone.enter();
    else void this.input.requestLock();
  };

  private cancelArm = (): void => {
    this.arming = false;
    this.phone?.leave();
    this.release();
    this.audio.stopMusic();
  };

  /** Don't take a seat (especially in Ranked) while the player can't see the match. */
  private waitForRotation(start: () => void): boolean {
    if (!this.mobile || !isPortrait()) return false;
    this.pendingStart = start;
    this.syncUI();
    return true;
  }

  join = (target: JoinTarget): void => {
    if (!this.account.profile || this.playing) { this.cancelArm(); return; }
    if (this.waitForRotation(() => this.join(target))) return;
    this.arming = this.practice = this.clock.paused = false;
    this.input.reset();
    this.effects.reset();
    this.hud.reset();
    this.hud.setMatchEnd(false, '', '');
    for (const bot of this.waves.bots) bot.active = bot.alive = false;
    this.renderer.syncBots(this.waves.bots, 0, 0);
    this.menus.idle(false);
    const { sessionToken: token, primary, secondary } = this.account;
    this.online.start({ token, target, primary, secondary });
  };

  private roomChanged = (): void => {
    if (this.online.ready) {
      const { room } = this.online;
      if (room) {
        el('pause-mode').textContent = MODES[room.mode].name;
        // Reloading the page, or sharing its address, comes back to this match.
        if (room.mode !== 'ranked') history.replaceState(null, '', `/play?join=${room.code}`);
        document.getElementById('hud')!.dataset.mode = room.mode;
      }
      if (this.mobile && isPortrait() && !this.clock.paused) {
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
    if (this.mobile && isPortrait()) {
      if (this.playing && !this.clock.paused) {
        this.waitingForLandscape = true;
        this.pause();
      }
    } else if (this.pendingStart && !document.hidden) {
      const start = this.pendingStart;
      this.pendingStart = undefined;
      start();
    } else if (this.waitingForLandscape) this.resume();
    this.syncUI();
  };

  private syncUI(): void {
    const { paused, phase } = this.clock;
    const lobby = phase === 'lobby' && !this.online.active;
    const playing = this.online.active ? this.online.ready : this.clock.playing;
    const portrait = this.mobile && isPortrait();
    this.input.enabled = playing && !paused && !portrait;
    this.loop.setInteractive(this.input.enabled);
    if (document.body.classList.contains('lobby') !== lobby) {
      document.body.classList.toggle('lobby', lobby);
      if (this.mobile) applyViewportCss();
    }
    document.body.classList.toggle('cursor-free', !playing || paused);
    this.hud.setMenuVisible(lobby);
    document.getElementById('pause-menu')!.classList.toggle('hidden', !playing || !paused || this.shop.open || portrait);
    if (paused) this.chat.close();
    document.getElementById('pause-btn')!.classList.toggle('hidden', !this.mobile || !playing || paused || portrait);
    document.getElementById('rotate-prompt')!.classList.toggle('hidden', !this.pendingStart && !(playing && portrait));
    this.touch?.setVisible(this.input.enabled && !this.chat.typing);
  }

  private deploy = (practice = false): void => {
    if (!this.account.profile || this.playing) return;
    if (this.phone) {
      this.audio.unlock();
      void this.phone.enter();
      if (this.waitForRotation(() => this.deploy(practice))) return;
    }
    this.practice = practice;
    this.menus.idle(false);
    this.pickups.build(this.selectArena(this.soloId), false);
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
    p.gauntletStart(0xefb50e, this.hardcore ? 50 : START_HEALTH);
    p.kills = p.headshots = p.deaths = p.damageDealt = 0;
    p.spawn(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z, this.brushes);
    this.killEffects.reset();
    p.yaw = Math.PI;
    this.waves.start(1, p, this.brushes);
    this.fire.equip();
    this.audio.startMusic('combat');
    this.objective();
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
    this.pendingStart = undefined;
    this.arming = false;
    this.phone?.leave();
    if (this.online.active) {
      this.online.leave();
      void this.account.reloadProfile().then(() => {
        if (!this.lifetime.signal.aborted) this.menus.refreshProfile();
      });
      history.replaceState(null, '', '/play');
    } else if (this.clock.playing && this.clock.score) this.bank();
    this.practice = false;
    this.pickups.clear();
    this.hud.setPractice(false);
    this.backgrounded = this.waitingForLandscape = false;
    this.shop.hide();
    this.clock.leave();
    this.hud.setMatchEnd(false, '', '');
    this.audio.stopMusic();
    this.release();
    this.menus.refreshProfile();
    this.syncUI();
    this.menus.idle(true);
  };

  private finish(): void {
    this.shop.hide();
    const record = this.clock.score > this.account.best && !this.practice;
    this.bank();
    this.audio.stopMusic();
    this.release();
    this.syncUI();
    this.hud.setCountdown('');
    this.hud.setMatchEnd(true, 'LIQUIDATED', points(this.clock.score),
      `Wave ${this.clock.round} · ${this.player.kills} kills\n${this.practice ? '' : record ? 'New personal best' : `Best: ${points(this.account.best)}`}`);
  }

  private bank(): void {
    if (!this.practice && !this.online.active) void this.account.submitRun(this.clock.score);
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
      this.online.tick(this.input.enabled && this.input.lookActive && !this.chat.typing, this.menus.autoFire);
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
      this.arena!, this.forward, this.right, this.mobile, this.mobile ? Math.hypot(axis.x, axis.z) : 1);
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
    this.killEffects.burst(this.account.outfit.effect, bot.pos.x, bot.pos.y, bot.pos.z);
    if (this.account.outfit.effect === 'coins') this.audio.coins(bot.pos.x, bot.pos.y, bot.pos.z);
    this.hud.showKill(bot, head, p.def.name, earned, this.combo, p.health - health);
    this.audio.killConfirm(bot.kind, head);
    this.objective();
  };

  private advanceWave(): void {
    const bonus = waveClearBonus(this.clock.round);
    const unlock = weaponUnlockAfter(this.clock.round);
    this.player.cash += bonus;
    this.player.armor = Math.min(100, this.player.armor + 15);
    this.player.refillOwned();
    this.clock.score += bonus;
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
    this.hud.setWave(this.mobile, this.clock.round, remaining, this.waves.quota, this.hardcore);
  }

  draw(dt: number, alpha: number): void {
    const online = this.online.active;
    if (this.clock.phase === 'lobby' && !online) {
      if (document.hidden) return;
      this.thumbs.step();
      this.lobby.update(dt);
      this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
      return;
    }
    // Solo stops with the menu. A match goes on behind it.
    if (!this.input.enabled && !(online && this.online.ready)) return;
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
      const offset = this.online.offset;
      cam.position.x += offset.x;
      cam.position.y += offset.y;
      cam.position.z += offset.z;
      this.online.draw(dt);
      if (this.thumbs.busy) this.thumbs.step(3);
    } else {
      this.renderer.syncBots(this.waves.bots, alpha, dt);
      this.pickups.update(dt, null);
      if (p.launched) this.audio.pad(p.pos.x, p.pos.y, p.pos.z, true);
    }
    this.killEffects.update(dt);
    this.renderer.syncPlayerShadow(p.pos.x, p.pos.y, p.pos.z, p.alive && p.onGround);
    this.effects.update(dt);
    this.view.update(dt, this.fire.lookX, this.fire.lookY, p.speed, p.onGround, p.alive, p.ads);
    this.renderer.render(this.view.scene, this.view.camera, p.alive);
    if (this.hud.match.window && this.portrait.active) this.portrait.render(this.renderer.renderer, this.hud.match.window, dt);
    this.renderer.measure(this.loop.frameMs);
    const gap = (4 + Math.min(18, p.speed * 0.045) + Math.abs(p.punchP) * 180 + Math.abs(p.punchY) * 180
      + (p.onGround ? 0 : 8) + (p.state.sprayIndex ? 2 : 0)) * (1 - p.ads * 0.45);
    this.hud.update(dt, p, online ? NO_BOTS : this.waves.bots, this.effects.popups, cam, this.input.scoreboard,
      this.loop.fps, this.loop.frameMs, this.loop.tickRate, gap, online ? this.online.network : '');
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
        mode: this.online.active ? 'online' : clock.phase === 'lobby' ? 'lobby' : this.practice ? 'practice' : 'play',
        quality: this.renderer.quality, arena: this.playing ? this.arena?.id : this.soloId,
        phase: this.online.frame?.phase ?? clock.phase, phaseTime: this.online.frame?.phaseTime ?? clock.phaseTime,
        online: this.online.active ? this.online.diagnostics() : null,
        portrait: this.portrait.active && this.hud.match.window,
        paused: clock.paused, round: clock.round, quota: this.waves.quota, remaining: this.waves.quota - this.waves.killed,
        multiplier: clock.multiplier, unbanked: clock.score, aimAssist: this.input.aimAssist,
        bots: this.waves.bots.map(b => ({ id: b.id, ...b.pos, active: b.active, alive: b.alive, kind: b.kind,
          state: b.state, health: b.health, onGround: b.onGround, telegraph: b.telegraph, aoe: b.aoe })),
      }),
      ...import.meta.env.DEV && {
        start: this.deploy, join: this.join, killOne, hurt: (n = 12) => p.applyDamage(n),
        killPlayer: () => { p.damageGrace = 0; p.applyDamage(9999); },
        clearWave: () => { for (let i = this.waves.killed; i < this.waves.quota; i++) killOne(); },
      },
    };
    Object.assign(window, { __VECTOR__: debug });
  }
}
