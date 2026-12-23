import { LobbyFeed } from '../../net/lobbyFeed.ts';
import type { JoinTarget, RoomInfo } from '../../net/protocol.ts';
import { ARENA_IDS, ARENAS, type ArenaId } from '../maps/map.ts';
import { MODES, PARTY_MODES, type ModeId, type RoomConfig } from '../modes.ts';
import type { Account } from '../persistence/account.ts';
import { seasonName, START_RATING, tierOf } from '../persistence/progression.ts';
import { Chat } from './chat.ts';
import { clock, el, icon, make, setText } from './dom.ts';

type Queue = 'any' | typeof PARTY_MODES[number];
const HOSTED: readonly ModeId[] = ['tdm', 'ffa', 'gungame', 'duel'];
export const mapImage = (id: ArenaId | 'rotate'): string => `/previews/${id === 'rotate' ? 'mirage' : id}.jpg`;

/** Everything between opening the game and being in a match with somebody. */
export class PlayScreen {
  private readonly account: Account;
  private readonly join: (target: JoinTarget) => void;
  private readonly feed: LobbyFeed;
  readonly chat: Chat;
  private readonly start = el<HTMLButtonElement>('play-join');
  private readonly list = el('room-list');
  private readonly config: RoomConfig = { mode: 'tdm', map: 'rotate', seats: 8, minutes: 5, bots: true, open: false };
  private queue: Queue = 'any';
  private rooms: RoomInfo[] = [];
  private seenAt = 0;

  constructor(account: Account, join: (target: JoinTarget) => void, signal: AbortSignal) {
    this.account = account;
    this.join = join;
    this.feed = new LobbyFeed({
      lobby: (online, rooms) => {
        this.rooms = rooms;
        this.seenAt = performance.now();
        const playing = rooms.reduce((n, r) => n + r.humans, 0);
        setText(el('online-count'), `${online} online${playing ? ` · ${playing} in open matches` : ''}`);
        setText(el('rooms-count'), rooms.length ? `${rooms.length} open ${rooms.length === 1 ? 'match' : 'matches'}` : 'Open matches');
        this.draw();
      },
      chat: line => this.chat.add(line, line.from === account.profile?.callsign ? 'you' : ''),
      notice: text => this.chat.notice(text),
      live: on => {
        el('menu').classList.toggle('offline', !on);
        if (on) this.chat.clear(); // history is on its way again
        else setText(el('online-count'), 'Reconnecting…');
      },
    });
    this.chat = new Chat(el('lobby-chat'), 'lobby', (_, text) => this.feed.say(text), signal);
    const saved = localStorage.getItem('liquidated.queue');
    if (saved && (PARTY_MODES as readonly string[]).includes(saved)) this.queue = saved as Queue;
    for (const node of el('queue').querySelectorAll<HTMLButtonElement>('button')) {
      node.addEventListener('click', () => {
        this.queue = node.dataset.queue as Queue;
        localStorage.setItem('liquidated.queue', this.queue);
        this.pick();
      }, { signal });
    }
    this.pick();
    this.start.addEventListener('click', () => join({ quick: this.queue }), { signal });
    el('play-duel').addEventListener('click', () => join({ quick: 'duel' }), { signal });
    el('play-ranked').addEventListener('click', () => {
      if (this.account.guest) this.needWallet();
      else join({ quick: 'ranked' });
    }, { signal });
    el<HTMLFormElement>('code-form').addEventListener('submit', e => {
      e.preventDefault();
      const code = el<HTMLInputElement>('code-input').value.trim();
      if (code) join({ code });
    }, { signal });
    this.host(signal);
  }

  /** Shown instead of a match that would refuse them. */
  needWallet: () => void = () => {};

  private pick(): void {
    for (const node of el('queue').querySelectorAll<HTMLButtonElement>('button')) {
      const on = node.dataset.queue === this.queue;
      node.classList.toggle('on', on);
      node.setAttribute('aria-checked', String(on));
    }
    setText(el('queue-copy'), this.queue === 'any' ? 'The fullest match going. Bots hold the empty seats.' : MODES[this.queue].blurb);
  }

  /** Follow the lobby while its menus are on screen, and not during a match. */
  listen(on: boolean): void {
    if (on) this.feed.open(this.account.sessionToken);
    else this.feed.close();
  }

  refresh(): void {
    const ready = !!this.account.profile;
    for (const id of ['play-join', 'play-duel', 'play-ranked']) el<HTMLButtonElement>(id).disabled = !ready;
    const r = this.account.profile?.ranked, tier = tierOf(r?.rating ?? START_RATING);
    const node = el('play-ranked');
    node.style.setProperty('--tier', `#${tier.color.toString(16).padStart(6, '0')}`);
    setText(el('ranked-line'), this.account.guest ? 'Needs a wallet' : r && r.wins + r.losses ? `${tier.name} · ${r.rating}` : 'Unranked this season');
    node.title = r ? seasonName(r.season) : '';
  }

