import * as THREE from 'three';
import { animateLobbyIdle, createCharacter, type CharacterRig } from './character.ts';
import type { Cosmetics, LobbyPlayer } from '../net/protocol.ts';
import type { WeaponId } from './types.ts';

export class LobbyScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly group = new THREE.Group();
  yaw = 0;
  private yawVel = 0;
  private dragging = false;
  private playerRig: CharacterRig;
  private rosterRigs: CharacterRig[] = [];
  private weapon: WeaponId = 'rifle';
  private accent = 0x00e676;
  private cosmetics: Cosmetics | undefined;
  private rosterKey = '';
  private pulse = 0;
  private trimMats: THREE.MeshBasicMaterial[] = [];

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 80);
    this.camera.position.set(0, 1.15, 4.8);
    this.camera.lookAt(0, 1.05, 0);

    this.scene.background = new THREE.Color(0x0a1016);
    this.scene.fog = new THREE.Fog(0x0a1016, 9, 22);

    this.buildLights();
    this.buildStage();
    this.buildHangar();

    this.playerRig = createCharacter(0, 'rifle', this.accent);
    this.place(this.playerRig, 0, 0, 0, 1);
    this.scene.add(this.group);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setLoadout(primary: WeaponId, accent: number, cosmetics?: Cosmetics): void {
    const sameCosmetics =
      (!cosmetics && !this.cosmetics) ||
      (!!cosmetics &&
        !!this.cosmetics &&
        cosmetics.visor === this.cosmetics.visor &&
        cosmetics.armor === this.cosmetics.armor &&
        cosmetics.headgear === this.cosmetics.headgear);
    if (primary === this.weapon && accent === this.accent && sameCosmetics) return;
    this.weapon = primary;
    this.accent = accent;
    this.cosmetics = cosmetics;
    this.group.remove(this.playerRig.root);
    this.playerRig = createCharacter(0, primary === 'pistol' || primary === 'deagle' ? 'pistol' : 'rifle', accent, cosmetics);
    this.place(this.playerRig, 0, 0, 0, 1);
  }

  setRoster(players: LobbyPlayer[] | null): void {
    const key = players ? players.map((p) => `${p.slot}:${p.team}:${p.primary}:${p.cosmetics.visor}:${p.cosmetics.armor}:${p.cosmetics.headgear}`).join('|') : '';
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    for (const rig of this.rosterRigs) this.group.remove(rig.root);
    this.rosterRigs = [];
    this.playerRig.root.visible = !players;
    if (!players) return;
    const spots: Record<number, readonly [number, number, number]> = {
      0: [-1.55, 0, 0.1],
      1: [-2.15, 0, -0.85],
      2: [-0.85, 0, -0.85],
      3: [1.55, 0, 0.1],
      4: [0.85, 0, -0.85],
      5: [2.15, 0, -0.85],
    };
    const ordered = players.length === 1 ? [{ ...players[0]!, slot: 0 }] : players;
    for (const player of ordered) {
      const rig = createCharacter(
        player.team === 'emerald' ? 0 : 1,
        player.primary === 'pistol' || player.primary === 'deagle' ? 'pistol' : 'rifle',
        undefined,
        player.cosmetics,
      );
      const spot = players.length === 1 ? ([0, 0, 0] as const) : (spots[player.slot] ?? spots[0]!);
      this.place(rig, spot[0], spot[1], spot[2], players.length === 1 ? 1 : 0.9);
      this.rosterRigs.push(rig);
    }
  }

  addYaw(delta: number, dt = 1 / 60): void {
    this.dragging = true;
    this.yaw += delta;
    this.yawVel = delta / Math.max(0.008, dt);
  }

  releaseDrag(): void {
    this.dragging = false;
  }

  update(dt: number): void {
    if (!this.dragging) {
      this.yaw += this.yawVel * dt;
      this.yawVel *= Math.exp(-3.8 * dt);
      if (Math.abs(this.yawVel) < 0.002) this.yawVel = 0;
    }
    this.group.rotation.y = this.yaw;
    if (this.playerRig.root.visible) animateLobbyIdle(this.playerRig, dt);
    for (const rig of this.rosterRigs) animateLobbyIdle(rig, dt);
    this.pulse += dt;
    const glow = 0.72 + Math.sin(this.pulse * 2.2) * 0.18;
    for (const mat of this.trimMats) mat.opacity = glow;
  }

  private place(rig: CharacterRig, x: number, y: number, z: number, scale: number): void {
    rig.root.position.set(x, y, z);
    rig.root.rotation.y = 0;
    rig.root.scale.setScalar(scale);
    this.group.add(rig.root);
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xd7ecff, 0x10161c, 0.72);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe2c4, 2.35);
    key.position.set(2.4, 4.8, 3.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 16;
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 5;
    key.shadow.camera.bottom = -5;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x9fd4ff, 2.55);
    rim.position.set(-2.8, 2.6, -3.4);
    this.scene.add(rim);

    const rimCool = new THREE.DirectionalLight(0x7eb6ff, 1.35);
    rimCool.position.set(3.1, 2.1, -2.6);
    this.scene.add(rimCool);

    const bounce = new THREE.PointLight(0x00e676, 10, 7.5);
    bounce.position.set(0, 0.18, 0.4);
    this.scene.add(bounce);

    const fill = new THREE.PointLight(0xfff1dd, 4.2, 8);
    fill.position.set(0, 1.8, 2.6);
    this.scene.add(fill);
  }

  private buildStage(): void {
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(3.35, 3.45, 0.14, 6),
      new THREE.MeshStandardMaterial({ color: 0x151b22, metalness: 0.82, roughness: 0.28 }),
    );
    floor.rotation.y = Math.PI / 6;
    floor.position.y = -0.07;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.15, 0.04, 6),
      new THREE.MeshStandardMaterial({ color: 0x1c242d, metalness: 0.7, roughness: 0.34 }),
    );
    inner.rotation.y = Math.PI / 6;
    inner.position.y = 0.01;
    inner.receiveShadow = true;
    this.scene.add(inner);

    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(3.28, 0.035, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0x00e676, transparent: true, opacity: 0.9 }),
    );
    trim.rotation.x = Math.PI / 2;
    trim.rotation.z = Math.PI / 6;
    trim.position.y = 0.02;
    this.trimMats.push(trim.material as THREE.MeshBasicMaterial);
    this.scene.add(trim);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.28, 48),
      new THREE.MeshBasicMaterial({ color: 0x00e676, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    this.trimMats.push(ring.material as THREE.MeshBasicMaterial);
    this.scene.add(ring);

    const under = new THREE.Mesh(
      new THREE.CircleGeometry(3.1, 32),
      new THREE.MeshBasicMaterial({ color: 0x00e676, transparent: true, opacity: 0.08 }),
    );
    under.rotation.x = -Math.PI / 2;
    under.position.y = -0.15;
    this.scene.add(under);
  }

  private buildHangar(): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a333c, metalness: 0.78, roughness: 0.36 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x12181f, metalness: 0.55, roughness: 0.48 });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(18, 8.2, 0.28), dark);
    wall.position.set(0, 3.6, -7.4);
    this.scene.add(wall);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 22),
      new THREE.MeshStandardMaterial({ color: 0x0d1318, metalness: 0.45, roughness: 0.62 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.16;
    floor.receiveShadow = true;
    this.scene.add(floor);

    for (const x of [-5.4, -2.7, 2.7, 5.4]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 7.4, 0.38), steel);
      pillar.position.set(x, 3.5, -6.6);
      pillar.castShadow = true;
      this.scene.add(pillar);
    }

    for (const z of [-6.4, -3.6, -0.8]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.18, 0.22), steel);
      beam.position.set(0, 6.55, z);
      this.scene.add(beam);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.6), steel);
      cross.position.set(0, 6.35, z);
      this.scene.add(cross);
    }

    const spots: Array<[number, number]> = [
      [-2.4, -1.6],
      [0, -0.4],
      [2.4, -1.6],
    ];
    for (const [x, z] of spots) {
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.18, 12), steel);
      housing.position.set(x, 6.35, z);
      this.scene.add(housing);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.55, 5.4, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xd9fff0,
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      cone.position.set(x, 3.55, z);
      this.scene.add(cone);
      const spot = new THREE.SpotLight(0xf4fff8, 18, 12, 0.42, 0.45, 1.1);
      spot.position.set(x, 6.3, z);
      spot.target.position.set(x * 0.2, 0.2, 0);
      this.scene.add(spot);
      this.scene.add(spot.target);
    }
  }
}
