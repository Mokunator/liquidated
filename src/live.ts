import * as THREE from 'three';
import { GameAudio } from './game/audio/audio.ts';
import { Effects } from './game/engine/effects.ts';
import { KillEffects } from './game/engine/killEffects.ts';
import { makeRayHit, raycastWorld } from './game/engine/collision.ts';
import { RemoteAgents } from './game/engine/remoteAgents.ts';
import { Renderer } from './game/engine/renderer.ts';
import { applyViewportCss, watchViewport } from './game/engine/mobile.ts';
import { Pickups } from './game/engine/pickups.ts';
import { createArena, type Arena, type ArenaId } from './game/maps/map.ts';
import { buildScenery } from './game/maps/scenery.ts';
import { ARENAS } from './game/maps/arenas.ts';
import { MODES } from './game/modes.ts';
import {
  BIN_EVENT, BIN_PONG, BIN_SNAPSHOT, decodeEvent, decodePingTime, decodeServerTime, encodePing,
} from './net/binary.ts';
import {
  emptyEvent, PROTOCOL_VERSION, type CombatEvent, type LobbyPlayer, type RoomInfo, type ServerMsg, type SnapshotMsg,
} from './net/protocol.ts';
import { SnapshotBuffer } from './net/snapshots.ts';
import { wsUrl } from './net/wallet.ts';

const FOLLOW_MS = 7000;
const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) throw new Error('Missing #game canvas');

const lifetime = new AbortController();
const renderer = new Renderer(canvas);
const agents = new RemoteAgents(renderer.scene);
const effects = new Effects();
const kills = new KillEffects();
const pickups = new Pickups(renderer.scene);
const audio = new GameAudio();
const frames = new SnapshotBuffer();
const ray = makeRayHit();
const look = new THREE.Vector3();
renderer.scene.add(effects.group, kills.group);
applyViewportCss();
watchViewport(() => renderer.resize(), lifetime.signal);

const ui = {
  mode: document.getElementById('stream-mode')!,
  gold: document.getElementById('stream-gold')!,
  red: document.getElementById('stream-red')!,
  clock: document.getElementById('stream-clock')!,
  follow: document.getElementById('stream-follow')!,
  map: document.getElementById('stream-map')!,
  feed: document.getElementById('stream-feed')!,
  boot: document.getElementById('boot')!,
};

let socket: WebSocket | undefined;
let room: RoomInfo | null = null;
let roster: LobbyPlayer[] = [];
let arena: Arena | undefined;
let follow = -1;
let followUntil = 0;
let last = performance.now();
let phase = '';

