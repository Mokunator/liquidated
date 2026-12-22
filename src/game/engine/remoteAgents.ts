import * as THREE from 'three';
import { SEATS, VISOR_COLORS, type LobbyPlayer } from '../../net/protocol.ts';
import type { RemotePose } from '../../net/snapshots.ts';
import { CROUCH_HEIGHT, RESPAWN_TIME, STAND_HEIGHT } from '../constants.ts';
import {
  animateCharacter, CHARACTER_HEIGHT, CHARACTER_WORLD_SCALE, createCharacter, markLanding,
  type CharacterRig,
} from '../entities/character.ts';
import { GROUND_DECAL_Y } from '../maps/materials.ts';
import type { TeamId, WeaponId } from '../types.ts';
import { WeaponMount } from '../weapons/mount.ts';
import { batchRemoteCharacter, compactWeapon } from './characterBatch.ts';
import { Facets, SIDES } from './geometry.ts';
import { clamp, hypot2 } from './math.ts';
import { disposeTree } from './resources.ts';

const CORPSE_TIME = 1.4;

interface Agent {
  rig: CharacterRig;
  look: string;
  weapons: Map<WeaponId, WeaponMount>;
  tintInsignia: (hex: number) => void;
  life: number;
  grounded: boolean;
  fired: boolean;
  hit: boolean | undefined;
}

function makeAgent(player: LobbyPlayer, look: string): Agent {
  // The blade has the same silhouette at both detail levels. Start with it
  // so the two firearms can use the cheaper world models.
  const rig = createCharacter(player.id, 'knife', undefined, player.cosmetics);
  rig.root.visible = false;
  rig.root.scale.setScalar(CHARACTER_WORLD_SCALE);
  rig.hips.position.x = 0; // clear the lobby's idle weight shift

  // Chest and pack tabs identify both teams without recoloring the visor.
  const tabs = new Facets().box(0xffffff, 0, 0.434, -0.251, 0.225, 0.042, 0.009);
  for (const s of SIDES) tabs.box(0xffffff, s * 0.107, 0.49, 0.19, 0.141, 0.032, 0.012, 0, 0, s * 0.22);
  const tintInsignia = batchRemoteCharacter(rig, tabs.geometry());
  const weapons = new Map<WeaponId, WeaponMount>();
  weapons.set('knife', rig.gear);
  return { rig, look, weapons, tintInsignia, life: -1, grounded: false, fired: false, hit: undefined };
}

function setLoadout(agent: Agent, player: LobbyPlayer): void {
  const { rig, weapons } = agent;
  for (const id of [player.primary, player.secondary]) {
    if (weapons.has(id)) continue;
    const mount = compactWeapon(new WeaponMount(id, false));
    mount.root.visible = false;
    rig.torso.add(mount.root);
    weapons.set(id, mount);
  }
  for (const [id, mount] of weapons) {
    if (id === 'knife' || id === player.primary || id === player.secondary) continue;
    if (rig.gear === mount) {
      rig.gear = weapons.get(player.primary)!;
      rig.gear.root.visible = true;
      rig.recoil = 0;
    }
    disposeTree(mount.root);
    weapons.delete(id);
  }
}

function makeIndicators(scene: THREE.Scene) {
  const shadows = new THREE.InstancedMesh(
    new THREE.CircleGeometry(15, 12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), SEATS,
  );
  shadows.renderOrder = 1;
  const allies = new THREE.InstancedMesh(
    new THREE.ConeGeometry(4.6, 5.5, 4).rotateX(Math.PI),
    new THREE.MeshBasicMaterial({ depthTest: true, depthWrite: false, toneMapped: false }), SEATS,
  );
  for (const mesh of [shadows, allies]) {
    mesh.count = 0;
    mesh.frustumCulled = false; // positions move outside the initial instance bounds
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
  }
  return { shadows, allies };
}

