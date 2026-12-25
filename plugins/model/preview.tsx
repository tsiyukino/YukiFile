/**
 * A model, turning slowly until somebody takes hold of it.
 *
 * Shape is what this shows. A model's own shaders live in Unity and its
 * textures often beside the file rather than in it, so what cannot be found is
 * drawn as plain clay rather than as the black it would otherwise be.
 */

import { Checkbox, FormControl } from "@primer/react";
import { useEffect, useRef, useState } from "react";
import type { Material, Mesh, MeshPhongMaterial, Object3D } from "three";

import { t } from "../../src/i18n/index.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import { load, weigh, type Weight } from "./model.js";
import "./model.css";

/** Clay for whatever lost its texture on the way here. */
const CLAY = 0xc9c4cc;

function materialsOf(scene: Object3D): Material[] {
  const found = new Set<Material>();
  scene.traverse((node) => {
    const { material } = node as Mesh;
    if (material) for (const one of Array.isArray(material) ? material : [material]) found.add(one);
  });
  return [...found];
}

export default function ModelPreview({ url, name }: PreviewProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Object3D | undefined>(undefined);
  const [weight, setWeight] = useState<Weight | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [wires, setWires] = useState(false);

  useEffect(() => {
    let live = true;
    const undo: (() => void)[] = [];
    const show = async (): Promise<void> => {
      const [three, { OrbitControls }] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")]);
      const pictures = new three.LoadingManager();
      const model = await load(await url(), name.slice(name.lastIndexOf(".") + 1).toLowerCase(), pictures);
      const target = canvas.current;
      if (!live || !target) return;

      const clay = (): void => {
        for (const material of materialsOf(model)) {
          const drawn = material as MeshPhongMaterial;
          if (drawn.map && !drawn.map.image) drawn.map = null;
          if (!drawn.map && drawn.color && drawn.color.getHex() === 0) drawn.color.setHex(CLAY);
          // Hair and lace are one sheet thick and seen from both sides.
          material.side = three.DoubleSide;
          material.needsUpdate = true;
        }
      };
      clay();
      // Pictures packed into the file arrive after its shape does.
      pictures.onLoad = clay;

      const world = new three.Scene();
      world.add(new three.HemisphereLight(0xffffff, 0x8a8494, 2.2));
      const sun = new three.DirectionalLight(0xffffff, 1.8);
      sun.position.set(1, 2, 3);
      world.add(sun, model);

      const box = new three.Box3().setFromObject(model);
      const middle = box.getCenter(new three.Vector3());
      const reach = Math.max(box.getSize(new three.Vector3()).length() / 2, 1e-4);
      const camera = new three.PerspectiveCamera(35, 1, reach / 100, reach * 100);
      const away = (reach / Math.sin((camera.fov / 2) * (Math.PI / 180))) * 0.9;
      camera.position.copy(middle).add(new three.Vector3(0.35, 0.15, 1).normalize().multiplyScalar(away));

      const renderer = new three.WebGLRenderer({ canvas: target, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      const controls = new OrbitControls(camera, target);
      controls.target.copy(middle);
      controls.enableDamping = true;
      controls.autoRotate = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      controls.autoRotateSpeed = 1.5;
      controls.addEventListener("start", () => {
        controls.autoRotate = false;
      });

      const fit = (): void => {
        const { clientWidth, clientHeight } = target.parentElement ?? target;
        renderer.setSize(clientWidth, clientHeight, false);
        camera.aspect = clientWidth / Math.max(clientHeight, 1);
        camera.updateProjectionMatrix();
      };
      fit();
      const resized = new ResizeObserver(fit);
      resized.observe(target.parentElement ?? target);
      renderer.setAnimationLoop(() => {
        controls.update();
        renderer.render(world, camera);
      });

      scene.current = model;
      setWeight(weigh(model));
      undo.push(() => {
        resized.disconnect();
        renderer.setAnimationLoop(null);
        controls.dispose();
        model.traverse((node) => (node as Mesh).geometry?.dispose());
        for (const material of materialsOf(model)) material.dispose();
        // A webview allows a handful of these at once, and somebody holding an
        // arrow key down goes through a handful a second.
        renderer.dispose();
        renderer.forceContextLoss();
      });
    };
    show().catch((error: unknown) => {
      if (live) setFailed(error instanceof Error ? error.message : String(error));
    });
    return () => {
      live = false;
      for (const step of undo) step();
    };
  }, []);

  useEffect(() => {
    if (!scene.current) return;
    for (const material of materialsOf(scene.current)) (material as MeshPhongMaterial).wireframe = wires;
  }, [wires, weight]);

  if (failed !== undefined) {
    return (
      <p className="yk-look-note">
        {t("This model could not be read.")} {failed}
      </p>
    );
  }
  const said: readonly (readonly [string, number])[] = weight
    ? [
        [t("{n} triangles", { n: weight.triangles.toLocaleString() }), weight.triangles],
        [t("{n} meshes", { n: weight.meshes }), weight.meshes],
        [t("{n} materials", { n: weight.materials }), weight.materials],
        [t("{n} bones", { n: weight.bones }), weight.bones],
        [t("{n} blend shapes", { n: weight.shapes }), weight.shapes],
      ]
    : [];
  return (
    <>
      <div className="md-stage" title={t("Drag to turn, scroll to come closer")}>
        <canvas ref={canvas} aria-label={name} />
        {!weight && <p className="md-opening">{t("Opening the model…")}</p>}
      </div>
      {weight && (
        <div className="md-foot">
          <span>
            {said
              .filter(([, count]) => count > 0)
              .map(([words]) => words)
              .join(" · ")}
          </span>
          <FormControl>
            <Checkbox checked={wires} onChange={(event) => setWires(event.target.checked)} />
            <FormControl.Label>{t("Wireframe")}</FormControl.Label>
          </FormControl>
        </div>
      )}
    </>
  );
}
