import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { expect, test } from "vitest";

import { weigh } from "./model.js";

test("a model weighs what is drawn, and a shared material once", () => {
  const material = new MeshStandardMaterial();
  const scene = new Group();
  scene.add(new Mesh(new BoxGeometry(), material), new Mesh(new BoxGeometry().toNonIndexed(), [material, new MeshStandardMaterial()]));
  expect(weigh(scene)).toEqual({ triangles: 24, meshes: 2, materials: 2, bones: 0, shapes: 0 });
});
