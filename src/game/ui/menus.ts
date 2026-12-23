import type { Cosmetics } from '../../net/protocol.ts';
import { clearStoredSession, truncateWallet } from '../../net/wallet.ts';
import type { GameAudio } from '../audio/audio.ts';
import type { Input } from '../engine/input.ts';
import { viewportSize } from '../engine/mobile.ts';
import { ARENAS, type ArenaId } from '../maps/map.ts';
import type { Account } from '../persistence/account.ts';
import { MAX_LEVEL, rankForLevel, xpToNext } from '../persistence/progression.ts';
import { Armory } from './armory.ts';
import type { LobbyScene, Screen } from './lobby.ts';

function text(id: string, value: string): void {
  document.getElementById(id)!.textContent = value;
}

export class Menus {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly signal: AbortSignal;
  private readonly armory: Armory;
  private readonly root = document.getElementById('menu')!;
  private readonly join = document.querySelector<HTMLButtonElement>('#play-join')!;
  private readonly practice = document.querySelector<HTMLButtonElement>('#practice')!;
  private readonly deploy = document.querySelector<HTMLButtonElement>('#deploy')!;
  readonly hardcore = document.querySelector<HTMLInputElement>('#hardcore')!;
  private readonly creator = document.getElementById('creator')!;
  private readonly name = document.querySelector<HTMLInputElement>('#creator-callsign')!;
  private readonly save = document.querySelector<HTMLButtonElement>('#creator-save')!;
  private saveVersion = 0;
  autoFire = false;
  fov = 90;

