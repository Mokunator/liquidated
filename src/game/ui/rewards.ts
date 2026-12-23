import { CATALOG, dayNumber, SLOT_NAME, type Item, type Slot } from '../cosmetics/catalog.ts';
import type { Account } from '../persistence/account.ts';
import { MAX_LEVEL, rankForLevel, xpToNext } from '../persistence/progression.ts';
import { count, el, make, setText } from './dom.ts';
import { itemTile, rarityHex, setTile } from './itemTile.ts';
import type { LobbyScene } from './lobby.ts';
import type { Thumbnails } from './thumbs.ts';

const TRACK = CATALOG.filter(i => i.source === 'level').sort((a, b) => a.level - b.level);

/** Level, daily challenges and what each level gives you. */
export class RewardsScreen {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly thumbs: Thumbnails;
  private readonly nodes: { item: Item; node: HTMLElement; stop: HTMLElement }[] = [];
  private readonly track = el('reward-track');
  private readonly card = el('reward-card');
  private picked: Item | null = null;

  constructor(account: Account, lobby: LobbyScene, thumbs: Thumbnails) {
    this.account = account;
    this.lobby = lobby;
    this.thumbs = thumbs;
  }

  get next(): Item | undefined {
    const level = this.account.profile?.stats.level ?? 1;
    return TRACK.find(i => i.level > level);
  }

  /** The level card and challenges appear on two screens. */
  refresh(): void {
    const { profile } = this.account;
    if (!profile) return;
    const { level, xp } = profile.stats, max = level >= MAX_LEVEL, need = xpToNext(level), next = this.next;
    const line = max ? 'Highest level' : `${count(xp)} / ${count(need)} XP`, width = `${max ? 100 : Math.min(100, 100 * xp / need)}%`;
    const rank = rankForLevel(level).toLowerCase().replace(/^./, c => c.toUpperCase());
    for (const id of ['rank-level', 'reward-page-level', 'profile-level', 'pill-level']) setText(el(id), String(level));
    for (const id of ['rank-name', 'reward-page-rank']) setText(el(id), rank);
    for (const id of ['xp-label', 'reward-page-xp']) setText(el(id), line);
    for (const id of ['xp-bar', 'reward-page-bar']) el(id).style.width = width;
    const preview = el<HTMLCanvasElement>('next-reward');
    preview.classList.toggle('hidden', !next);
    setText(el('next-line'), next ? `Level ${next.level}: ${next.name}` : 'Every level reward is yours');
    if (next && preview.dataset.item !== next.id) {
      preview.dataset.item = next.id;
      this.thumbs.paint(preview, next);
    }
    for (const box of document.querySelectorAll<HTMLElement>('[data-challenges]')) {
      box.replaceChildren(...profile.challenges.map(c => {
        const done = c.progress >= c.goal, row = make('div', `challenge${done ? ' done' : ''}`), track = make('span', 'progress-track'), fill = make('i');
        fill.style.width = `${Math.min(100, 100 * c.progress / c.goal)}%`;
        track.append(fill);
        row.append(make('span', '', c.text), make('b', '', done ? `+${c.xp} XP` : `${c.progress}/${c.goal}`), track);
        return row;
      }));
    }
    const left = (dayNumber() + 1) * 86_400_000 - Date.now(), h = Math.floor(left / 3_600_000);
    for (const node of document.querySelectorAll('[data-reset]')) setText(node, h ? `New in ${h}h` : `New in ${Math.ceil(left / 60_000)}m`);
    this.sync();
  }

  enter(): void {
    if (!this.nodes.length) {
      const row = make('div', 'track-row');
      for (const item of TRACK) {
        const stop = make('div', 'track-stop'), node = itemTile(item, this.thumbs, { label: '' }, () => this.pick(item));
        stop.append(node, make('span', 'track-level', String(item.level)));
        this.nodes.push({ item, node, stop });
        row.append(stop);
      }
      this.track.append(row);
    }
    this.sync();
    this.pick(this.next ?? TRACK.at(-1)!);
    this.nodes.find(n => n.item === this.picked)?.stop.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  private sync(): void {
    const level = this.account.profile?.stats.level ?? 1;
    this.nodes.forEach(({ item, node, stop }, i) => {
      const got = this.account.owns(item.id), from = this.nodes[i - 1]?.item.level ?? 1;
      stop.classList.toggle('got', item.level <= level);
      stop.style.setProperty('--fill', String(Math.min(1, Math.max(0, (level - from) / Math.max(1, item.level - from)))));
      setTile(node, { on: item === this.picked, locked: !got, label: got ? 'Unlocked' : `Level ${item.level}` });
    });
  }

  private pick(item: Item): void {
    this.picked = item;
    const look = structuredClone(this.account.outfit), { primary } = this.account;
    if (item.slot === 'skin') look.skins[primary] = item.id;
    else look[item.slot as Slot] = item.id;
    this.lobby.dress(look, primary);
    this.lobby.focus(item.slot);
    if (item.slot === 'skin') this.lobby.inspect(primary, item.id);
    if (item.slot === 'effect') this.lobby.play(item.id);
    const { card } = this, got = this.account.owns(item.id);
    card.style.setProperty('--rarity', rarityHex(item));
    card.replaceChildren(make('small', 'tag', `${item.rarity} · ${SLOT_NAME[item.slot]}`), make('h3', '', item.name), make('p', 'blurb', item.blurb),
      make('p', got ? 'card-lock got' : 'card-lock', got ? 'Unlocked. Find it in your Locker.' : `Free at level ${item.level}`));
    this.sync();
  }
}
