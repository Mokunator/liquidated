import { createServer, connect } from 'node:net';
import { WebSocket } from '../server/node_modules/ws/wrapper.mjs';
import { decodeBinaryMessage, encodePing } from '../src/net/binary.ts';

const DELAY_MS = 40;
const PROXY_PORT = 18080;

function delayPipe(a: NodeJS.ReadableStream & { write: (c: Buffer) => void }, b: { write: (c: Buffer) => void }): void {
  a.on('data', (chunk: Buffer) => {
    setTimeout(() => b.write(chunk), DELAY_MS);
  });
}

const proxy = createServer((client) => {
  const upstream = connect(8080, '127.0.0.1');
  delayPipe(client, upstream);
  delayPipe(upstream, client);
  client.on('close', () => upstream.end());
  upstream.on('close', () => client.end());
});

await new Promise<void>((resolve) => proxy.listen(PROXY_PORT, '127.0.0.1', () => resolve()));

const rtts: number[] = [];
await new Promise<void>((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PROXY_PORT}`);
  ws.binaryType = 'arraybuffer';
  const timer = setTimeout(() => reject(new Error('ping timeout')), 4000);
  ws.on('open', () => {
    const send = () => ws.send(encodePing(performance.now()));
    send();
    setTimeout(send, 200);
    setTimeout(send, 400);
  });
  ws.on('message', (data) => {
    if (typeof data === 'string') return;
    const decoded = decodeBinaryMessage(data as ArrayBuffer);
    if (decoded?.kind !== 'pong') return;
    rtts.push(performance.now() - decoded.clientTime);
    if (rtts.length >= 3) {
      clearTimeout(timer);
      ws.close();
      resolve();
    }
  });
  ws.on('error', reject);
});

proxy.close();
const avg = rtts.reduce((a, b) => a + b, 0) / rtts.length;
if (avg < DELAY_MS * 1.5) throw new Error(`expected delayed RTT around ${DELAY_MS * 2}ms, got ${avg.toFixed(1)}`);
console.log('ws-delay-test ok', { rtts: rtts.map((n) => Math.round(n)), avg: Math.round(avg), delayMs: DELAY_MS });
process.exit(0);
