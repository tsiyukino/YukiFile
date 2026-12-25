/**
 * Reading a model file into a scene, and counting what is in it.
 *
 * What a model weighs is what somebody dressing an avatar asks first, and the
 * numbers are in the file: triangles, materials and bones are what VRChat
 * ranks an avatar by.
 */

import type { BufferGeometry, LoadingManager, Material, Mesh, Object3D, SkinnedMesh } from "three";

export interface Weight {
  readonly triangles: number;
  readonly meshes: number;
  readonly materials: number;
  readonly bones: number;
  readonly shapes: number;
}

function trianglesOf(geometry: BufferGeometry): number {
  const corners = geometry.index?.count ?? geometry.getAttribute("position")?.count ?? 0;
  return Math.floor(corners / 3);
}

export function weigh(scene: Object3D): Weight {
  const materials = new Set<Material>();
  const bones = new Set<Object3D>();
  let triangles = 0;
  let meshes = 0;
  let shapes = 0;
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    meshes += 1;
    triangles += trianglesOf(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
    shapes += Object.keys(mesh.morphTargetDictionary ?? {}).length;
    for (const bone of (node as SkinnedMesh).skeleton?.bones ?? []) bones.add(bone);
  });
  return { triangles, meshes, materials: materials.size, bones: bones.size, shapes };
}

/** Load a file by its extension. The loaders are fetched when first needed. */
export async function load(url: string, extension: string, manager: LoadingManager): Promise<Object3D> {
  switch (extension) {
    case "fbx": {
      const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
      return new FBXLoader(manager).loadAsync(url);
    }
    case "glb":
    // A VRM is a glTF with more said about it, none of which changes its shape.
    case "vrm": {
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      return (await new GLTFLoader(manager).loadAsync(url)).scene;
    }
    case "obj": {
      const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
      return new OBJLoader(manager).loadAsync(url);
    }
    case "stl": {
      const [{ STLLoader }, { Mesh, MeshStandardMaterial }] = await Promise.all([
        import("three/examples/jsm/loaders/STLLoader.js"),
        import("three"),
      ]);
      return new Mesh(await new STLLoader(manager).loadAsync(url), new MeshStandardMaterial({ color: 0xc8c8cc }));
    }
    default:
      throw new Error(extension);
  }
}
