import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CharacterRig } from '../entities/character.ts';
import type { WeaponId } from '../types.ts';
import { WeaponMount } from '../weapons/mount.ts';
import { applySkin } from '../weapons/skins.ts';
import { alloy, luminous } from './geometry.ts';
import { disposeTree } from './resources.ts';

// Third-person bolts and magazines are static. Bake just the solid pieces in
// mount space, leaving sockets, recoil, LEDs and the flash group independent.
// `coat` marks the painted parts, for guns that can wear a skin.
function compactWeapon(mount: WeaponMount, coated = false): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const retired = new THREE.Group();
  const children = mount.root.children;
  for (let i = children.length - 1; i >= 0; i--) {
    const part = children[i]!;
    if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial)) continue;
    part.updateMatrix();
    part.geometry.deleteAttribute('uv');
    if (coated) {
      const coat = new Float32Array(part.geometry.getAttribute('position').count).fill(part.material.userData.coated ? 1 : 0);
      part.geometry.setAttribute('coat', new THREE.BufferAttribute(coat, 1));
    }
    parts.push(part.geometry.applyMatrix4(part.matrix));
    retired.add(part);
  }
  const geometry = mergeGeometries(parts), material = alloy(0.46, 0.38);
  const mesh = new THREE.Mesh(geometry, material);
  geometry.computeBoundingSphere();
  mount.root.add(mesh);
  disposeTree(retired);
  return mesh;
}

const patterns = new Map<WeaponId, THREE.Group>();

/** A gun as other players carry it. Every copy shares one compact geometry, so
 * a full room can swap through the whole Gun Game ladder without a hitch. */
export function worldWeapon(id: WeaponId, skin?: string): WeaponMount {
  let pattern = patterns.get(id);
  if (!pattern) {
    const mount = new WeaponMount(id, false);
    compactWeapon(mount, true).name = 'solid';
    pattern = mount.root;
    pattern.traverse(node => {
      node.castShadow = false;
      if (node instanceof THREE.Mesh) node.geometry.userData.shared = node.material.userData.shared = true;
    });
    patterns.set(id, pattern);
  }
  const root = pattern.clone(true), mount = new WeaponMount(id, false, skin, root);
  if (skin) {
    const material = alloy(0.46, 0.38);
    applySkin(material, skin, true);
    (root.getObjectByName('solid') as THREE.Mesh).material = material;
  }
  mount.reset();
  return mount;
}

// One rigid bone per animated joint, shared by the solid and unlit batches.
// Vertices stay local to the joint. Do not bake a lobby pose or world scale.
function batchRig(rig: CharacterRig, insignia?: THREE.Mesh[]): THREE.BufferGeometry {
  if (rig.kind) compactWeapon(rig.gear);
  const armor: THREE.Mesh[] = [], lights: THREE.Mesh[] = [];
  const carried = new Set<THREE.Object3D>();
  rig.gear.root.traverse(node => { carried.add(node); });
  rig.root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || insignia?.includes(node)) return; // the bands go last, so they can be found again
    node.castShadow = false;
    if (node.material === rig.body) armor.push(node);
    else if (rig.kind && node.parent === rig.gear.root && node.material instanceof THREE.MeshStandardMaterial) {
      // Bots never switch guns. The gun joint still moves with the wrists,
      // but its solid geometry can share the suit draw and hit flash.
      node.material.dispose();
      node.material = rig.body;
      armor.push(node);
    }
    else if (node.material instanceof THREE.MeshBasicMaterial && !carried.has(node)) lights.push(node);
  });

  // Gauntlet firearms are fixed. Their emitter can follow the gun joint in
  // the visor/core draw. Its material is still owned by the separate flash.
  // Swappable guns instead keep their own LEDs under their visibility root.
  if (rig.kind && rig.gear.flash) {
    const emitter = rig.gear.root.getObjectByName('emitter');
    if (emitter instanceof THREE.Mesh) lights.push(emitter);
  }
  if (insignia) {
    const material = lights[0]?.material ?? luminous();
    for (const tab of insignia) tab.material = material;
    lights.push(...insignia);
  }

  const identity = new THREE.Matrix4();
  const bones: THREE.Bone[] = [];
  const joints = new Map<THREE.Object3D, number>();
  function pack(parts: THREE.Mesh[]): THREE.SkinnedMesh {
    const geometry = mergeGeometries(parts.map(part => {
      part.updateMatrix();
      if (!part.matrix.equals(identity)) part.geometry.applyMatrix4(part.matrix);
      return part.geometry;
    }));
    const size = geometry.getAttribute('position').count * 4;
    const indices = new Uint8Array(size), weights = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      const joint = part.parent!;
      let index = joints.get(joint);
      if (index === undefined) {
        const bone = new THREE.Bone();
        bone.matrixAutoUpdate = false;
        joint.add(bone);
        index = bones.length;
        joints.set(joint, index);
        bones.push(bone);
      }
      const end = offset + part.geometry.getAttribute('position').count * 4;
      indices.fill(index, offset, end);
      offset = end;
      part.removeFromParent();
      part.geometry.dispose();
    }
    for (let i = 0; i < size; i += 4) weights[i] = 255;
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
    return new THREE.SkinnedMesh(geometry, parts[0]!.material);
  }

  const suit = pack(armor), glow = pack(lights);
  const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  skeleton.computeBoneTexture();
  for (const mesh of [suit, glow]) {
    mesh.bind(skeleton, identity);
    // Static rig-space bound covers strides, falls and the tilted barrel.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.8);
    rig.root.add(mesh);
  }
  return glow.geometry;
}

/** Call once after createCharacter, before adding a world rig to the scene. */
export function batchCharacter(rig: CharacterRig): void {
  if (!rig.root.children.some(child => child instanceof THREE.SkinnedMesh)) batchRig(rig);
}

/** Append the team bands to the luminous draw; only their colors change on a team swap. */
export function batchRemoteCharacter(rig: CharacterRig, tabs: THREE.Mesh[]): (hex: number) => void {
  const count = tabs.reduce((n, tab) => n + tab.geometry.getAttribute('position').count, 0);
  const colors = batchRig(rig, tabs).getAttribute('color');
  const tint = new THREE.Color();
  return hex => {
    tint.setHex(hex);
    for (let i = colors.count - count; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    colors.needsUpdate = true;
  };
}