  constructor(
    account: Account, lobby: LobbyScene, input: Input, audio: GameAudio, signal: AbortSignal,
    actions: { arm(): void; join(): void; practice(): void; quality(value: string): void },
  ) {
    this.account = account;
    this.lobby = lobby;
    this.signal = signal;
    const maps = document.querySelector<HTMLSelectElement>('#map-select')!;
    for (const [id, name] of Object.entries(ARENAS)) maps.add(new Option(name, id));
    this.join.addEventListener('click', () => {
      this.notice('');
      actions.arm();
      actions.join();
    }, { signal });
    this.practice.addEventListener('click', () => {
      this.notice('');
      actions.practice();
    }, { signal });
    document.getElementById('show-gauntlet')!.addEventListener('click', () => {
      this.notice('');
      this.showSolo(true);
    }, { signal });
    this.armory = new Armory(account, lobby, () => {
      this.refreshPreview();
      this.show('locker');
    }, signal);
    this.settings(input, audio);
    const quality = document.querySelector<HTMLSelectElement>('#quality')!;
    quality.value = localStorage.getItem('liquidated.quality') || 'auto';
    quality.addEventListener('change', () => {
      localStorage.setItem('liquidated.quality', quality.value);
      actions.quality(quality.value);
    }, { signal });
    this.name.addEventListener('input', () => void this.checkName(), { signal });
    document.getElementById('creator-form')!.addEventListener('submit', e => {
      e.preventDefault();
      if (!this.save.disabled) void this.create();
    }, { signal });
    document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        if (this.account.profile) this.show(tab.dataset.tab as Screen);
      }, { signal });
    });
    document.getElementById('switch-login')!.addEventListener('click', () => {
      if (account.wallet.startsWith('guest_') && !confirm('Signing out removes access to this guest agent on this device. Continue?')) return;
      clearStoredSession();
      location.replace('/');
    }, { signal });
    window.addEventListener('keydown', e => {
      if (e.code === 'Escape' && account.profile && document.body.classList.contains('lobby')) this.show('play');
    }, { signal });
    for (const key of ['visor', 'armor', 'headgear'] as const) {
      document.querySelectorAll<HTMLElement>(`[data-${key}]`).forEach(btn => {
        btn.addEventListener('click', () => {
          if (!this.name.disabled) void this.changeStyle(key, btn.dataset[key] as Cosmetics[typeof key]);
        }, { signal });
      });
    }
    this.refreshPreview();
    const layout = new ResizeObserver(() => this.fitStage());
    document.querySelectorAll('#ui, .entry, .topbar, .mission, .drawer, #catalog, .specification').forEach(el => layout.observe(el));
    signal.addEventListener('abort', () => layout.disconnect(), { once: true });
    if (this.account.sessionToken) this.openLobby();
    else void this.restore();
  }

  private fitStage(): void {
    const { w, h, y } = viewportSize();
    if (w > h * 1.04 || !document.body.classList.contains('lobby')) return;
    const landing = document.body.classList.contains('landing');
    const screen = this.root.dataset.screen;
    const armory = !landing && screen === 'armory';
    const top = landing ? y : document.querySelector(armory ? '#catalog' : '.topbar')!.getBoundingClientRect().bottom;
    const panel = landing ? '.entry' : screen === 'creator' ? '#creator-form' :
      screen === 'play' ? '.mission' : armory ? '.specification' : `[data-panel="${screen}"] .drawer`;
    const bottom = document.querySelector(panel)!.getBoundingClientRect().top;
    if (bottom > top) this.lobby.fitPortrait((top - y) / h, (bottom - y) / h);
    if (armory) this.armory.revealSelection();
  }

  setArena(id: ArenaId): void {
    this.root.dataset.arena = id;
    text('arena-label', ARENAS[id]);
  }

  notice(message: string): void {
    text('play-status', message);
  }

  private showSolo(solo: boolean): void {
    document.getElementById('play-tdm')!.classList.toggle('hidden', solo);
    document.getElementById('play-solo')!.classList.toggle('hidden', !solo);
  }

  private show(screen: Screen): void {
    this.root.dataset.screen = screen;
    this.creator.classList.toggle('hidden', screen !== 'creator');
    this.root.querySelectorAll<HTMLElement>('.topbar [data-tab]').forEach(t => {
      t.classList.toggle('on', screen === t.dataset.tab);
      if (screen === t.dataset.tab) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    this.root.querySelectorAll<HTMLElement>('.tab-panel').forEach(panel => {
      panel.classList.toggle('hidden', panel.dataset.panel !== screen);
    });
    this.lobby.setScreen(screen);
    if (screen === 'play') this.showSolo(false);
    if (screen === 'armory') this.armory.inspect();
    if (screen === 'leaderboard') void this.fetchBoard();
    if (screen === 'profile') this.refreshProfile();
    if (screen === 'creator' && this.account.profile) {
      text('creator-title', 'Change callsign');
      text('creator-submit', 'Save callsign');
      text('creator-callsign-status', '3–16 letters or numbers');
      document.getElementById('creator-style')!.classList.add('hidden');
      document.getElementById('cancel-rename')!.classList.remove('hidden');
      this.name.value = this.account.profile.callsign;
      this.save.disabled = true;
      this.name.focus();
      this.name.select();
    }
  }

  private settings(input: Input, audio: GameAudio): void {
    const bind = (id: string, key: string, set: (value: number) => void) => {
      const el = document.querySelector<HTMLInputElement>(`#${id}`)!;
      const saved = localStorage.getItem(`liquidated.${key}`) ?? localStorage.getItem(`vector.${key}`);
      if (saved !== null && Number(saved) >= Number(el.min) && Number(saved) <= Number(el.max)) el.value = saved;
      const apply = () => {
        set(el.valueAsNumber);
        text(`${id}-val`, id === 'vol' ? `${Math.round(el.valueAsNumber * 100)}%` :
          id === 'fov' ? `${el.value}°` : el.valueAsNumber.toFixed(2));
      };
      apply();
      el.addEventListener('input', () => {
        apply();
        localStorage.setItem(`liquidated.${key}`, el.value);
      }, { signal: this.signal });
    };
    bind('sens', 'sens', v => input.sensitivity = v);
    bind('look-sens', 'lookSens', v => input.lookSensitivity = v);
    bind('fov', 'fov', v => this.fov = v);
    const mute = document.getElementById('mute')!;
    const volume = document.querySelector<HTMLInputElement>('#vol')!;
    let audible = 0.8;
    bind('vol', 'volume', v => {
      if (v > 0) audible = v;
      mute.setAttribute('aria-label', mute.title = v ? 'Mute audio' : 'Unmute audio');
      mute.querySelector('use')!.setAttribute('href', v ? '#i-speaker' : '#i-muted');
      audio.setVolume(v);
    });
    mute.addEventListener('click', () => {
      volume.valueAsNumber = volume.valueAsNumber ? 0 : audible;
      volume.dispatchEvent(new Event('input'));
    }, { signal: this.signal });
    const toggle = (id: string, key: string, initial: boolean, set: (value: boolean) => void) => {
      const el = document.querySelector<HTMLInputElement>(`#${id}`)!;
      const saved = localStorage.getItem(`liquidated.${key}`) ?? localStorage.getItem(`vector.${key}`);
      el.checked = saved === null ? initial : saved === '1';
      set(el.checked);
      el.addEventListener('change', () => {
        set(el.checked);
        localStorage.setItem(`liquidated.${key}`, el.checked ? '1' : '0');
      }, { signal: this.signal });
    };
    toggle('autofire', 'autofire', input.mobile, v => this.autoFire = v);
    toggle('aim-assist', 'aimAssist', true, v => input.aimAssist = v);
  }

  private async changeStyle<K extends keyof Cosmetics>(key: K, value: Cosmetics[K]): Promise<void> {
    if (this.account.cosmetics[key] === value) return;
    this.account.cosmetics[key] = value;
    this.refreshPreview();
    const version = ++this.saveVersion;
    text('locker-status', 'Saving…');
    try {
      await this.account.saveAppearance();
      if (!this.signal.aborted && version === this.saveVersion) text('locker-status', 'Changes saved.');
    } catch {
      if (!this.signal.aborted && version === this.saveVersion) text('locker-status', 'Saved locally · Sync unavailable');
    }
  }

  private openLobby(): void {
    this.root.classList.remove('restoring');
    document.getElementById('status-live-text')!.classList.add('hidden');
    this.refreshPreview();
    this.refreshProfile();
    this.show(this.account.profile ? 'play' : 'creator');
    void this.fetchBoard();
  }

  private async restore(): Promise<void> {
    this.root.classList.add('restoring');
    const status = document.getElementById('status-live-text')!;
    status.textContent = 'Restoring agent…';
    status.classList.remove('hidden');
    try {
      if (!await this.account.restore() || this.signal.aborted) return;
      this.openLobby();
    } catch {
      if (this.signal.aborted) return;
      const retry = document.createElement('button');
      retry.textContent = 'Retry connection';
      retry.className = 'outline';
      retry.addEventListener('click', () => void this.restore(), { once: true, signal: this.signal });
      status.replaceChildren('Could not restore agent.', retry);
    }
  }

  private async checkName(): Promise<void> {
    const callsign = this.name.value.trim();
    this.save.disabled = true;
    if (callsign === this.account.profile?.callsign) {
      text('creator-callsign-status', 'Choose a different callsign');
      return;
    }
    if (!/^[A-Za-z0-9]{3,16}$/.test(callsign)) {
      text('creator-callsign-status', '3–16 letters or numbers');
      return;
    }
    text('creator-callsign-status', 'Checking callsign…');
    try {
      const ok = await this.account.available(callsign);
      if (this.name.value.trim() !== callsign || this.signal.aborted) return;
      text('creator-callsign-status', ok ? 'Callsign available' : 'Callsign taken');
      this.save.disabled = !ok;
    } catch {
      if (!this.signal.aborted && this.name.value.trim() === callsign) text('creator-callsign-status', 'Could not check callsign');
    }
  }

  private async create(): Promise<void> {
    if (!/^[A-Za-z0-9]{3,16}$/.test(this.name.value.trim())) return;
    const renaming = !!this.account.profile;
    this.save.disabled = this.name.disabled = true;
    text('creator-callsign-status', 'Saving agent…');
    try {
      await this.account.create(this.name.value.trim());
      if (this.signal.aborted) return;
      if (renaming) {
        this.show('profile');
        void this.fetchBoard();
      } else {
        this.show('play');
        this.refreshProfile();
        this.refreshBoard();
      }
    } catch (err) {
      if (!this.signal.aborted) text('creator-callsign-status', err instanceof Error ? err.message : 'Could not save agent');
    } finally {
      this.save.disabled = this.name.disabled = false;
    }
  }

  private refreshPreview(): void {
    const a = this.account;
    for (const key of ['visor', 'armor', 'headgear'] as const) {
      document.querySelectorAll<HTMLElement>(`[data-${key}]`).forEach(btn => {
        const selected = btn.dataset[key] === a.cosmetics[key];
        btn.classList.toggle('on', selected);
        btn.setAttribute('aria-pressed', String(selected));
      });
    }
    document.querySelectorAll('[data-current-visor]').forEach(label => {
      label.textContent = a.cosmetics.visor === 'emerald' ? 'amber' : a.cosmetics.visor;
    });
    this.lobby.setLoadout(a.showcase, a.accent, a.cosmetics);
  }

  private async fetchBoard(): Promise<void> {
    text('board-status', 'Updating…');
    if (!this.account.rows.length) text('podium-list', 'Loading scores…');
    await this.account.refreshBoard();
    if (!this.signal.aborted) this.refreshBoard();
  }

  refreshBoard(): void {
    const list = document.getElementById('leaderboard-list')!;
    const podium = document.getElementById('podium-list')!;
    list.replaceChildren();
    podium.replaceChildren();
    const { offline, rows } = this.account;
    text('board-status', offline ? 'Offline · Local results only' : 'Best run per agent');
    if (offline) podium.append('Offline · Local results');
    rows.forEach((entry, i) => {
      const row = document.createElement('span');
      row.className = 'board-row';
      row.classList.toggle('self', entry.callsign === this.account.profile?.callsign);
      const position = document.createElement('i');
      position.textContent = String(i + 1).padStart(2, '0');
      const label = document.createElement('span'), score = document.createElement('b');
      label.textContent = entry.callsign;
      score.textContent = entry.score.toLocaleString('en-US');
      row.append(position, label, score);
      if (i < 3) podium.append(row.cloneNode(true));
      list.append(row);
    });
    if (!rows.length) {
      list.textContent = 'No scores yet.';
      if (!offline) podium.textContent = 'No scores yet.';
    }
    text('profile-best', this.account.best.toLocaleString('en-US'));
  }

  refreshProfile(): void {
    const profile = this.account.profile;
    this.deploy.disabled = this.practice.disabled = !profile;
    this.join.disabled = !profile || !this.account.sessionToken;
    if (!profile) return;
    const s = profile.stats;
    text('player-callsign', profile.callsign);
    text('wallet-pill-name', profile.callsign);
    text('player-wallet', truncateWallet(this.account.wallet));
    document.getElementById('wallet-pill')!.classList.remove('hidden');
    const max = s.level >= MAX_LEVEL;
    const need = xpToNext(s.level);
    const level = `Lv. ${s.level}`, rank = rankForLevel(s.level);
    text('rank-level', level);
    text('profile-level', level);
    text('rank-name', rank);
    text('profile-rank', rank);
    text('xp-label', max ? 'Max level' : `${s.xp} / ${need} XP`);
    document.getElementById('xp-bar')!.style.width = `${max ? 100 : Math.min(100, 100 * s.xp / need)}%`;
    const kd = (s.liquidations / Math.max(1, s.deaths)).toFixed(2);
    const hs = `${Math.round(100 * s.headshots / Math.max(1, s.liquidations))}%`;
    const kills = s.liquidations.toLocaleString('en-US');
    text('stat-liq', kills);
    text('stat-kd', kd);
    text('stat-hs', hs);
    text('profile-kills', kills);
    text('profile-hs', hs);
    text('profile-kd', kd);
    text('profile-deaths', s.deaths.toLocaleString('en-US'));
    text('profile-runs', s.matches.toLocaleString('en-US'));
    text('profile-best', this.account.best.toLocaleString('en-US'));
  }
}
