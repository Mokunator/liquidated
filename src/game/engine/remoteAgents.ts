import * as THREE from 'three';
import { SEATS, TEAM_COLORS, type LobbyPlayer } from '../../net/protocol.ts';
import type { RemotePose } from '../../net/snapshots.ts';
import { CROUCH_HEIGHT, RESPAWN_TIME, STAND_HEIGHT } from '../constants.ts';
import {
  animateCharacter, CHARACTER_HEIGHT, CHARACTER_WORLD_SCALE, createCharacter, markLanding,
  type CharacterRig,
} from '../entities/character.ts';
import { GROUND_DECAL_Y } from '../maps/materials.ts';
import type { World } from '../types.ts';
import { batchRemoteCharacter, worldWeapon } from './characterBatch.ts';
import { losClear } from './collision.ts';
import { Facets, type Section } from './geometry.ts';
import { clamp, damp, hypot2 } from './math.ts';
import { viewportSize } from './mobile.ts';
import { Nameplates } from './nameplates.ts';
import { disposeTree } from './resources.ts';

const CORPSE_TIME = 1.4;
export const ALLY = TEAM_COLORS.emerald, ENEMY = TEAM_COLORS.crimson;
// Snug on any sleeve: height on the upper arm, then width.
const BANDS: Record<'short' | 'long' | 'puffy' | 'plate', [y: number, w: number]> = {
  short: [-0.09, 0.161], long: [-0.15, 0.147], puffy: [-0.125, 0.18], plate: [-0.196, 0.178],
};

interface Agent {
  rig: CharacterRig;
  look: string;
  skins: LobbyPlayer['outfit']['skins'];
  weapons: Map<string, CharacterRig['gear']>;
  mark: (hex: number) => void;
  color: number;
  life: number;
  grounded: boolean;
  fired: boolean;
  hit: boolean | undefined;
  sliding: boolean;
  /** Distance since the last footstep, and which foot is next. */
  steps: number;
  left: boolean;
  /** How visible the name is, eased. */
  shown: number;
  hurtAt: number;
}

function makeAgent(player: LobbyPlayer, look: string): Agent {
  const rig = createCharacter(player.id, 'knife', player.outfit, worldWeapon('knife', player.outfit.skins.knife));
  rig.root.visible = false;
  rig.root.scale.setScalar(CHARACTER_WORLD_SCALE);
  rig.hips.position.x = 0; // clear the lobby's idle weight shift
  // Glowing bands on both arms, on top of the rim light. No outfit covers them.
  const [y, w] = BANDS[rig.sleeve], ring: Section[] = [[y - 0.019, w, w * 1.05], [y + 0.019, w, w * 1.05]];
  const bands = [rig.lArm, rig.rArm].map(arm => {
    const band = new THREE.Mesh(new Facets().loft(0xffffff, ring, 0.26).geometry());
    arm.upper.add(band);
    return band;
  });
  return {
    rig, look, skins: player.outfit.skins, weapons: new Map([['knife', rig.gear]]), mark: batchRemoteCharacter(rig, bands),
    color: -1, life: -1, grounded: false, fired: false, hit: undefined,
    sliding: false, steps: 0, left: false, shown: 0, hurtAt: -9,
  };
}

function makeShadows(scene: THREE.Scene): THREE.InstancedMesh {
  const shadows = new THREE.InstancedMesh(
    new THREE.CircleGeometry(15, 12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), SEATS,
  );
  shadows.renderOrder = 1;
  shadows.count = 0;
  shadows.frustumCulled = false; // positions move outside the initial instance bounds
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(shadows);
  return shadows;
}

