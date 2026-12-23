import { BOARDS, type Account, type BoardId } from '../persistence/account.ts';
import { seasonName, seasonOf, tierOf } from '../persistence/progression.ts';
import { count, el, make, setText } from './dom.ts';

const NAMES: Record<BoardId, { tab: string; title: string; unit: string; copy: () => string }> = {
  weekly: { tab: 'This week', title: 'This week', unit: 'XP', copy: () => 'Most XP from matches since Monday. Starts over every week.' },
  ranked: { tab: 'Ranked 1v1', title: 'Ranked 1v1', unit: '', copy: () => `${seasonName(seasonOf())} season. Ratings settle halfway back to 1,000 when a new one starts.` },
  gauntlet: { tab: 'Gauntlet', title: 'The Gauntlet', unit: '', copy: () => 'Best solo run per player. Just for bragging: these scores earn nothing else.' },
};

export class Leaderboards {
  private readonly account: Account;
  private readonly list = el('leaderboard-list');
  private readonly tabs = new Map<BoardId, HTMLButtonElement>();
  private board: BoardId = 'weekly';

  constructor(account: Account, signal: AbortSignal) {
    this.account = account;
    for (const id of BOARDS) {
      const node = make('button', '', NAMES[id].tab);
      node.type = 'button';
      node.setAttribute('role', 'tab');
      node.addEventListener('click', () => void this.show(id), { signal });
      this.tabs.set(id, node);
      el('board-tabs').append(node);
    }
  }

  async show(id = this.board): Promise<void> {
    this.board = id;
    for (const [key, node] of this.tabs) { node.classList.toggle('on', key === id); node.setAttribute('aria-selected', String(key === id)); }
    setText(el('board-heading'), NAMES[id].title);
    setText(el('board-copy'), NAMES[id].copy());
    this.draw();
    await this.account.board(id);
    if (this.board === id) this.draw(true);
  }

  private draw(loaded = false): void {
    const { board, account } = this, rows = account.boards[board], me = account.profile?.callsign;
    if (!rows?.length) {
      this.list.replaceChildren(make('p', 'note', !rows ? loaded ? 'Could not load this board. Check your connection.' : 'Loading…'
        : board === 'ranked' ? 'Nobody has finished a ranked match this season. First place is open.' : 'Nobody here yet. First place is open.'));
      return;
    }
    this.list.replaceChildren(...rows.map((row, i) => {
      const node = make('div', `board-row${row.callsign === me ? ' self' : ''}${i < 3 ? ` top-${i + 1}` : ''}`), score = make('b', '', count(row.value));
      if (NAMES[board].unit) score.append(make('small', '', ` ${NAMES[board].unit}`));
      const name = make('span', '', row.callsign), detail = make('small', '', row.detail ?? '');
      if (board === 'ranked') {
        const tier = tierOf(row.value);
        detail.prepend(make('i', 'tier', tier.name));
        detail.style.setProperty('--tier', `#${tier.color.toString(16).padStart(6, '0')}`);
      }
      node.append(make('i', '', String(i + 1)), name, detail, score);
      return node;
    }));
  }
}