function pose(agent: Agent, f: RemotePose, dt: number, deathTime: number): void {
  const { rig } = agent;
  const fresh = !rig.root.visible || agent.life !== f.life;
  if (fresh) {
    agent.life = f.life;
    rig.aim = f.ads;
    rig.land = rig.speed = rig.hitFlash = rig.recoil = 0;
  } else if (f.onGround && !agent.grounded && f.alive) {
    markLanding(rig);
  }
  agent.grounded = f.onGround;
  const gear = agent.weapons.get(f.weapon);
  if (gear && gear !== rig.gear) {
    rig.gear.root.visible = false;
    rig.gear = gear;
    gear.root.visible = true;
    rig.recoil = 0;
  }
  if (agent.fired && f.alive) rig.recoil = 1;
  if (agent.hit !== undefined) {
    rig.hitHead = agent.hit;
    rig.hitFlash = 0.06;
  }
  const firing = rig.recoil > 0 && !rig.gear.blade;
  if (firing) rig.aim = 1;
  const crouch = clamp((STAND_HEIGHT - f.height) / (STAND_HEIGHT - CROUCH_HEIGHT), 0, 1);
  rig.root.visible = true;
  rig.root.position.set(f.x, f.y, f.z);
  rig.root.rotation.y = f.yaw + Math.PI;
  // The gait already lowers the pelvis by 0.16 m at full crouch.
  rig.root.scale.y = f.height / (CHARACTER_HEIGHT - 0.16 * crouch);
  animateCharacter(
    rig, hypot2(f.vx, f.vz), f.onGround, dt, firing || f.ads >= 0.5,
    f.vx * Math.cos(f.yaw) - f.vz * Math.sin(f.yaw), f.pitch, f.vy, crouch, deathTime,
  );
  if (agent.fired && f.alive && rig.gear.flash) rig.gear.flash.visible = true;
  if (rig.hitFlash > 0) {
    rig.body.emissive.setHex(rig.hitHead ? 0xfff2d0 : 0xff6a5a);
    rig.body.emissiveIntensity = rig.hitFlash * 16;
    rig.hitFlash = Math.max(0, rig.hitFlash - dt);
  } else if (f.alive && f.spawnProtect > 0) {
    rig.body.emissive.setHex(0x5ad0ff);
    rig.body.emissiveIntensity = 0.22;
  } else {
    rig.body.emissiveIntensity = 0;
  }
}

export class RemoteAgents {
  private readonly scene: THREE.Scene;
  private readonly seats = new Array<Agent | undefined>(SEATS);
  private readonly matrix = new THREE.Matrix4();
  private indicators?: ReturnType<typeof makeIndicators>;
  private team?: TeamId;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  setRoster(players: readonly LobbyPlayer[], self: number): void {
    this.team = players.find(p => p.id === self)?.team;
    let present = false;
    for (let id = 0; id < SEATS; id++) {
      const player = id === self ? undefined : players.find(p => p.id === id);
      const c = player?.cosmetics;
      const look = c ? `${c.armor}:${c.headgear}:${c.visor}` : '';
      let agent = this.seats[id];
      if (agent && (!player || agent.look !== look)) {
        disposeTree(agent.rig.root);
        this.seats[id] = agent = undefined;
      }
      if (!player) continue;
      present = true;
      if (!agent) {
        this.seats[id] = agent = makeAgent(player, look);
        this.scene.add(agent.rig.root);
      }
      agent.tintInsignia(VISOR_COLORS[player.team]);
      setLoadout(agent, player);
    }
    if (!present) return this.clear();
    const { shadows, allies } = this.indicators ??= makeIndicators(this.scene);
    shadows.count = allies.count = 0;
    if (this.team) allies.material.color.setHex(VISOR_COLORS[this.team]);
  }

  sync(fighters: readonly RemotePose[], dt: number): void {
    if (!this.indicators) return;
    const { shadows, allies } = this.indicators;
    shadows.count = allies.count = 0;
    for (let id = 0; id < SEATS; id++) {
      const agent = this.seats[id];
      if (!agent) continue;
      const f = fighters[id];
      const deathTime = f && !f.alive ? Math.max(0, RESPAWN_TIME - f.respawn) : 0;
      if (!f?.active || !f.connected || deathTime >= CORPSE_TIME) {
        agent.rig.root.visible = false;
      } else {
        pose(agent, f, dt, deathTime);
        if (f.onGround) shadows.setMatrixAt(shadows.count++, this.matrix.makeTranslation(f.x, f.y + GROUND_DECAL_Y, f.z));
        if (f.alive && f.team === this.team) {
          allies.setMatrixAt(allies.count++, this.matrix.makeTranslation(f.x, f.y + f.height + 9, f.z));
        }
      }
      agent.fired = false;
      agent.hit = undefined;
    }
    shadows.instanceMatrix.needsUpdate = shadows.count > 0;
    allies.instanceMatrix.needsUpdate = allies.count > 0;
  }

  fire(id: number): void {
    const agent = this.seats[id];
    if (agent) agent.fired = true;
  }

  flash(id: number, headshot: boolean): void {
    const agent = this.seats[id];
    if (agent) agent.hit = headshot;
  }

  clear(): void {
    for (const agent of this.seats) if (agent) disposeTree(agent.rig.root);
    this.seats.fill(undefined);
    if (this.indicators) disposeTree(this.indicators.shadows, this.indicators.allies);
    this.indicators = this.team = undefined;
  }
}