function pose(agent: Agent, f: RemotePose, dt: number, deathTime: number, time: number): void {
  const { rig } = agent;
  const fresh = !rig.root.visible || agent.life !== f.life;
  if (fresh) {
    agent.life = f.life;
    rig.aim = f.ads;
    rig.land = rig.speed = rig.hitFlash = rig.recoil = rig.slide = 0;
  } else if (f.onGround && !agent.grounded && f.alive) {
    markLanding(rig);
  }
  agent.grounded = f.onGround;
  let gear = agent.weapons.get(f.weapon);
  if (!gear) {
    // Any gun can turn up in anyone's hands: off the map, or up the ladder.
    agent.weapons.set(f.weapon, gear = worldWeapon(f.weapon, agent.skins[f.weapon]));
    gear.root.visible = false;
    rig.torso.add(gear.root);
  }
  if (gear !== rig.gear) {
    rig.gear.root.visible = false;
    rig.gear = gear;
    gear.root.visible = true;
    rig.recoil = 0;
  }
  if (agent.fired && f.alive) rig.recoil = 1;
  if (agent.hit !== undefined) {
    rig.hitHead = agent.hit;
    rig.hitFlash = 0.06;
    agent.hurtAt = time;
  }
  const firing = rig.recoil > 0 && !rig.gear.blade;
  if (firing) rig.aim = 1;
  const crouch = clamp((STAND_HEIGHT - f.height) / (STAND_HEIGHT - CROUCH_HEIGHT), 0, 1);
  rig.root.visible = true;
  rig.root.position.set(f.x, f.y, f.z);
  rig.root.rotation.y = f.yaw + Math.PI;
  // The gait already lowers the pelvis by 0.16 m at full crouch, and a slide by more.
  rig.root.scale.y = f.height / (CHARACTER_HEIGHT - 0.16 * crouch * (1 - rig.slide) - 0.49 * rig.slide);
  animateCharacter(
    rig, hypot2(f.vx, f.vz), f.onGround, dt, firing || f.ads >= 0.5,
    f.vx * Math.cos(f.yaw) - f.vz * Math.sin(f.yaw), f.pitch, f.vy, crouch, deathTime, f.sliding && f.alive,
  );
  if (agent.fired && f.alive && rig.gear.flash) rig.gear.flash.visible = true;
  if (rig.hitFlash > 0) {
    rig.body.emissive.setHex(rig.hitHead ? 0xfff2d0 : 0xff6a5a);
    rig.body.emissiveIntensity = rig.hitFlash * 16;
    rig.hitFlash = Math.max(0, rig.hitFlash - dt);
  } else if (f.alive && f.spawnProtect > 0) {
    rig.body.emissive.setHex(0x5ad0ff);
    rig.body.emissiveIntensity = 0.22;
  } else if (f.alive && f.double) {
    rig.body.emissive.setHex(0xa52bff);
    rig.body.emissiveIntensity = 0.42 + Math.sin(time * 9) * 0.16;
  } else {
    rig.body.emissiveIntensity = 0;
  }
}

export class RemoteAgents {
  private readonly scene: THREE.Scene;
  private readonly seats = new Array<Agent | undefined>(SEATS);
  private readonly matrix = new THREE.Matrix4();
  private readonly tint = new THREE.Color();
  private shadows?: THREE.InstancedMesh;
  private plates?: Nameplates;
  private allies = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** `teams` false makes everybody an enemy, whatever side the server filed them under. */
  setRoster(players: readonly LobbyPlayer[], self: number, teams: boolean): void {
    const mine = players.find(p => p.id === self)?.team;
    this.shadows ??= makeShadows(this.scene);
    this.plates ??= new Nameplates(this.scene);
    this.allies = 0;
    for (let id = 0; id < SEATS; id++) {
      const player = id === self ? undefined : players.find(p => p.id === id);
      const look = player ? JSON.stringify(player.outfit) : '';
      let agent = this.seats[id];
      if (agent && (!player || agent.look !== look)) {
        disposeTree(agent.rig.root);
        this.seats[id] = agent = undefined;
      }
      if (!player) continue;
      if (!agent) {
        this.seats[id] = agent = makeAgent(player, look);
        this.scene.add(agent.rig.root);
      }
      const ally = teams && player.team === mine;
      if (ally) this.allies |= 1 << id;
      const color = ally ? ALLY : ENEMY;
      if (agent.color !== color) {
        agent.color = color;
        agent.mark(color);
        const c = this.tint.setHex(color);
        // Whoever can hurt you stands out more than whoever can't.
        agent.rig.rim!.value.set(c.r, c.g, c.b, ally ? 0.75 : 1.35);
      }
      this.plates.label(id, player.name, player.bot);
    }
  }

