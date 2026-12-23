import * as THREE from 'three';

/** Roots own their GPU resources. Shared parts within one root are freed once,
 * and anything marked `userData.shared` belongs to a cache, not to the root. */
export function disposeTree(...roots: THREE.Object3D[]): void {
  const resources = new Set<{ dispose(): void }>();
  function collect(material: THREE.Material): void {
    if (resources.has(material) || material.userData.shared) return;
    resources.add(material);
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) resources.add(value);
    }
    if (material instanceof THREE.ShaderMaterial) {
      for (const uniform of Object.values(material.uniforms)) {
        if (uniform.value instanceof THREE.Texture) resources.add(uniform.value);
      }
    }
  }
  for (const root of roots) {
    root.traverse(node => {
      if (node instanceof THREE.Scene) {
        if (node.background instanceof THREE.Texture) resources.add(node.background);
        if (node.environment) resources.add(node.environment);
      }
      if (node instanceof THREE.Light) resources.add(node);
      if (node instanceof THREE.InstancedMesh) resources.add(node);
      if (node instanceof THREE.SkinnedMesh && node.skeleton) resources.add(node.skeleton);
      const mesh = node as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.userData.shared) resources.add(mesh.geometry);
      if (Array.isArray(mesh.material)) mesh.material.forEach(collect);
      else if (mesh.material) collect(mesh.material);
    });
    root.removeFromParent();
    root.clear();
  }
  for (const item of resources) item.dispose();
}
