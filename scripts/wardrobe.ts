import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CATALOG, defaultOutfit, itemsIn, SLOTS, type Slot } from '../src/game/cosmetics/catalog.ts';
import { batchRemoteCharacter, worldWeapon } from '../src/game/engine/characterBatch.ts';
import { Facets } from '../src/game/engine/geometry.ts';
import { animateCharacter, createCharacter } from '../src/game/entities/character.ts';
import { DRAWN } from '../src/game/entities/wardrobe.ts';
import { PAINTED } from '../src/game/weapons/skins.ts';

// Nothing in the shop may be a name without a model, or a model nobody can get.
for (const slot of SLOTS) {
  if (slot === 'effect') continue;
  const free = slot === 'gloves' ? DRAWN.gloves : DRAWN[slot];
  assert.deepEqual([...free].sort(), itemsIn(slot).map(i => i.id).sort(), slot);
}
assert.deepEqual([...PAINTED].sort(), itemsIn('skin').map(i => i.id).sort());

const count = (root: THREE.Object3D) => {
  let triangles = 0, draws = 0;
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !node.visible) return;
    draws++;
    triangles += (node.geometry.index?.count ?? node.geometry.getAttribute('position').count) / 3;
  });
  return { triangles, draws };
};
let heaviest = ['', 0] as [string, number], tallest = 0;
for (const item of CATALOG) {
  const outfit = defaultOutfit();
  if (item.slot === 'skin') outfit.skins.rifle = item.id;
  else outfit[item.slot as Slot] = item.id;
  const rig = createCharacter(1, 'rifle', outfit, worldWeapon('rifle', outfit.skins.rifle));
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig.root);
  assert.ok(Number.isFinite(box.min.x + box.max.y) && box.min.y > -0.06, `${item.id} dips through the floor: ${box.min.y.toFixed(3)}`);
  assert.ok(box.max.y < 2.36 && box.max.x - box.min.x < 1.75, `${item.id} is out of proportion`);
  tallest = Math.max(tallest, box.max.y);
  const tab = new THREE.Mesh(new Facets().box(0xffffff, 0, 0, 0, 0.1, 0.1, 0.1).geometry());
  rig.torso.add(tab);
  batchRemoteCharacter(rig, [tab])(0xff0000);
  const { triangles, draws } = count(rig.root);
  assert.ok(draws <= 5, `${item.id}: ${draws} draws`);
  assert.ok(triangles < 9500, `${item.id}: ${triangles} triangles`);
  if (triangles > heaviest[1]) heaviest = [item.id, triangles];
  for (let i = 0; i < 30; i++) animateCharacter(rig, 200, true, 1 / 60, true, 40, 0.2, 0, i / 30, 0, i > 15);
}
console.log(`Wardrobe: all ${CATALOG.length} items are drawn, in proportion and batched. Heaviest ${heaviest[0]} at ${heaviest[1]} triangles, tallest ${tallest.toFixed(2)} m.`);
