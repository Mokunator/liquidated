import type { JoinTarget } from '../../net/protocol.ts';
import { clearStoredSession, truncateWallet } from '../../net/wallet.ts';
import type { GameAudio } from '../audio/audio.ts';
import { DYES, itemsIn, TONES } from '../cosmetics/catalog.ts';
import type { Input } from '../engine/input.ts';
import { viewportSize } from '../engine/mobile.ts';
import { ARENAS, SOLO_ARENAS, type ArenaId } from '../maps/map.ts';
import type { Account } from '../persistence/account.ts';
import { RANKED_TIERS, seasonName, seasonOf, START_RATING, tierOf } from '../persistence/progression.ts';
import { Leaderboards } from './boards.ts';
import { count, el, make, setText } from './dom.ts';
import { freshItems } from './itemTile.ts';
import type { LobbyScene, Screen } from './lobby.ts';
import { LockerScreen, swatches } from './locker.ts';
import { PlayScreen } from './play.ts';
import { RewardsScreen } from './rewards.ts';
import { ShopScreen } from './shop.ts';
import type { Thumbnails } from './thumbs.ts';

const CALLSIGN = /^[A-Za-z0-9]{3,16}$/;
/** Screens that sit under another tab. */
const PARENT: Partial<Record<Screen, Screen>> = { solo: 'play', browse: 'play', host: 'play' };

interface Actions {
  arm(): void;
  join(target: JoinTarget): void;
  practice(): void;
  quality(value: string): void;
  /** Something worn or carried changed. */
  dressed(): void;
}

export class Menus {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly signal: AbortSignal;
  private readonly root = el('menu');
  private readonly name = el<HTMLInputElement>('creator-callsign');
  private readonly save = el<HTMLButtonElement>('creator-save');
  private readonly shop: ShopScreen;
  private readonly locker: LockerScreen;
  private readonly rewards: RewardsScreen;
  private readonly boards: Leaderboards;
  private readonly play: PlayScreen;
  readonly hardcore = el<HTMLInputElement>('hardcore');
  private screen: Screen = 'play';
  autoFire = false;
  fov = 95;

  constructor(account: Account, lobby: LobbyScene, thumbs: Thumbnails, input: Input, audio: GameAudio, signal: AbortSignal, actions: Actions) {
    this.account = account;
    this.lobby = lobby;
    this.signal = signal;
    const changed = () => { this.refreshProfile(); actions.dressed(); };
    this.play = new PlayScreen(account, target => {
      this.notice('');
      actions.arm();
      actions.join(target);
    }, signal);
    this.play.needWallet = () => { this.show('profile'); el('link-wallet').scrollIntoView({ block: 'nearest' }); };
    this.shop = new ShopScreen(account, lobby, thumbs, { open: screen => this.show(screen), changed }, signal);
    this.locker = new LockerScreen(account, lobby, thumbs, { shop: () => this.show('shop'), changed }, signal);
    this.rewards = new RewardsScreen(account, lobby, thumbs);
    this.boards = new Leaderboards(account, signal);
    const maps = el<HTMLSelectElement>('map-select');
    for (const id of SOLO_ARENAS) maps.add(new Option(ARENAS[id], id));
    el('practice').addEventListener('click', () => { this.notice(''); actions.practice(); }, { signal });
    el('chat-toggle').addEventListener('click', () => this.openChat(!this.root.classList.contains('chatting')), { signal });
    el('chat-close').addEventListener('click', () => this.openChat(false), { signal });
    this.settings(input, audio);
    const quality = el<HTMLSelectElement>('quality');
    quality.value = localStorage.getItem('liquidated.quality') || 'auto';
    quality.addEventListener('change', () => {
      localStorage.setItem('liquidated.quality', quality.value);
      actions.quality(quality.value);
    }, { signal });
    this.creator();
    document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(tab => {
      tab.addEventListener('click', () => { if (account.profile) this.show(tab.dataset.tab as Screen); }, { signal });
    });
    el('link-button').addEventListener('click', () => void this.link(), { signal });
    el('switch-login').addEventListener('click', () => {
      if (account.guest && !confirm('Signing out removes this guest agent from this device for good. Connect a wallet first to keep it. Sign out anyway?')) return;
      clearStoredSession();
      location.replace('/');
    }, { signal });
    window.addEventListener('keydown', e => {
      if (e.code !== 'Escape' || !document.body.classList.contains('lobby') || el<HTMLDialogElement>('install-help').open) return;
      if (this.shop.checkingOut) this.shop.cancel();
      else if (account.profile) this.show('play');
    }, { signal });
    const layout = new ResizeObserver(() => this.fitStage());
    document.querySelectorAll('#ui, .stage').forEach(node => layout.observe(node));
    signal.addEventListener('abort', () => layout.disconnect(), { once: true });
    const minute = window.setInterval(() => { this.shop.clock(); this.rewards.refresh(); }, 60_000);
    signal.addEventListener('abort', () => { clearInterval(minute); this.play.listen(false); }, { once: true });
    lobby.dress(account.outfit, account.primary);
    if (account.sessionToken) this.openLobby();
    else void this.restore();
  }

