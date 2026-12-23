import { requestTicket } from './client.ts';
import { PROTOCOL_VERSION, type ChatLine, type ClientMsg, type RoomInfo, type ServerMsg } from './protocol.ts';
import { wsUrl } from './wallet.ts';

export interface LobbyListener {
  lobby(online: number, rooms: RoomInfo[]): void;
  chat(line: ChatLine): void;
  notice(message: string): void;
  /** The connection opened or dropped. History is sent again after every open. */
  live(on: boolean): void;
}

/** Who is online, which matches are open, and lobby chat. Runs only while the
 * menus are on screen, and keeps trying quietly when the server is away. */
export class LobbyFeed {
  private readonly listener: LobbyListener;
  private socket?: WebSocket;
  private abort?: AbortController;
  private timer = 0;
  private attempts = 0;
  private token = '';
  private wanted = false;

  constructor(listener: LobbyListener) { this.listener = listener; }

  open(token: string): void {
    if (this.wanted && token === this.token) return;
    this.close();
    this.token = token;
    this.wanted = true;
    this.attempts = 0;
    this.connect();
  }

  private connect(): void {
    if (!this.wanted) return;
    let ws: WebSocket;
    try { ws = this.socket = new WebSocket(`${wsUrl()}/arena`); }
    catch { return; }
    ws.onmessage = ({ data }) => {
      if (this.socket !== ws || typeof data !== 'string') return;
      const msg = JSON.parse(data) as ServerMsg;
      switch (msg.type) {
        case 'welcome': void this.enter(ws, msg.region, msg.version); break;
        case 'lobby': this.listener.lobby(msg.online, msg.rooms); break;
        case 'chat': this.listener.chat(msg); break;
        case 'notice': this.listener.notice(msg.message); break;
        case 'error': this.wanted = false; break;
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = undefined;
      this.listener.live(false);
      if (this.wanted) this.timer = window.setTimeout(() => this.connect(), Math.min(15_000, 1200 * 1.7 ** this.attempts++));
    };
  }

  private async enter(ws: WebSocket, region: string, version: number): Promise<void> {
    if (version !== PROTOCOL_VERSION) return;
    const abort = this.abort = new AbortController();
    // Reading needs no account. Talking does.
    const ticket = this.token ? await requestTicket(this.token, region, abort.signal).catch(() => undefined) : undefined;
    if (this.socket !== ws || ws.readyState !== WebSocket.OPEN) return;
    this.attempts = 0;
    this.listener.live(true);
    ws.send(JSON.stringify({ type: 'lobby', version: PROTOCOL_VERSION, ticket } satisfies ClientMsg));
  }

  say(text: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'chat', channel: 'lobby', text } satisfies ClientMsg));
  }

  close(): void {
    this.wanted = false;
    window.clearTimeout(this.timer);
    this.abort?.abort();
    const ws = this.socket;
    this.socket = undefined;
    if (!ws) return;
    ws.onmessage = ws.onclose = null;
    ws.close();
  }
}