function who(id: number): LobbyPlayer | undefined {
  return roster.find(p => p.id === id);
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function note(text: string): void {
  const line = document.createElement('p');
  line.textContent = text;
  ui.feed.prepend(line);
  while (ui.feed.childElementCount > 5) ui.feed.lastElementChild?.remove();
  window.setTimeout(() => line.remove(), 6000);
}

function load(id: ArenaId): void {
  if (arena?.id === id) return;
  arena = createArena(id);
  renderer.selectMap(arena, buildScenery(arena, renderer.renderer.capabilities.getMaxAnisotropy()));
  pickups.build(arena, true);
}

function pickFollow(snap: SnapshotMsg, now: number, force = false): void {
  const current = snap.fighters[follow];
  if (!force && current?.active && current.alive && now < followUntil) return;
  const alive = snap.fighters.filter(f => f.active && f.connected && f.alive);
  const next = alive.sort((a, b) => b.score - a.score || a.deaths - b.deaths)[0] ?? snap.fighters.find(f => f.active);
  follow = next?.id ?? -1;
  followUntil = now + FOLLOW_MS;
}

function placeCamera(dt: number): void {
  const cam = renderer.camera;
  const poses = frames.sample(performance.now());
  const target = poses[follow];
  if (!target?.active) {
    cam.position.set(0, 180, 420);
    cam.lookAt(0, 40, 0);
    return;
  }
  const back = 118, up = 62;
  const yaw = target.yaw;
  const wantY = target.y + up;
  let dist = back;
  if (arena && raycastWorld(target.x, target.y + 48, target.z, Math.sin(yaw), 0.18, Math.cos(yaw), back, arena.brushes, ray)) {
    dist = Math.max(36, ray.dist - 12);
  }
  const x = target.x + Math.sin(yaw) * dist;
  const z = target.z + Math.cos(yaw) * dist;
  const k = 1 - Math.exp(-6 * dt);
  cam.position.x += (x - cam.position.x) * k;
  cam.position.y += (wantY - cam.position.y) * k;
  cam.position.z += (z - cam.position.z) * k;
  look.set(target.x, target.y + target.height * 0.72, target.z);
  cam.lookAt(look);
  audio.setListener(cam.position.x, cam.position.y, cam.position.z, Math.atan2(target.x - cam.position.x, target.z - cam.position.z));
}

function paint(snap: SnapshotMsg): void {
  const live = snap.humans > 0;
  ui.mode.textContent = live ? `Live · ${snap.humans} playing` : 'Bot match';
  ui.mode.classList.toggle('live', live);
  ui.mode.classList.toggle('bots', !live);
  ui.gold.textContent = String(snap.scoreEmerald);
  ui.red.textContent = String(snap.scoreCrimson);
  ui.clock.textContent = clock(snap.phaseTime);
  const player = who(follow);
  ui.follow.textContent = player ? `${player.name}${player.bot ? ' · BOT' : ''}` : 'Waiting for a match';
  ui.map.textContent = room ? `${MODES[snap.mode].name} · ${ARENAS[snap.arena]}` : '';
}

function onEvent(event: CombatEvent): void {
  const snap = frames.latest;
  if (!snap || snap.round !== event.round) return;
  if (!event.continuation) {
    agents.fire(event.attacker);
    audio.gunshot(event.ox, event.oy, event.oz, event.weapon, false);
    if (event.weapon !== 'knife') effects.spawnTracer(event.ox, event.oy, event.oz, event.tx, event.ty, event.tz, 0xffd18d);
  }
  if (event.victim >= 0) {
    agents.flash(event.victim, event.headshot);
    effects.spawnBlood(event.tx, event.ty, event.tz, 0, 0.2, 0);
  }
  if (!event.killed) return;
  const killer = who(event.attacker), victim = who(event.victim);
  note(`${killer?.name ?? 'Someone'} · ${event.weapon} · ${victim?.name ?? 'Someone'}`);
  const at = snap.fighters[event.victim];
  if (at && killer) kills.burst(killer.outfit.effect, at.x, at.y, at.z);
  if (event.attacker >= 0) {
    follow = event.attacker;
    followUntil = performance.now() + 3500;
  }
}

function receive(msg: ServerMsg): void {
  if (msg.type === 'welcome') {
    if (msg.version !== PROTOCOL_VERSION) throw new Error('Refresh the stream page.');
    socket?.send(JSON.stringify({ type: 'watch', version: PROTOCOL_VERSION }));
    return;
  }
  if (msg.type === 'joined') {
    room = msg.room;
    ui.boot.classList.add('hidden');
    return;
  }
  if (msg.type === 'roster') {
    roster = msg.players;
    agents.setRoster(roster, -1, MODES[room?.mode ?? 'tdm'].teams);
    return;
  }
  if (msg.type === 'error') throw new Error(msg.message);
}

function connect(): void {
  frames.reset();
  const ws = socket = new WebSocket(`${wsUrl()}/arena`);
  ws.binaryType = 'arraybuffer';
  const beat = window.setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send(encodePing(performance.now()));
  }, 1000);
  ws.onmessage = message => {
    if (socket !== ws) return;
    try {
      if (typeof message.data === 'string') {
        receive(JSON.parse(message.data) as ServerMsg);
        return;
      }
      const data = new DataView(message.data as ArrayBuffer);
      const kind = data.getUint8(0);
      if (kind === BIN_PONG) frames.sync(decodePingTime(data), decodeServerTime(data), performance.now());
      else if (kind === BIN_SNAPSHOT) {
        const snap = frames.push(data, performance.now());
        load(snap.arena);
        pickFollow(snap, performance.now());
        if (phase !== snap.phase) {
          phase = snap.phase;
          if (snap.phase === 'live') audio.startMusic('combat');
          else audio.stopMusic();
        }
        paint(snap);
      } else if (kind === BIN_EVENT) onEvent(decodeEvent(data, emptyEvent()));
    } catch (error) {
      ui.boot.classList.remove('hidden');
      ui.boot.textContent = error instanceof Error ? error.message : 'Could not watch the match.';
    }
  };
  ws.onclose = () => {
    window.clearInterval(beat);
    if (lifetime.signal.aborted || socket !== ws) return;
    window.setTimeout(connect, 800);
  };
}

function tick(now: number): void {
  if (lifetime.signal.aborted) return;
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const snap = frames.latest;
  if (snap) {
    pickFollow(snap, now);
    placeCamera(dt);
    renderer.camera.updateMatrixWorld();
    agents.sync(frames.sample(now), dt, renderer.camera, arena ?? createArena(snap.arena));
    pickups.update(dt, snap.powers);
    paint(snap);
  }
  effects.update(dt);
  kills.update(dt);
  renderer.render(renderer.scene, renderer.camera, false);
}

connect();
requestAnimationFrame(tick);
audio.unlock();
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('pagehide', () => {
  lifetime.abort();
  socket?.close();
  agents.clear();
  renderer.dispose(renderer.scene);
}, { once: true });