  /** The hangar fills whatever space this screen's layout leaves open. */
  private fitStage(): void {
    const stage = document.querySelector(document.body.classList.contains('landing') ? '#landing .stage' : `[data-panel="${this.screen}"] .stage`);
    const box = stage?.getBoundingClientRect(), { w, h, x, y } = viewportSize();
    if (box?.width && box.height) this.lobby.setStage((box.left - x) / w, (box.top - y) / h, (box.right - x) / w, (box.bottom - y) / h);
  }

  private openChat(on: boolean): void {
    this.root.classList.toggle('chatting', on);
    el('chat-toggle').setAttribute('aria-expanded', String(on));
  }

  /** Follow the lobby only while somebody is looking at it. */
  idle(on: boolean): void {
    this.play.listen(on && !!this.account.profile);
    if (on && this.account.profile) this.show(this.screen);
  }

  setArena(id: ArenaId): void {
    this.root.dataset.arena = id;
    setText(el('arena-label'), ARENAS[id]);
  }

  notice(message: string): void { setText(el('play-status'), message); }

  private show(screen: Screen): void {
    if (this.screen === 'locker' && screen !== 'locker') { this.locker.leave(); this.badge(); }
    this.screen = screen;
    this.root.dataset.screen = screen;
    this.openChat(false);
    const tab = PARENT[screen] ?? screen;
    this.root.querySelectorAll<HTMLElement>('.topbar [data-tab]').forEach(t => {
      t.classList.toggle('on', tab === t.dataset.tab);
      if (tab === t.dataset.tab) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    this.root.querySelectorAll<HTMLElement>('.tab-panel').forEach(panel => panel.classList.toggle('hidden', panel.dataset.panel !== screen));
    this.fitStage();
    if (screen === 'shop') this.shop.enter();
    else if (screen === 'locker') this.locker.enter();
    else if (screen === 'rewards') this.rewards.enter();
    else {
      this.lobby.dress(this.account.outfit, this.account.primary);
      this.lobby.focus(screen === 'creator' && !this.account.profile ? 'hair' : null);
    }
    if (screen === 'browse') this.play.showRooms();
    if (screen === 'leaderboard') void this.boards.show();
    if (screen === 'creator' && this.account.profile) this.rename();
  }

  private settings(input: Input, audio: GameAudio): void {
    const bind = (id: string, key: string, set: (value: number) => void) => {
      const node = el<HTMLInputElement>(id);
      const saved = localStorage.getItem(`liquidated.${key}`) ?? localStorage.getItem(`vector.${key}`);
      if (saved !== null && Number(saved) >= Number(node.min) && Number(saved) <= Number(node.max)) node.value = saved;
      const apply = () => {
        set(node.valueAsNumber);
        setText(el(`${id}-val`), id === 'vol' || id === 'button-size' ? `${Math.round(node.valueAsNumber * 100)}%` :
          id === 'fov' ? `${node.value}°` : node.valueAsNumber.toFixed(2));
      };
      apply();
      node.addEventListener('input', () => {
        apply();
        localStorage.setItem(`liquidated.${key}`, node.value);
      }, { signal: this.signal });
    };
    bind('sens', 'sens', v => input.sensitivity = v);
    bind('look-sens', 'lookSens', v => input.lookSensitivity = v);
    bind('fov', 'fov', v => this.fov = v);
    const mute = el('mute'), volume = el<HTMLInputElement>('vol');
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
      const node = el<HTMLInputElement>(id);
      const saved = localStorage.getItem(`liquidated.${key}`) ?? localStorage.getItem(`vector.${key}`);
      node.checked = saved === null ? initial : saved === '1';
      set(node.checked);
      node.addEventListener('change', () => {
        set(node.checked);
        localStorage.setItem(`liquidated.${key}`, node.checked ? '1' : '0');
      }, { signal: this.signal });
    };
    toggle('autofire', 'autofire', input.mobile, v => this.autoFire = v);
    toggle('aim-assist', 'aimAssist', true, v => input.aimAssist = v);
    if (input.mobile) {
      bind('button-size', 'buttonSize', v => document.body.style.setProperty('--button-size', String(v)));
      toggle('left-fire', 'leftFire', true, v => el('btn-fire-left').classList.toggle('hidden', !v));
    }
  }

  // --- Making an agent ------------------------------------------------------

  private creator(): void {
    const { account, signal } = this;
    const redraw = () => { account.saveLoadout(); this.lobby.dress(account.outfit, account.primary); };
    const tone = swatches(document.querySelector('[data-swatches="tone"]')!, TONES, 'Skin tone', i => { account.outfit.tone = i; tone(i); redraw(); }, signal);
    const dye = swatches(document.querySelector('[data-swatches="dye"]')!, DYES, 'Hair colour', i => { account.outfit.dye = i; dye(i); redraw(); }, signal);
    tone(account.outfit.tone);
    dye(account.outfit.dye);
    const styles = itemsIn('hair').map(item => {
      const node = make('button', '', item.name);
      node.type = 'button';
      node.addEventListener('click', () => { account.outfit.hair = item.id; mark(); redraw(); }, { signal });
      el('creator-hair').append(node);
      return { id: item.id, node };
    });
    const mark = () => styles.forEach(({ id, node }) => node.classList.toggle('on', id === account.outfit.hair));
    mark();
    this.name.addEventListener('input', () => void this.checkName(), { signal });
    el('creator-form').addEventListener('submit', e => {
      e.preventDefault();
      if (!this.save.disabled) void this.create();
    }, { signal });
  }

  private rename(): void {
    setText(el('creator-title'), 'Change callsign');
    setText(el('creator-submit'), 'Save callsign');
    setText(el('creator-callsign-status'), '3–16 letters or numbers');
    el('creator-look').classList.add('hidden');
    el('cancel-rename').classList.remove('hidden');
    this.name.value = this.account.profile!.callsign;
    this.save.disabled = true;
    this.name.focus();
    this.name.select();
  }

  private async checkName(): Promise<void> {
    const callsign = this.name.value.trim(), status = el('creator-callsign-status');
    this.save.disabled = true;
    if (callsign === this.account.profile?.callsign) return setText(status, 'Choose a different callsign');
    if (!CALLSIGN.test(callsign)) return setText(status, '3–16 letters or numbers');
    setText(status, 'Checking callsign…');
    try {
      const ok = await this.account.available(callsign);
      if (this.name.value.trim() !== callsign || this.signal.aborted) return;
      setText(status, ok ? 'Callsign available' : 'Callsign taken');
      this.save.disabled = !ok;
    } catch {
      if (!this.signal.aborted && this.name.value.trim() === callsign) setText(status, 'Could not check callsign');
    }
  }

  private async create(): Promise<void> {
    if (!CALLSIGN.test(this.name.value.trim())) return;
    const renaming = !!this.account.profile, status = el('creator-callsign-status');
    this.save.disabled = this.name.disabled = true;
    setText(status, 'Saving agent…');
    try {
      await this.account.create(this.name.value.trim());
      if (this.signal.aborted) return;
      this.refreshProfile();
      this.play.listen(true);
      this.show(renaming ? 'profile' : 'play');
    } catch (err) {
      if (!this.signal.aborted) setText(status, err instanceof Error ? err.message : 'Could not save agent');
    } finally {
      this.save.disabled = this.name.disabled = false;
    }
  }

  private async link(): Promise<void> {
    const status = el('link-status'), button = el<HTMLButtonElement>('link-button');
    button.disabled = true;
    setText(status, 'Confirm in Phantom…');
    try {
      const { merged } = await this.account.link();
      if (this.signal.aborted) return;
      this.play.listen(false);
      this.refreshProfile();
      if (!this.account.profile) return this.show('creator');
      this.play.listen(true);
      this.show('profile');
      setText(status, merged ? 'Connected. Your progress is now on this wallet.' : 'Connected.');
    } catch (err) {
      setText(status, err instanceof Error ? err.message : 'Could not connect');
    } finally {
      button.disabled = false;
    }
  }

  // --- Coming in ------------------------------------------------------------

  private openLobby(): void {
    this.root.classList.remove('restoring');
    el('status-live-text').classList.add('hidden');
    this.refreshProfile();
    this.show(this.account.profile ? 'play' : 'creator');
    if (this.account.profile) this.play.listen(true);
  }

  private async restore(): Promise<void> {
    this.root.classList.add('restoring');
    const status = el('status-live-text');
    status.textContent = 'Getting your agent…';
    status.classList.remove('hidden');
    try {
      if (!await this.account.restore() || this.signal.aborted) return;
      this.openLobby();
    } catch {
      if (this.signal.aborted) return;
      const retry = make('button', 'outline', 'Try again');
      retry.addEventListener('click', () => void this.restore(), { once: true, signal: this.signal });
      status.replaceChildren('Could not reach the server.', retry);
    }
  }

  private badge(): void {
    const n = this.account.profile ? freshItems(this.account).length : 0, node = el('locker-new');
    node.classList.toggle('hidden', !n);
    setText(node, String(n));
  }

  refreshProfile(): void {
    const { account } = this, { profile } = account;
    for (const id of ['deploy', 'practice']) el<HTMLButtonElement>(id).disabled = !profile;
    this.play.refresh();
    if (!profile) return;
    const s = profile.stats, matches = s.matches;
    this.rewards.refresh();
    this.badge();
    setText(el('player-callsign'), profile.callsign);
    setText(el('wallet-pill-name'), profile.callsign);
    setText(el('player-wallet'), truncateWallet(account.wallet));
    el('wallet-pill').classList.remove('hidden');
    setText(el('profile-kills'), count(s.liquidations));
    setText(el('profile-deaths'), count(s.deaths));
    setText(el('profile-kd'), (s.liquidations / Math.max(1, s.deaths)).toFixed(2));
    setText(el('profile-hs'), `${Math.round(100 * s.headshots / Math.max(1, s.liquidations))}%`);
    setText(el('profile-runs'), count(matches));
    setText(el('profile-wins'), count(s.wins));
    el('link-wallet').classList.toggle('hidden', !account.guest);
    this.rankedCard();
  }

  private rankedCard(): void {
    const { account } = this, r = account.profile!.ranked, card = el('ranked-card');
    const rating = r?.rating ?? START_RATING, tier = tierOf(rating), played = !!r && r.wins + r.losses > 0;
    card.style.setProperty('--tier', played ? `#${tier.color.toString(16).padStart(6, '0')}` : '#8fa3b5');
    const from = [...RANKED_TIERS].reverse().find(([, at]) => rating >= at)![1], track = make('span', 'progress-track'), fill = make('i');
    fill.style.width = `${tier.next ? Math.min(100, 100 * (rating - from) / (tier.next - from)) : 100}%`;
    track.append(fill);
    const head = make('div', 'ranked-head');
    head.append(make('b', '', played ? tier.name : 'Unranked'), make('span', '', played ? String(rating) : ''));
    card.replaceChildren(make('small', '', `Ranked 1v1 · ${seasonName(r?.season ?? seasonOf())}`), head, ...played ? [track] : [],
      make('p', 'note', account.guest ? 'Connect a wallet to play Ranked.' : !played ? 'Win your first match to get a tier.'
        : `${r.wins} won, ${r.losses} lost${tier.next ? `. ${tier.next - rating} more for ${tierOf(tier.next).name}.` : '.'}`));
  }
}
