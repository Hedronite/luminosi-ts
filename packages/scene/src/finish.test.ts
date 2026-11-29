import type * as Finished from "@hedronite/lts-materials/finished";
import type { FinishHandle } from "@hedronite/lts-materials/finished";
import { neutral } from "@hedronite/lts-tokens";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scene as SceneDocument, SceneNode } from "./index.js";
import { createScene } from "./three.js";

/** Every finished material the scene asks for, in order: a new one is a new build of the surface. */
const made = vi.hoisted((): { handles: FinishHandle[] } => ({ handles: [] }));

vi.mock("@hedronite/lts-materials/finished", async (importOriginal) => {
  const actual = await importOriginal<typeof Finished>();
  return {
    ...actual,
    createFinishedMaterial: (...args: Parameters<typeof actual.createFinishedMaterial>): FinishHandle => {
      const handle = actual.createFinishedMaterial(...args);
      made.handles.push(handle);
      return handle;
    },
  };
});

const frost = (strength: number): NonNullable<SceneNode["surface"]> => ({ material: "glass", finish: { id: "frost", params: { scale: 8, strength } } });
const plain: NonNullable<SceneNode["surface"]> = { material: "glass" };

const doc = (surface: NonNullable<SceneNode["surface"]>): SceneDocument => ({
  format: "lts-scene",
  version: 2,
  look: "neutral",
  seed: 1,
  nodes: [{ id: "ball", parent: null, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], asset: { kind: "primitive", id: "platonic-icosahedron" }, surface }],
  lights: { rig: "studio", intensity: 1 },
  environment: { kind: "studio" },
  camera: { position: [0, 1, 6], target: [0, 0, 0], fov: 35 },
  effects: [],
  ink: "look",
  tracks: [],
  clips: [],
  rest: {},
});

type Drawn = Mesh<BufferGeometry, Material | Material[]>;
const isMesh = (object: Object3D): object is Drawn => object instanceof Mesh;

const meshesOf = (root: Object3D): Drawn[] => {
  const found: Drawn[] = [];
  root.traverse((object) => {
    if (isMesh(object)) found.push(object);
  });
  return found;
};

const materialsOf = (root: Object3D): Material[] => meshesOf(root).flatMap((mesh): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]));

/** The uuids of every mesh and material under `root`: what the identity counter reads. */
const identities = (root: Object3D): Set<string> => new Set([...meshesOf(root).map((mesh) => mesh.uuid), ...materialsOf(root).map((material) => material.uuid)]);

describe("a finish's parameters move in place", () => {
  beforeEach(() => {
    made.handles.length = 0;
  });

  it("writes a new strength onto the built finish: the same mesh and material, the new value, no new material", async () => {
    const scene = createScene(doc(frost(0.5)), { palette: neutral.scene });
    await scene.ready;
    const before = identities(scene.root);
    await scene.update(doc(frost(0.8)));
    expect(identities(scene.root)).toEqual(before);
    expect(made.handles).toHaveLength(1);
    expect(made.handles[0]?.uniforms["strength"]?.value).toBe(0.8);
    scene.dispose();
  });

  it("sets a parameter taken out of the document back to its default, in place", async () => {
    const scene = createScene(doc({ material: "glass", finish: { id: "frost", params: { scale: 12, strength: 0.8 } } }), { palette: neutral.scene });
    await scene.ready;
    const before = identities(scene.root);
    await scene.update(doc({ material: "glass", finish: { id: "frost", params: { strength: 0.8 } } }));
    expect(identities(scene.root)).toEqual(before);
    expect(made.handles).toHaveLength(1);
    expect(made.handles[0]?.uniforms["scale"]?.value).toBe(8);
    scene.dispose();
  });

  it("puts each strength written while the chosen finish is still building onto that build, and builds nothing more", async () => {
    const scene = createScene(doc(plain), { palette: neutral.scene });
    await scene.ready;
    const picked = scene.update(doc(frost(0.5)));
    const steps = [0.55, 0.6, 0.65, 0.7, 0.75].map((strength) => scene.update(doc(frost(strength))));
    await Promise.all([picked, ...steps]);
    expect(made.handles).toHaveLength(1);
    const [handle] = made.handles;
    expect(handle?.uniforms["strength"]?.value).toBe(0.75);
    expect(materialsOf(scene.root)).toEqual([handle?.material]);
    scene.dispose();
  });

  it("leaves no finish when it is taken away while its build is under way, and a strength waiting on that build builds nothing", async () => {
    const scene = createScene(doc(plain), { palette: neutral.scene });
    await scene.ready;
    const picked = scene.update(doc(frost(0.5)));
    const step = scene.update(doc(frost(0.7)));
    const none = scene.update(doc(plain));
    await Promise.all([picked, step, none]);
    expect(made.handles).toHaveLength(1);
    const shown = materialsOf(scene.root);
    expect(shown).toHaveLength(1);
    expect(shown[0]).not.toBe(made.handles[0]?.material);
    scene.dispose();
  });
});
