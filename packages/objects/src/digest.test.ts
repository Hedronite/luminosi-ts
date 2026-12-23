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

interface Fingerprint {
  /** SHA-256 of everything discrete: node types and names, attribute names and sizes, index arrays, groups, materials, instance counts. */
  readonly structure: string;
  /** For each kind of float data, its sum, its sum of squares and a sum weighted by position: what the floats are, and in what order. */
  readonly sums: Readonly<Record<string, readonly [number, number, number]>>;
}

/**
 * What an object draws. The discrete half is hashed exactly; the floats are summed, because their last bits differ between
 * machines (three's trigonometry rounds differently on x86-64 and arm64, and a zero's sign can differ), while a real change
 * moves a sum by far more than that.
 */
function fingerprint(root: Object3D): Fingerprint {
  root.updateMatrixWorld(true);
  const hash = createHash("sha256");
  const sums: Record<string, [number, number, number]> = {};
  let at = 0;
  const add = (key: string, values: ArrayLike<number>): void => {
    const sum = sums[key] ?? [0, 0, 0];
    for (let i = 0; i < values.length; i += 1) {
      const value = values[i] ?? Number.NaN;
      at += 1;
      sum[0] += value;
      sum[1] += value * value;
      sum[2] += value * ((at % 7) + 1);
    }
    sums[key] = sum;
  };
  root.traverse((node) => {
    hash.update(`${node.type}|${node.name}|`);
    add("matrixWorld", node.matrixWorld.elements);
    if (!isDrawn(node)) return;
    const { geometry } = node;
    for (const name of Object.keys(geometry.attributes).sort()) {
      const attribute = geometry.getAttribute(name);
      hash.update(`attribute:${name}|${String(attribute.count)}|${String(attribute.itemSize)}|`);
      add(name, attribute.array);
    }
    if (geometry.index !== null) hash.update(Array.from(geometry.index.array).join(","));
    hash.update(JSON.stringify(geometry.groups));
    for (const material of Array.isArray(node.material) ? node.material : [node.material])
      hash.update(`material:${material.type}|${material.name}|`);
    if (node instanceof InstancedMesh) {
      hash.update(`instances:${String(node.count)}|`);
      add("instanceMatrix", node.instanceMatrix.array);
    }
  });
  return { structure: hash.digest("hex"), sums };
}

