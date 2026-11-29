/// <reference types="node" />
import { createHash } from "node:crypto";
import { createMaterial } from "@hedronite/lts-materials/three";
import { platonic } from "@hedronite/lts-primitives";
import { disposeObject } from "@hedronite/lts-primitives/three";
import { neutral } from "@hedronite/lts-tokens";
import { InstancedMesh, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { crystalCluster, latticePoints } from "./cluster.js";
import { createFramedSolid } from "./framed.js";
import { createObjectFromSpec } from "./fromSpec.js";
import { libraryObjects, objectSpecById } from "./library.js";
import { createCrystalCluster, createLattice } from "./meshes.js";
import { showcase } from "./showcase.js";
import { dressWatchSpec } from "./specs/dressWatch.js";

const palette = neutral.scene;

type Drawn = Mesh<BufferGeometry, Material | Material[]>;
const isDrawn = (object: Object3D): object is Drawn => object instanceof Mesh;

const bytes = (array: ArrayLike<number> & { readonly buffer: ArrayBufferLike; readonly byteOffset: number; readonly byteLength: number }): Uint8Array =>
  new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

/**
 * A SHA-256 of what an object draws: for every node in traversal order its type, name and world matrix, and for every mesh its
 * geometry's attributes, index and groups, its materials' names and types, and an instanced mesh's count and instance matrices.
 */
function digest(root: Object3D): string {
  root.updateMatrixWorld(true);
  const hash = createHash("sha256");
  root.traverse((node) => {
    hash.update(`${node.type}|${node.name}|`);
    hash.update(bytes(Float64Array.from(node.matrixWorld.elements)));
    if (!isDrawn(node)) return;
    const { geometry } = node;
    for (const name of Object.keys(geometry.attributes).sort()) {
      hash.update(`attribute:${name}|`);
      hash.update(bytes(geometry.getAttribute(name).array));
    }
    if (geometry.index !== null) hash.update(bytes(geometry.index.array));
    hash.update(JSON.stringify(geometry.groups));
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) hash.update(`material:${material.type}|${material.name}|`);
    if (node instanceof InstancedMesh) {
      hash.update(`instances:${String(node.count)}|`);
      hash.update(bytes(node.instanceMatrix.array));
    }
  });
  return hash.digest("hex");
}

/**
 * What each object drew on main (8a6be77c), before ObjectSpec version 2: the six objects with a draw budget, built the way the
 * budget tool builds them, the dress watch at its default time, and the stored desk lamp merged. Version 2 changes none of it.
 */
const onMain: Readonly<Record<string, string>> = {
  "crystal-cluster": "0ddf9ec019c72ac79512c771162c5ab7fcfb96204e191a3d953d2222c48bac19",
  "framed-solid": "11f98a05fcee84c8e952c826162b2b6654b8874574e7097d299a76fb3b3138f1",
  "instanced-lattice": "b2f3b0a66e2a1d76a8da7c1d96e8c0eac7c18cf7fbd2ce86c1746e254c514843",
  "dress-watch": "c54e88da3bfc7a43ac82f440aebb98d19ae09678d6766531d710fda1e9d73266",
  "dress-watch-merged": "c7fa6d96e6d683ac277fdbc5eb79cffc0c05a404942be3a29f315f6f1b96c2f7",
  "dress-watch-default-time": "939f04757557e8277e9cd6ec56cf5779775506705213d784e96ab372a2e95a7b",
  "your-desk-lamp": "29c3fdd69f9d5610392d78e741af224340b4f7d7b3f28d71d7e43cd8d04da977",
  "your-desk-lamp-merged": "1ff7474f53f33b3ad52b58e671a119d21b999088ea01584445c61d88cc9e2db3",
};

/** Every object with a draw budget, built the way the budget tool builds it, and the dress watch at its default time. */
const objects: Readonly<Record<string, () => Object3D>> = {
  "crystal-cluster": () => createCrystalCluster(crystalCluster(showcase.cluster), createMaterial("satin", palette)),
  "framed-solid": () => createFramedSolid(platonic(showcase.framedSolid.solid, showcase.framedSolid.radius), { faces: createMaterial("glass", palette), edges: createMaterial("metal", { ...palette, metal: palette.accent }) }),
  "instanced-lattice": () => createLattice(latticePoints({ size: showcase.lattice.size, spacing: showcase.lattice.spacing }), createMaterial("metal", palette), { scale: showcase.lattice.scale }),
  "dress-watch": () => createObjectFromSpec(dressWatchSpec(showcase.watch), { palette }),
  "dress-watch-merged": () => createObjectFromSpec(dressWatchSpec(showcase.watch), { palette, merge: "material" }),
  "dress-watch-default-time": () => createObjectFromSpec(dressWatchSpec(), { palette }),
  ...Object.fromEntries(
    libraryObjects.flatMap(({ id }) => {
      const spec = objectSpecById(id);
      if (spec === undefined) throw new Error(`${id}: listed but has no spec`);
      return [
        [id, () => createObjectFromSpec(spec, { palette })],
        [`${id}-merged`, () => createObjectFromSpec(spec, { palette, merge: "material" })],
      ] as const;
    }),
  ),
};

describe("what the objects draw", () => {
  it("covers every object recorded on main, and only those", () => {
    expect(Object.keys(objects).sort()).toEqual(Object.keys(onMain).sort());
  });

  it.each(Object.keys(onMain))("%s draws exactly what it drew on main", (id) => {
    const build = objects[id];
    if (build === undefined) throw new Error(`no builder for ${id}`);
    const root = build();
    expect(digest(root)).toBe(onMain[id]);
    disposeObject(root);
  });
});