  isAlly(id: number): boolean { return (this.allies & 1 << id) !== 0; }

  /** What other people's movement sounds like. */
  heard: (what: 'step' | 'slide', f: RemotePose, left: boolean) => void = () => {};

  private listen(agent: Agent, f: RemotePose, dt: number): void {
    if (f.sliding && !agent.sliding && f.alive) this.heard('slide', f, false);
    agent.sliding = f.sliding;
    const speed = hypot2(f.vx, f.vz);
    if (!f.alive || !f.onGround || f.sliding || speed < 120) { agent.steps = 40; return; }
    if ((agent.steps += speed * dt) < 80) return;
    agent.steps = 0;
    this.heard('step', f, agent.left = !agent.left);
  }

  /** Place everybody, then decide whose name may show: always your own side,
   * and an enemy only while you are looking right at them with nothing between. */
  sync(fighters: readonly RemotePose[], dt: number, eye: THREE.PerspectiveCamera, world: World): void {
    const { shadows, plates } = this;
    if (!shadows || !plates) return;
    this.time += dt;
    shadows.count = 0;
    plates.clear();
    const { x, y, z } = eye.position, e = eye.matrixWorld.elements;
    const fx = -e[8]!, fy = -e[9]!, fz = -e[10]!;
    for (let id = 0; id < SEATS; id++) {
      const agent = this.seats[id];
      if (!agent) continue;
      const f = fighters[id];
      const deathTime = f && !f.alive ? Math.max(0, RESPAWN_TIME - f.respawn) : 0;
      if (!f?.active || !f.connected || deathTime >= CORPSE_TIME) {
        agent.rig.root.visible = false;
        agent.shown = 0;
      } else {
        pose(agent, f, dt, deathTime, this.time);
        this.listen(agent, f, dt);
        if (f.onGround) shadows.setMatrixAt(shadows.count++, this.matrix.makeTranslation(f.x, f.y + GROUND_DECAL_Y, f.z));
        const ally = this.isAlly(id), top = f.y + f.height;
        let want = 0;
        if (f.alive) {
          if (ally) want = 1;
          else {
            const dx = f.x - x, dy = top - 14 - y, dz = f.z - z, far = Math.hypot(dx, dy, dz) || 1;
            const facing = (dx * fx + dy * fy + dz * fz) / far, narrow = Math.cos(Math.min(0.32, 34 / far + 0.012));
            if (facing > (this.time - agent.hurtAt < 1.6 ? 0.8 : narrow) && losClear(x, y, z, f.x, top - 14, f.z, world.brushes)) want = 1;
          }
        }
        agent.shown = damp(agent.shown, want, want ? 22 : 9, dt);
        if (agent.shown > 0.03) {
          const health = ally || this.time - agent.hurtAt < 2.5 ? clamp(f.health / 100, 0, 1) : 1;
          plates.add(id, f.x, top + 13, f.z, agent.color, health, agent.shown * (ally ? 0.86 : 1));
        }
      }
      agent.fired = false;
      agent.hit = undefined;
    }
    shadows.instanceMatrix.needsUpdate = shadows.count > 0;
    plates.publish(viewportSize().h);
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
    if (this.shadows) disposeTree(this.shadows);
    if (this.plates) disposeTree(this.plates.mesh);
    this.shadows = this.plates = undefined;
    this.allies = 0;
  }
}
