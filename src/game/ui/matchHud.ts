import type { FighterSnap, LobbyPlayer, MatchReward, RoomInfo, SnapshotMsg } from '../../net/protocol.ts';
import { itemOf, RARITY_COLORS, SLOT_NAME } from '../cosmetics/catalog.ts';
import { RESPAWN_TIME } from '../constants.ts';
import { viewportSize } from '../engine/mobile.ts';
import type { Frame } from '../engine/portrait.ts';
import type { Player } from '../entities/player.ts';
import { ARENAS } from '../maps/map.ts';
import { GUN_LADDER, MEDALS, MODES, MULTI_KILLS, STREAKS } from '../modes.ts';
import { MAX_LEVEL, tierOf, xpToNext } from '../persistence/progression.ts';
import type { WeaponId } from '../types.ts';
import { WEAPONS } from '../weapons/weapons.ts';
import { clock, copy, el, icon, make, ordinal, setText } from './dom.ts';
import type { Thumbnails } from './thumbs.ts';
import { gunImage } from './weaponCard.ts';

const ROWS = 12;
const FEED_LIFE = 5;

interface Row { f: FighterSnap; who?: LobbyPlayer; left?: boolean }

export interface KillInfo {
  killer?: LobbyPlayer;
  victim?: LobbyPlayer;
  weapon: WeaponId;
  headshot: boolean;
  medals: number;
  multi: number;
  streak: number;
  /** How the killer and the victim stand to you. */
  mine: boolean;
  died: boolean;
  friendlyKiller: boolean;
  friendlyVictim: boolean;
}

/** Everything on screen that only exists in a match with other people. */
export class MatchHud {
  private readonly root = el('hud');
  private readonly strip = { mine: el('mine-score'), theirs: el('theirs-score'), mineName: el('mine-name'), theirsName: el('theirs-name') };
  private readonly time = el('match-clock');
  private readonly goal = el('match-goal');
  private readonly ping = el('match-ping');
  private readonly alert = el('match-alert');
  private readonly call = el('streak-call');
  private readonly countdown = el('countdown');
  private readonly toggle = el<HTMLButtonElement>('board-toggle');
  private readonly board = el('board');
  private readonly title = el('board-title');
  private readonly detail = el('board-detail');
  private readonly next = el('board-next');
  private readonly rows = el<HTMLTableSectionElement>('board-rows');
  private readonly rewardPanel = el('reward');
  private readonly death = el('death');
  private readonly killerView = el('killer-view');
  private readonly respawnArc = el<SVGCircleElement>('respawn-arc');
  private readonly respawnTime = el('respawn-time');
  private readonly banner = el('kill-banner');
  private readonly multi = el('kill-multi');
  private readonly killName = el('kill-name');
  private readonly medalRow = el('kill-medals');
  private readonly feed = el('killfeed');
  private readonly boosts = el('boosts');
  private readonly invite = el('invite-card');
  private readonly boost: Record<'protect' | 'speed' | 'double' | 'rail', { node: HTMLElement; label: HTMLElement; bar: HTMLElement; max: number }>;
  private readonly standing: FighterSnap[] = [];
  private readonly people = new Map<number, LobbyPlayer>();
  /** The table at the final whistle. It stays put while people come and go. */
  private final: Row[] = [];
  private readonly thumbs: Thumbnails;
  private snap?: SnapshotMsg;
  private room?: RoomInfo;
  private self = -1;
  private phase = '';
  private tapped = false;
  private visible = false;
  private refresh = 0;
  private bannerTime = 0;
  private callTime = 0;
  private goTime = 0;
  private lastCue = '';
  private reward: MatchReward | null = null;
  private rewardTime = 0;
  /** Where the killer's portrait belongs, while there is one. */
  window: Frame | null = null;