/** Every object with a draw budget, built the way the budget tool builds it, the dress watch at its default time, and the stored lamp merged. */
const objects: Readonly<Record<string, () => Object3D>> = {
  "crystal-cluster": () => createCrystalCluster(crystalCluster(showcase.cluster), createMaterial("satin", palette)),
  "framed-solid": () =>
    createFramedSolid(platonic(showcase.framedSolid.solid, showcase.framedSolid.radius), {
      faces: createMaterial("glass", palette),
      edges: createMaterial("metal", { ...palette, metal: palette.accent }),
    }),
  "instanced-lattice": () =>
    createLattice(
      latticePoints({ size: showcase.lattice.size, spacing: showcase.lattice.spacing }),
      createMaterial("metal", palette),
      { scale: showcase.lattice.scale },
    ),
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

/**
 * What each object drew on main (8a6be77c), before ObjectSpec version 2, recorded with this fingerprint. The same figures came out
 * under Node on arm64 macOS, arm64 Linux and x86-64 Linux. Version 2 changes none of them.
 */
const onMain: Readonly<Record<string, Fingerprint>> = {
  "crystal-cluster": {
    structure: "52e707277acd186ed91bc78822960705bfaf0fab78d50aeb12e92742da2c4d75",
    sums: {
      matrixWorld: [26.649804216997058, 27.33169730845459, 107.23929237324363],
      normal: [0, 521.9999865862926, 0.8021977543830872],
      position: [-2.220446049250313e-16, 391.4999961998452, -55.25108253955841],
    },
  },
  "framed-solid": {
    structure: "6db95ca8462b3b0997c7f549ceee67ca2c5551e646875ccf1f9611867956b0dd",
    sums: {
      matrixWorld: [16, 16, 63],
      normal: [2, 711.9999821530218, 31.160409182310104],
      position: [-1.9502858370542526, 115.24368308537613, -12.49788972036913],
      uv: [613.9999983608723, 397.13341284432994, 2464.1221370473504],
      instanceMatrix: [137.93222831189632, 225.46673069632578, 556.7928108498454],
    },
  },
  "instanced-lattice": {
    structure: "61b3a0b6d884d2125ae632915aa94c523a22018e5d24e7205c6b4b28c76d9889",
    sums: {
      matrixWorld: [4, 4, 17],
      normal: [0, 23.999999138484895, -4.041451811790466],
      position: [0, 24, -21],
      instanceMatrix: [254.87999913096428, 366.50879394764974, 1021.4199964106083],
    },
  },
  "dress-watch": {
    structure: "e151ac83fc5a74423ed478d74b77fb14bb601aa4cd2ab8db142291f7c4c31c43",
    sums: {
      matrixWorld: [898.3033999887202, 1535.9998421401285, 3699.0694294855934],
      normal: [82.95045333340096, 16027.999883796016, -414.7454304098919],
      position: [30.22978724166751, 774.4130264807692, 117.29896409844514],
      uv: [16038.00000796374, 12217.418668318747, 64014.178730044514],
    },
  },
  "dress-watch-merged": {
    structure: "64fa47730a1aca4e0afee57f4f37563f28bdc87e97205cddeaa7458005e19cc9",
    sums: {
      matrixWorld: [487.9866999943588, 807.4501460700659, 1953.023818537552],
      normal: [465.49280867974016, 55283.999535289324, 1866.8241343649847],
      position: [3545.292595189775, 7387.266015602184, 14172.560089820088],
    },
  },
  "dress-watch-default-time": {
    structure: "e151ac83fc5a74423ed478d74b77fb14bb601aa4cd2ab8db142291f7c4c31c43",
    sums: {
      matrixWorld: [901.7842025006498, 1536.0046337072624, 3709.152002526186],
      normal: [82.95045333340096, 16027.999883796016, -414.7454304098919],
      position: [30.22978724166751, 774.4130264807692, 117.29896409844514],
      uv: [16038.00000796374, 12217.418668318747, 64014.178730044514],
    },
  },
  "your-desk-lamp": {
    structure: "e3bc32d4e5991cff3ccc4db45b81ed33c8744d29dcfaa20fff9c8549406e43a7",
    sums: {
      matrixWorld: [55.29940199866616, 58.66409939214397, 239.2535778192716],
      normal: [-67.29032895900309, 2866.9999529832944, -265.2484809309244],
      position: [-49.644340455532074, 707.933234369756, -200.56490784324706],
      uv: [2870.500001117587, 1974.5922325242109, 11484.269020982087],
    },
  },
  "your-desk-lamp-merged": {
    structure: "990825f0e0b84969487aaf2c461b28459052c93144e1ea04519b88d0eca244af",
    sums: {
      matrixWorld: [48.490001993931, 53.741999696072, 196.6780210190996],
      normal: [-28.672545472160436, 12671.999923116453, -126.13352164354228],
      position: [3502.07998737536, 2340.1346342528805, 14013.102216431778],
    },
  },
};

/** Two sums agree to a billionth of their size: far below any change to a shape, far above the machines' rounding. */
const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

describe("what the objects draw", () => {
  it("covers every object recorded on main, and only those", () => {
    expect(Object.keys(objects).sort()).toEqual(Object.keys(onMain).sort());
  });

  it.each(Object.keys(onMain))("%s draws what it drew on main", (id) => {
    const build = objects[id];
    const expected = onMain[id];
    if (build === undefined || expected === undefined) throw new Error(`no builder or record for ${id}`);
    const root = build();
    const { structure, sums } = fingerprint(root);
    disposeObject(root);
    expect(structure).toBe(expected.structure);
    expect(Object.keys(sums).sort()).toEqual(Object.keys(expected.sums).sort());
    const off = Object.entries(expected.sums).flatMap(([key, want]) =>
      want.flatMap((value, i) =>
        close(value, sums[key]?.[i] ?? Number.NaN)
          ? []
          : [`${key}[${String(i)}] ${String(value)} → ${String(sums[key]?.[i])}`],
      ),
    );
    expect(off).toEqual([]);
  });
});