  // --- Browse ---------------------------------------------------------------

  private draw(): void {
    if (this.list.closest('.hidden')) return;
    if (!this.rooms.length) {
      const empty = make('div', 'empty'), go = make('button', 'outline', 'Start one with Quick Play');
      go.type = 'button';
      go.addEventListener('click', () => this.join({ quick: 'any' }));
      empty.append(make('b', '', 'No open matches right now'), make('p', 'note', 'Matches you host with the list switched on show up here too.'), go);
      this.list.replaceChildren(empty);
      return;
    }
    const elapsed = (performance.now() - this.seenAt) / 1000;
    this.list.replaceChildren(...this.rooms.map(room => {
      const row = make('button', 'room'), picture = new Image(), text = make('span', 'room-text'), seats = make('span', 'room-seats');
      row.type = 'button';
      picture.src = mapImage(room.map);
      picture.alt = '';
      picture.loading = 'lazy';
      const left = room.left ? Math.max(0, room.left - elapsed) : 0;
      text.append(make('b', '', room.name), make('small', '', `${MODES[room.mode].short} · ${ARENAS[room.map]}${left ? ` · ${clock(left)} left` : ' · Starting'}`));
      const full = room.humans >= room.seats;
      seats.append(make('b', '', `${room.humans}/${room.seats}`), make('small', '', room.bots ? `${room.bots} bot${room.bots > 1 ? 's' : ''}` : full ? 'Full' : 'Players'));
      row.disabled = full;
      row.append(picture, text, seats, icon('i-chevrons'));
      row.addEventListener('click', () => this.join({ code: room.code }));
      return row;
    }));
  }

  showRooms(): void { this.draw(); }

  // --- Host -----------------------------------------------------------------

  private host(signal: AbortSignal): void {
    const { config } = this;
    try { Object.assign(config, JSON.parse(localStorage.getItem('liquidated.host') ?? '{}')); } catch { /* Defaults will do. */ }
    if (!HOSTED.includes(config.mode)) config.mode = 'tdm';
    const modes = HOSTED.map(id => {
      const node = make('button', '', MODES[id].name);
      node.type = 'button';
      node.setAttribute('role', 'radio');
      node.addEventListener('click', () => { config.mode = id; sync(); }, { signal });
      el('host-mode').append(node);
      return { id, node };
    });
    const maps = (['rotate', ...ARENA_IDS] as const).map(id => {
      const node = make('button', `map-tile${id === 'rotate' ? ' any' : ''}`);
      node.type = 'button';
      node.setAttribute('role', 'radio');
      if (id !== 'rotate') node.style.backgroundImage = `linear-gradient(0deg, #050a12e8, #050a1230 62%), url('${mapImage(id)}')`;
      node.append(make('b', '', id === 'rotate' ? 'Rotate all' : ARENAS[id]));
      node.addEventListener('click', () => { config.map = id; sync(); }, { signal });
      el('host-map').append(node);
      return { id, node };
    });
    const seats = el<HTMLInputElement>('host-seats'), minutes = el<HTMLInputElement>('host-minutes');
    const bots = el<HTMLInputElement>('host-bots'), open = el<HTMLInputElement>('host-open');
    seats.value = String(config.seats);
    minutes.value = String(config.minutes);
    bots.checked = config.bots;
    open.checked = config.open;
    const sync = () => {
      const most = MODES[config.mode].seats;
      for (const { id, node } of modes) { node.classList.toggle('on', id === config.mode); node.setAttribute('aria-checked', String(id === config.mode)); }
      for (const { id, node } of maps) { node.classList.toggle('on', id === config.map); node.setAttribute('aria-checked', String(id === config.map)); }
      setText(el('host-blurb'), MODES[config.mode].blurb);
      seats.max = String(most);
      seats.disabled = most === 2;
      config.seats = Math.min(most, seats.valueAsNumber);
      config.minutes = minutes.valueAsNumber;
      config.bots = bots.checked;
      config.open = open.checked;
      setText(el('host-seats-val'), String(config.seats));
      setText(el('host-minutes-val'), String(config.minutes));
    };
    for (const input of [seats, minutes, bots, open]) input.addEventListener('input', sync, { signal });
    sync();
    el('host-form').addEventListener('submit', e => {
      e.preventDefault();
      try { localStorage.setItem('liquidated.host', JSON.stringify(config)); } catch { /* Only a convenience. */ }
      this.join({ create: { ...config } });
    }, { signal });
  }
}
