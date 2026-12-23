import type { ChatChannel, ChatLine } from '../../net/protocol.ts';
import { make } from './dom.ts';

const KEEP = 60, FADE_MS = 9000;
const muted = new Set<string>(((): string[] => {
  try { return JSON.parse(localStorage.getItem('liquidated.muted') ?? '[]'); }
  catch { return []; }
})());

/** Kept on this device. Nobody is told that they were muted. */
export function toggleMute(name: string, on = !muted.has(name.toLowerCase())): boolean {
  const key = name.toLowerCase();
  if (on) muted.add(key); else muted.delete(key);
  try { localStorage.setItem('liquidated.muted', JSON.stringify([...muted].slice(-200))); }
  catch { /* Still muted until the page closes. */ }
  return on;
}
export const isMuted = (name: string): boolean => muted.has(name.toLowerCase());

export type Side = 'mine' | 'theirs' | 'you' | '';

/** One chat box, used in the lobby and in matches. Lines are always set as
 * text, never markup, whatever a server or player might send. */
export class Chat {
  private readonly lines: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly input: HTMLInputElement;
  private readonly to: HTMLElement | null;
  private readonly send: (channel: ChatChannel, text: string) => void;
  /** Match chat hides its box between messages, and its lines after a while. */
  private readonly brief: boolean;
  private channel: ChatChannel;
  typing = false;
  onTyping: (typing: boolean) => void = () => {};

  constructor(root: HTMLElement, channel: ChatChannel, send: (channel: ChatChannel, text: string) => void, signal: AbortSignal) {
    this.lines = root.querySelector('.chat-lines')!;
    this.form = root.querySelector('.chat-form')!;
    this.input = root.querySelector('input')!;
    this.to = root.querySelector('.chat-to');
    this.channel = channel;
    this.brief = channel !== 'lobby';
    this.send = send;
    this.form.addEventListener('submit', e => {
      e.preventDefault();
      this.submit();
    }, { signal });
    this.input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { this.input.value = ''; this.close(); }
    }, { signal });
    this.input.addEventListener('keyup', e => e.stopPropagation(), { signal });
    this.input.addEventListener('focus', () => { this.typing = true; this.onTyping(true); }, { signal });
    this.input.addEventListener('blur', () => { this.typing = false; this.onTyping(false); if (this.brief) this.close(); }, { signal });
    this.lines.addEventListener('click', e => {
      const name = (e.target as HTMLElement).dataset.name;
      if (name) this.notice(toggleMute(name) ? `Muted ${name}. Click the name again to undo.` : `${name} is no longer muted.`);
    }, { signal });
  }

  private submit(): void {
    const text = this.input.value.trim(), command = /^\/(mute|unmute)\s+(\S+)/i.exec(text);
    this.input.value = '';
    if (command) {
      const on = toggleMute(command[2]!, command[1]!.toLowerCase() === 'mute');
      this.notice(on ? `Muted ${command[2]}.` : `${command[2]} is no longer muted.`);
    } else if (text) this.send(this.channel, text);
    if (this.brief) this.close();
  }

  open(channel: ChatChannel): void {
    this.channel = channel;
    if (this.to) this.to.textContent = channel === 'team' ? 'Team' : 'All';
    this.form.dataset.channel = channel;
    this.form.classList.remove('hidden');
    this.input.focus({ preventScroll: true });
  }

  close(): void {
    if (this.brief) this.form.classList.add('hidden');
    if (document.activeElement === this.input) this.input.blur();
  }

  clear(): void { this.lines.replaceChildren(); this.input.value = ''; this.close(); }

  add(line: ChatLine, side: Side = ''): void {
    if (isMuted(line.from) && side !== 'you') return;
    const row = make('p', side), name = make('button', '', line.from);
    name.type = 'button';
    name.tabIndex = -1;
    if (side !== 'you') name.dataset.name = line.from;
    if (line.channel === 'team') row.append(make('i', '', 'Team'));
    row.append(name, make('span', '', line.text));
    this.push(row);
  }

  notice(text: string): void { this.push(make('p', 'notice', text)); }

  private push(row: HTMLElement): void {
    const { lines } = this, pinned = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40;
    lines.append(row);
    while (lines.childElementCount > KEEP) lines.firstElementChild!.remove();
    if (pinned) lines.scrollTop = lines.scrollHeight;
    if (this.brief) setTimeout(() => row.classList.add('old'), FADE_MS);
  }
}
