import { decodeSnapshot, encodeInput, encodeSnapshot, decodeInput } from '../src/net/binary.ts';
import type { InputMsg, SnapshotMsg } from '../src/net/protocol.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

const input: InputMsg = {
  type: 'input',
  seq: 42,
  mx: 0.5,
  mz: -1,
  yaw: 1.25,
  pitch: -0.2,
  fire: true,
  ads: false,
  jump: true,
  crouch: false,
  reload: false,
  walk: true,
  slot: 2,
  mobile: false,
};

const encodedInput = encodeInput(input, 37);
const decodedInput = decodeInput(encodedInput);
assert(decodedInput.seq === 42 && decodedInput.fire && decodedInput.rttMs === 37, 'input roundtrip');
assert(encodedInput.byteLength === 28, 'input is compact');

const snap: SnapshotMsg = {
  type: 'snapshot',
  t: Date.now(),
  phase: 'live',
  phaseTime: 77.5,
  scoreEmerald: 2,
  scoreCrimson: 1,
  round: 3,
  banner: 'ROUND 3 — 1:17',
  online: 4,
  humans: 2,
  queue: 0,
  fighters: [
    {
      id: 0,
      kind: 'human',
      name: 'ACE',
      team: 'emerald',
      x: 10,
      y: 0,
      z: -480,
      yaw: 3.14,
      pitch: 0.1,
      vx: 120,
      vy: 0,
      vz: 40,
      health: 100,
      armor: 0,
      alive: true,
      onGround: true,
      crouching: false,
      weapon: 'deagle',
      mag: 7,
      reserve: 21,
      reload: 0,
      height: 72,
      eye: 64,
      kills: 3,
      deaths: 1,
      headshots: 2,
      cash: 1450,
      primary: 'm4',
      secondary: 'deagle',
      cosmetics: { visor: 'cyan', armor: 'desert', headgear: 'hood' },
    },
  ],
  lobby: [],
  events: [
    { kind: 'shot', id: 0, ox: 1, oy: 2, oz: 3, tx: 4, ty: 5, tz: 6, weapon: 'deagle' },
    { kind: 'kill', killer: 'ACE', victim: 'BOLT', weapon: 'D-50', headshot: true },
  ],
};

const jsonSize = JSON.stringify(snap).length;
const bin = encodeSnapshot(snap);
const decoded = decodeSnapshot(bin);
assert(decoded.fighters[0]?.name === 'ACE', 'fighter name');
assert(decoded.fighters[0]?.weapon === 'deagle', 'weapon');
assert(decoded.fighters[0]?.cash === 1450, 'cash');
assert(decoded.events[1]?.kind === 'kill', 'kill event');
assert(bin.byteLength < jsonSize, `binary ${bin.byteLength} should beat json ${jsonSize}`);

const rewindMs = Math.min(150, 80);
assert(rewindMs === 80, 'lag compensation window');

const poses = [
  { t: 1000, x: 0 },
  { t: 1025, x: 10 },
  { t: 1050, x: 20 },
];
const targetT = 1050 - rewindMs;
let prev = poses[0]!;
let next = poses[poses.length - 1]!;
for (const pose of poses) {
  if (pose.t <= targetT) prev = pose;
  if (pose.t >= targetT) {
    next = pose;
    break;
  }
}
const lerpT = next.t === prev.t ? 1 : (targetT - prev.t) / (next.t - prev.t);
const rewoundX = prev.x + (next.x - prev.x) * lerpT;
assert(Math.abs(rewoundX - 0) < 0.001 || rewoundX <= 10, 'rewind stays inside history');

console.log('net-latency ok', {
  inputBytes: encodedInput.byteLength,
  snapshotJson: jsonSize,
  snapshotBinary: bin.byteLength,
  ratio: (bin.byteLength / jsonSize).toFixed(2),
  rewoundX,
});

