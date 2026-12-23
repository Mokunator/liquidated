import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { PROTOCOL_VERSION, type RoomInfo, type ServerMsg } from '../src/net/protocol.ts';
import { startServer, TestAgent, until } from './arenaFixture.ts';

const port = 18791;
const server = await startServer(port);
const agents: TestAgent[] = [];
const agent = (name: string) => { const a = new TestAgent(port, name); agents.push(a); return a; };

class Camera {
  readonly socket = new WebSocket(`ws://127.0.0.1:${port}/arena`);
  room?: RoomInfo;
  snaps = 0;
  self = true;
  error = '';
  constructor() {
    this.socket.binaryType = 'arraybuffer';
    this.socket.onmessage = ({ data }) => {
      if (typeof data === 'string') {
        const msg = JSON.parse(data) as ServerMsg;
        if (msg.type === 'welcome') this.socket.send(JSON.stringify({ type: 'watch', version: PROTOCOL_VERSION }));
        if (msg.type === 'joined') this.room = msg.room;
        if (msg.type === 'error') this.error = msg.message;
        return;
      }
      const view = new DataView(data as ArrayBuffer);
      if (view.getUint8(0) !== 2) return;
      this.snaps++;
      this.self = !!(view.getUint8(28) & 4);
    };
  }
  close(): void { this.socket.close(); }
}

try {
  const cam = new Camera();
  await until(() => !!cam.room || !!cam.error, 'stream camera joined');
  assert.equal(cam.error, '');
  await until(() => cam.snaps > 3, 'bot stream frames');
  assert.equal(cam.self, false, 'spectators never receive a player state');
  assert.equal(cam.room!.humans, 0);
  assert.ok(cam.room!.bots >= 2, 'the empty stream room is filled with bots');
  const lobby = agent('Liv');
  await lobby.lobby();
  assert.ok(!lobby.rooms.some(r => r.code === cam.room!.code), 'the stream room stays off the lobby browser');
  const blocked = agent('Nia');
  await blocked.join({ code: cam.room!.code });
  assert.match(blocked.error, /ended/);
  const before = cam.snaps;
  cam.socket.send(new Uint8Array([1, 0, 0, 0]));
  await wait(250);
  assert.ok(cam.snaps > before, 'a spectator packet cannot stall the camera');

  const kim = agent('Kim');
  await kim.join({ quick: 'tdm' });
  await until(() => cam.room?.code === kim.room!.code, 'camera follows the live match', 4000);
  assert.ok(cam.room!.humans >= 1);
  cam.close();
  console.log('Stream: spectator camera, bot fallback, live switch and seat lock passed.');
} finally {
  await Promise.allSettled(agents.map(a => a.close()));
  await server.stop();
}