  constructor(thumbs: Thumbnails, signal: AbortSignal) {
    this.thumbs = thumbs;
    for (let i = 0; i < ROWS; i++) {
      const row = this.rows.insertRow();
      for (let j = 0; j < 5; j++) row.insertCell();
      row.cells[0]!.append(make('i'), make('span'), make('em'));
    }
    this.toggle.addEventListener('click', () => { this.tapped = !this.tapped; }, { signal });
    const chip = (kind: string, symbol: string, max: number) => {
      const node = make('div', `boost ${kind} hidden`), label = make('span'), bar = make('i');
      node.append(icon(symbol), label, bar);
      this.boosts.append(node);
      return { node, label, bar, max };
    };
    this.boost = {
      protect: chip('protect', 'i-shield', 2), speed: chip('speed', 'i-bolt', 8), double: chip('double', 'i-star', 8), rail: chip('rail', 'i-gun', 3),
    };
    for (const id of ['invite-copy', 'pause-invite']) el(id).addEventListener('click', () => void this.share(), { signal });
  }

  get inviteLink(): string { return this.room ? `${location.origin}/?join=${this.room.code}` : ''; }
  private get canInvite(): boolean { return !!this.room && this.room.mode !== 'ranked'; }

  async share(): Promise<void> {
    if (!this.canInvite) return;
    const link = this.inviteLink;
    // Phones have a share sheet, which is where the friends are.
    if (navigator.maxTouchPoints > 0 && navigator.share) {
      try { await navigator.share({ title: 'LIQUIDATED', text: 'Join my match', url: link }); return; }
      catch (err) { if (err instanceof DOMException && err.name === 'AbortError') return; }
    }
    const ok = await copy(link);
    const label = el('invite-label');
    label.textContent = ok ? 'Link copied' : link.replace(/^https?:\/\//, '');
    this.notice(ok ? 'Invite link copied. Send it to a friend.' : link);
    setTimeout(() => { label.textContent = 'Copy invite link'; }, 2600);
  }

  /** Set by the owner to print a line in chat. */
  notice: (text: string) => void = () => {};

  joined(room: RoomInfo, self: number): void {
    this.room = room;
    this.self = self;
    this.people.clear();
    setText(el('invite-code'), room.code);
    setText(el('pause-code'), room.code);
    el('pause-invite').classList.toggle('hidden', !this.canInvite);
  }

  /** Names outlast their owners, for the table of a match somebody walked out of. */
  setRoster(players: readonly LobbyPlayer[]): void {
    for (const p of players) this.people.set(p.id, p);
    this.refresh = 0;
  }

  reset(): void {
    this.phase = '';
    this.snap = undefined;
    this.tapped = false;
    this.standing.length = 0;
    this.final = [];
    this.refresh = this.bannerTime = this.callTime = this.goTime = 0;
    this.lastCue = '';
    this.reward = null;
    this.root.classList.remove('results', 'dead');
    for (const node of [this.alert, this.call]) node.textContent = '';
    this.feed.replaceChildren();
    for (const b of Object.values(this.boost)) b.node.classList.add('hidden');
    for (const node of [this.banner, this.invite, this.countdown, this.rewardPanel]) node.classList.add('hidden');
    this.hideDeath();
    this.showBoard(false);
  }

  /** A new round in the same room keeps the roster and the room. */
  round(): void {
    this.reset();
  }

  private side(f: FighterSnap): 'you' | 'mine' | 'theirs' {
    if (f.id === this.self) return 'you';
    return this.snap && MODES[this.snap.mode].teams && f.team === this.snap.fighters[this.self]?.team ? 'mine' : 'theirs';
  }

  sync(snap: SnapshotMsg, player: Player, ping: number, dt: number): void {
    this.snap = snap;
    const mode = MODES[snap.mode], me = snap.fighters[this.self], results = snap.phase === 'results';
    if (this.phase !== snap.phase) {
      const from = this.phase;
      this.phase = snap.phase;
      this.tapped = false;
      this.refresh = 0;
      this.root.classList.toggle('results', results);
      if (snap.phase === 'live' && from === 'countdown') this.goTime = 0.8;
      if (results) {
        this.hideDeath();
        this.root.classList.remove('dead');
        const gone = from === 'live' && mode.seats === 2 ? this.standing.filter(f => !snap.fighters[f.id]!.active) : [];
        this.rank(snap);
        this.final = [...this.standing, ...gone].map(f => ({ f: { ...f }, who: this.people.get(f.id), left: gone.includes(f) }));
      }
      if (from === 'results') { this.reward = null; this.rewardPanel.classList.add('hidden'); }
    }
    this.rank(snap);
    this.scores(snap, me);
    const left = Math.ceil(snap.phaseTime);
    setText(this.time, snap.phase === 'live' ? clock(snap.phaseTime) : results ? '0:00' : '–:––');
    this.time.classList.toggle('urgent', snap.phase === 'live' && (left <= 10 || snap.overtime));
    setText(this.goal, snap.overtime ? 'Overtime' : snap.mode === 'gungame' ? 'Kill to swap guns' : mode.goal ? `First to ${mode.goal}` : mode.name);
    setText(this.ping, `${Math.round(ping)} ms`);
    setText(this.alert, snap.phase === 'warmup' && !this.canInvite ? 'Looking for an opponent. Spar with a bot meanwhile.'
      : snap.phase === 'live' && snap.overtime ? 'Next kill wins' : '');
    this.invite.classList.toggle('hidden', snap.phase !== 'warmup' || !this.canInvite);

    if (this.goTime > 0) this.goTime -= dt;
    const cue = snap.phase === 'countdown' ? String(Math.max(1, left)) : this.goTime > 0 ? 'GO' : '';
    if (cue !== this.lastCue) {
      this.lastCue = cue;
      this.countdown.textContent = cue;
      this.countdown.classList.toggle('hidden', !cue);
      if (cue) this.pop(this.countdown);
    }

    const self = snap.self, dead = !!me && !me.alive && !results;
    if (dead !== this.root.classList.contains('dead')) {
      this.root.classList.toggle('dead', dead);
      if (!dead) this.hideDeath();
    }
    if (dead) {
      const wait = me.respawn;
      setText(this.respawnTime, wait > 0 ? wait.toFixed(1) : '');
      this.respawnArc.style.strokeDashoffset = String(Math.min(1, Math.max(0, wait / RESPAWN_TIME)));
      if (this.window) this.measure(); // it is still springing into place
    }
    this.chip('protect', me?.alive ? me.spawnProtect : 0, 'Protected');
    this.chip('speed', self?.alive ? player.speedy : 0, 'Speed');
    this.chip('double', self?.alive ? player.double : 0, 'Double damage');
    const rail = self?.alive && player.stash && player.primary === 'rail' ? player.weapons.rail.mag + player.weapons.rail.reserve : 0;
    this.chip('rail', rail, 'Hyper-Rail', true);
  }

  private chip(kind: keyof MatchHud['boost'], value: number, name: string, whole = false): void {
    const { node, label, bar, max } = this.boost[kind], on = value > 0;
    if (on === node.classList.contains('hidden')) node.classList.toggle('hidden', !on);
    if (!on) return;
    setText(label, whole ? `${name} · ${value}` : `${name} ${value.toFixed(value < 3 ? 1 : 0)}`);
    bar.style.transform = `scaleX(${Math.min(1, value / max).toFixed(3)})`;
  }

  private rank(snap: SnapshotMsg): void {
    let n = 0;
    for (const f of snap.fighters) if (f.active) this.standing[n++] = f;
    this.standing.length = n;
    this.standing.sort((a, b) => b.score - a.score || a.deaths - b.deaths || a.id - b.id);
  }

  private scores(snap: SnapshotMsg, me?: FighterSnap): void {
    const { strip } = this, mode = MODES[snap.mode];
    if (mode.teams) {
      const gold = me?.team !== 'crimson';
      setText(strip.mine, String(gold ? snap.scoreEmerald : snap.scoreCrimson));
      setText(strip.theirs, String(gold ? snap.scoreCrimson : snap.scoreEmerald));
      setText(strip.mineName, 'Your team');
      setText(strip.theirsName, 'Enemy team');
      return;
    }
    const place = this.standing.findIndex(f => f.id === this.self), rival = this.standing[place === 0 ? 1 : 0];
    const ladder = snap.mode === 'gungame', show = (f?: FighterSnap) => String(f ? ladder ? Math.min(GUN_LADDER.length, f.score + 1) : f.score : 0);
    setText(strip.mine, show(me));
    setText(strip.theirs, show(rival));
    setText(strip.mineName, ladder ? `Gun ${show(me)} of ${GUN_LADDER.length}` : mode.seats === 2 ? 'You' : place < 0 ? 'You' : `You · ${ordinal(place + 1)}`);
    setText(strip.theirsName, rival ? this.people.get(rival.id)?.name ?? 'Opponent' : 'Nobody yet');
  }

  // --- Kills --------------------------------------------------------------

  kill(k: KillInfo): void {
    this.addFeed(k);
    const announced = STREAKS.find(([kills]) => kills === k.streak);
    if (announced && k.killer) {
      this.call.replaceChildren(make('b', k.mine || k.friendlyKiller ? 'mine' : 'theirs', k.mine ? 'You' : k.killer.name), `${k.mine ? ' are' : ' is'} ${announced[1]}`);
      this.callTime = 3;
      this.pop(this.call);
    }
    if (!k.mine) return;
    const bot = !!k.victim?.bot, medals = MEDALS.filter((_, i) => k.medals & 1 << i);
    const xp = bot ? 15 + (k.headshot ? 5 : 0) : 50 + (k.headshot ? 15 : 0) + medals.length * 10;
    const multi = MULTI_KILLS[Math.min(k.multi, MULTI_KILLS.length - 1)] ?? '';
    setText(this.multi, multi);
    this.killName.replaceChildren(k.victim?.name ?? 'Player', make('span', '', `+${xp} XP`));
    this.medalRow.replaceChildren(...medals.map(([id, name]) => {
      const node = make('span', `medal ${id}`);
      node.append(icon(`m-${id}`), name);
      return node;
    }));
    this.banner.className = `online${k.multi > 1 ? ` multi-${Math.min(5, k.multi)}` : ''}`;
    this.bannerTime = 1.7 + medals.length * 0.15;
    this.pop(this.banner);
  }

  private pop(node: HTMLElement): void {
    node.classList.remove('pop');
    void node.offsetWidth;
    node.classList.add('pop');
  }

  private addFeed(k: KillInfo): void {
    const row = make('div', `feed-item${k.mine ? ' made' : k.died ? ' lost' : ''}`), gun = new Image();
    gun.src = gunImage(k.weapon);
    gun.alt = WEAPONS[k.weapon].name;
    const who = (p: LobbyPlayer | undefined, friendly: boolean) => make('b', friendly ? 'mine' : 'theirs', p?.name ?? 'Player');
    row.append(who(k.killer, k.mine || k.friendlyKiller), gun);
    if (k.headshot) row.append(icon('m-head', 'icon headshot'));
    row.append(who(k.victim, k.died || k.friendlyVictim));
    row.dataset.life = String(FEED_LIFE);
    this.feed.prepend(row);
    while (this.feed.childElementCount > 5) this.feed.lastElementChild!.remove();
  }

  /** You went down. `health` is what they had left. */
  died(killer: LobbyPlayer | undefined, weapon: WeaponId, headshot: boolean, health: number, metres: number): void {
    const own = !killer || killer.id === this.self;
    setText(el('killer-how'), own ? 'You fell' : headshot ? 'Headshot by' : 'Eliminated by');
    setText(el('killer-name'), own ? '' : killer.name);
    setText(el('killer-meta'), own ? '' : `${killer.bot ? 'Bot' : `Level ${killer.level}`} · ${Math.round(metres)} m`);
    el<HTMLImageElement>('killer-gun-img').src = gunImage(weapon);
    setText(el('killer-gun-name'), WEAPONS[weapon].name);
    el('killer-gun').classList.toggle('hidden', own);
    el('killer-hp').style.width = `${Math.max(2, Math.min(100, health))}%`;
    el('killer-hp').parentElement!.dataset.hp = own ? '' : `${Math.max(1, Math.round(health))} HP left`;
    this.death.classList.toggle('alone', own);
    this.death.classList.remove('hidden');
    this.pop(this.death);
    this.measure();
  }

  private measure(): void {
    const r = this.killerView.getBoundingClientRect(), base = el('game').getBoundingClientRect();
    const { scale } = viewportSize();
    this.window = r.width ? {
      x: (r.left - base.left) * scale, y: (r.top - base.top) * scale, w: r.width * scale, h: r.height * scale,
    } : null;
  }

  private hideDeath(): void {
    this.death.classList.add('hidden');
    this.window = null;
  }

  // --- Board and results ----------------------------------------------------

  private showBoard(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    this.board.classList.toggle('hidden', !on);
    this.toggle.setAttribute('aria-expanded', String(on));
    this.toggle.textContent = on ? 'Close' : 'Scores';
    this.refresh = 0;
  }

  setReward(reward: MatchReward): void {
    this.reward = reward;
    this.rewardTime = 0;
    const parts = el('reward-parts');
    parts.replaceChildren(...reward.parts.map(([label, xp]) => {
      const li = make('li');
      li.append(make('span', '', label), make('b', '', `+${xp}`));
      return li;
    }));
    const extra = el('reward-extra');
    extra.replaceChildren();
    if (reward.ranked) {
      const { before, after } = reward.ranked, tier = tierOf(after), row = make('div', 'reward-ranked');
      row.style.setProperty('--tier', `#${tier.color.toString(16).padStart(6, '0')}`);
      row.append(make('span', '', tier.name), make('b', '', String(after)), make('i', after >= before ? 'up' : 'down', `${after >= before ? '+' : '−'}${Math.abs(after - before)}`));
      extra.append(row);
    }
    for (const id of reward.items) {
      const item = itemOf(id);
      if (!item) continue;
      const row = make('div', 'reward-item'), pic = make('canvas'), text = make('span');
      row.style.setProperty('--rarity', `#${RARITY_COLORS[item.rarity].toString(16).padStart(6, '0')}`);
      text.append(make('small', '', `Unlocked · ${SLOT_NAME[item.slot]}`), make('b', '', item.name));
      row.append(pic, text);
      this.thumbs.paint(pic, item);
      extra.append(row);
    }
    if (!reward.items.length) for (const c of reward.challenges) {
      const row = make('div', `reward-challenge${c.progress >= c.goal ? ' done' : ''}`);
      row.append(make('span', '', c.text), make('b', '', c.progress >= c.goal ? 'Done' : `${c.progress}/${c.goal}`));
      extra.append(row);
    }
    if (this.phase === 'results') this.rewardPanel.classList.remove('hidden');
  }

  private stepReward(dt: number): void {
    const { reward } = this;
    if (!reward) return;
    this.rewardPanel.classList.remove('hidden');
    if (this.rewardTime > 1.6) return;
    this.rewardTime += dt;
    const t = Math.min(1, Math.max(0, this.rewardTime - 0.25) / 1.1), ease = 1 - (1 - t) ** 3;
    setText(el('reward-xp'), String(Math.round(reward.xp * ease)));
    // Walk through each level on the way up.
    let { level, xp } = reward.before, gain = reward.xp * ease;
    while (level < MAX_LEVEL && xp + gain >= xpToNext(level)) { gain -= xpToNext(level) - xp; xp = 0; level++; }
    xp += gain;
    const top = level >= MAX_LEVEL;
    setText(el('reward-level'), String(level));
    setText(el('reward-next'), top ? 'Max' : String(level + 1));
    el('reward-bar').style.width = `${top ? 100 : 100 * xp / xpToNext(level)}%`;
    this.rewardPanel.classList.toggle('levelled', level > reward.before.level);
  }

  private headline(snap: SnapshotMsg): string {
    const mode = MODES[snap.mode], me = snap.fighters[this.self];
    if (snap.phase !== 'results') return mode.name;
    if (mode.teams) {
      const gold = me?.team !== 'crimson', mine = gold ? snap.scoreEmerald : snap.scoreCrimson, theirs = gold ? snap.scoreCrimson : snap.scoreEmerald;
      return mine === theirs ? 'Draw' : mine > theirs ? 'Victory' : 'Defeat';
    }
    const here = this.final.filter(r => !r.left), [first, second] = here, place = here.findIndex(r => r.f.id === this.self);
    if (first && second && first.f.score === second.f.score && place < 2) return 'Draw';
    return place === 0 ? 'Victory' : mode.seats === 2 ? 'Defeat' : `${ordinal(place + 1)} place`;
  }

  update(dt: number, held: boolean): void {
    for (const row of [...this.feed.children] as HTMLElement[]) {
      const life = Number(row.dataset.life) - dt;
      if (life <= 0) row.remove();
      else { row.dataset.life = String(life); if (life < 0.4) row.classList.add('old'); }
    }
    if (this.bannerTime > 0 && (this.bannerTime -= dt) <= 0) this.banner.classList.add('hidden');
    if (this.callTime > 0 && (this.callTime -= dt) <= 0) this.call.replaceChildren();
    const { snap } = this;
    if (!snap) return;
    const results = snap.phase === 'results';
    this.showBoard(held || this.tapped || results);
    if (results) this.stepReward(dt);
    if (!this.visible || (this.refresh -= dt) > 0) return;
    this.refresh = 0.25;
    const mode = MODES[snap.mode], title = this.headline(snap);
    setText(this.title, title);
    this.board.dataset.outcome = !results ? '' : title === 'Victory' ? 'won' : title === 'Defeat' ? 'lost' : 'even';
    const quitter = this.final.find(r => r.left);
    setText(this.detail, results ? `${quitter ? `${quitter.who?.name ?? 'Your opponent'} left · ` : ''}${mode.name} · ${ARENAS[snap.arena]}`
      : `${ARENAS[snap.arena]} · ${snap.humans} playing`);
    setText(this.next, results ? `Next match in ${Math.max(0, Math.ceil(snap.phaseTime))}` : this.canInvite && this.room ? `Code ${this.room.code}` : '');
    setText(el('board-score-key'), snap.mode === 'gungame' ? 'Gun' : 'Score');
    const table: Row[] = results ? this.final : this.standing.map(f => ({ f, who: this.people.get(f.id) }));
    const order = mode.teams ? [...table.filter(r => this.side(r.f) !== 'theirs'), ...table.filter(r => this.side(r.f) === 'theirs')] : table;
    let last = '';
    for (let i = 0; i < ROWS; i++) {
      const entry = order[i], row = this.rows.rows[i]!;
      row.hidden = !entry;
      if (!entry) continue;
      const { f, who, left } = entry, side = this.side(f), group = side === 'you' ? 'mine' : side, cells = row.cells, name = cells[0]!.children;
      const cls = `${side}${mode.teams && last && last !== group ? ' split' : ''}${f.connected && !left ? '' : ' away'}`;
      if (row.className !== cls) row.className = cls;
      last = group;
      setText(name[0]!, mode.teams ? '' : String(i + 1));
      setText(name[1]!, who?.name ?? `Player ${f.id + 1}`);
      setText(name[2]!, left ? 'Left' : who?.bot ? 'Bot' : !f.connected ? 'Reconnecting' : who ? `Lv ${who.level}` : '');
      name[2]!.className = who?.bot ? 'bot' : '';
      setText(cells[1]!, String(snap.mode === 'gungame' ? Math.min(GUN_LADDER.length, f.score + 1) : f.score));
      setText(cells[2]!, String(f.kills));
      setText(cells[3]!, String(f.deaths));
      setText(cells[4]!, String(f.headshots));
    }
  }
}
