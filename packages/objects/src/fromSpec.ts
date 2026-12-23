import { materialPreset } from "@hedronite/lts-materials";
import { createMaterial } from "@hedronite/lts-materials/three";
import { primitive } from "@hedronite/lts-primitives";
import { createPolyhedronGeometry } from "@hedronite/lts-primitives/three";
import { neutral, type ScenePalette } from "@hedronite/lts-tokens";
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
} from "three";
import { holdShaded, type ShadedPart, type SpecShaders } from "./recolor.js";
import { shadeHex, type ObjectMaterial, type ObjectRepeat, type ObjectShape, type ObjectSpec } from "./spec.js";

/** The shapes built by the geometry operations, which load on their own (`@hedronite/lts-objects/ops`). */
type OperationShape = Extract<ObjectShape, { readonly type: "extrude" | "sweep" | "tube" | "text" }>;

/** The geometry operations: `specOps` from `@hedronite/lts-objects/ops`. */
export type SpecOps = {
  readonly [Type in OperationShape["type"]]: (
    shape: Extract<OperationShape, { readonly type: Type }>,
  ) => BufferGeometry;
};

const operationTypes: ReadonlySet<string> = new Set<OperationShape["type"]>(["extrude", "sweep", "tube", "text"]);

/** Whether building `spec` needs the geometry operations. */
export const usesOps = (spec: ObjectSpec): boolean => spec.parts.some((part) => operationTypes.has(part.shape.type));

/** Whether building `spec` needs the surface shaders: a part of it is drawn with one. */
export const usesShaders = (spec: ObjectSpec): boolean => spec.parts.some((part) => part.shader !== undefined);

export interface ObjectFromSpecOptions {
  /** Scene colors for the materials. Default: the neutral token preset. */
  readonly palette?: ScenePalette;
  /**
   * `"material"` bakes every part's shape into one mesh per material, so the object draws in as many
   * calls as it has materials. Pivots and sockets stay as empty nodes, so they can still be found by
   * name and read for their positions, but a pivot turned afterwards no longer moves its shape.
   * Default: no merge, one mesh per part under its pivot.
   */
  readonly merge?: "material";
  /** The geometry operations, for a spec with `extrude`, `sweep`, `tube` or `text` shapes (see `usesOps`). Without them such a spec throws. */
  readonly ops?: SpecOps;
  /** The surface shaders, for a spec with a part drawn by one (see `usesShaders`). Without them such a spec throws. */
  readonly shaders?: SpecShaders;
}

const needs = (ops: SpecOps | undefined, type: string): SpecOps => {
  if (ops === undefined)
    throw new RangeError(
      `a ${type} shape needs the geometry operations: pass { ops } (specOps from @hedronite/lts-objects/ops)`,
    );
  return ops;
};

function createGeometry(shape: ObjectShape, ops: SpecOps | undefined): BufferGeometry {
  switch (shape.type) {
    case "primitive":
      return createPolyhedronGeometry(primitive(shape.id), shape.id);
    case "box":
      return new BoxGeometry(...shape.size);
    case "cylinder":
      return new CylinderGeometry(shape.radiusTop, shape.radiusBottom, shape.height, shape.segments);
    case "sphere":
      return new SphereGeometry(shape.radius, shape.widthSegments, shape.heightSegments);
    case "torus":
      return new TorusGeometry(shape.radius, shape.tube, shape.radialSegments, shape.tubularSegments, shape.arc);
    case "lathe":
      return new LatheGeometry(
        shape.points.map(([r, y]) => new Vector2(r, y)),
        shape.segments,
      );
    case "mesh": {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(shape.positions, 3));
      geometry.setIndex(shape.indices);
      geometry.computeVertexNormals();
      return geometry;
    }
    case "extrude":
      return needs(ops, shape.type).extrude(shape);
    case "sweep":
      return needs(ops, shape.type).sweep(shape);
    case "tube":
      return needs(ops, shape.type).tube(shape);
    case "text":
      return needs(ops, shape.type).text(shape);
  }
}

const axes = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) } as const;

/** Where each copy of a part's shape sits in its pivot: the shape's own placement, then the copy's move or turn. */
function placements(part: ObjectSpec["parts"][number], repeat: ObjectRepeat): Matrix4[] {
  const local = new Matrix4().compose(
    new Vector3(...part.shapePosition),
    new Quaternion().setFromEuler(new Euler(...part.shapeRotation)),
    new Vector3(...part.scale),
  );
  return Array.from({ length: repeat.count }, (_, i) =>
    (repeat.kind === "linear"
      ? new Matrix4().makeTranslation(repeat.offset[0] * i, repeat.offset[1] * i, repeat.offset[2] * i)
      : new Matrix4().makeRotationAxis(axes[repeat.axis], (i * repeat.arc) / repeat.count)
    ).multiply(local),
  );
}

/** A copy of `source` with its shape baked through `matrix`: unindexed, position and normal only. */
function bake(source: BufferGeometry, matrix: Matrix4): BufferGeometry {
  const geometry = source.index === null ? source.clone() : source.toNonIndexed();
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== "position" && name !== "normal") geometry.deleteAttribute(name);
  }
  return geometry.applyMatrix4(matrix);
}

function buildMaterial(spec: ObjectMaterial, palette: ScenePalette): Material {
  const slot = materialPreset(spec.preset).color;
  // How the part's color comes from a look, kept with the material so a change of look can recolor it in place.
  const derive = (look: ScenePalette): ScenePalette => {
    const base = look[spec.color ?? slot];
    return { ...look, [slot]: spec.shade === undefined ? base : shadeHex(base, spec.shade) };
  };
  const material = createMaterial(spec.preset, palette, derive);
  if (spec.roughness !== undefined) material.roughness = spec.roughness;
  if (spec.metalness !== undefined) material.metalness = spec.metalness;
  return material;
}

/**
 * Builds a spec into three.js objects: a group named after the spec; per part, a pivot group named
 * by part id (nested under its parent's pivot, carrying `position` and `rotation`) holding one mesh
 * of the same name (carrying the shape's offset, rotation and scale); and an empty `socket:<id>`
 * object per socket.
 *
 * Identical shapes share one geometry, and each spec material is one three.js material. The caller
 * owns everything: free it with `disposeObject` from `@hedronite/lts-primitives/three`.
 *
 * With `merge: "material"` the pivots and sockets are built the same way, but the pivots hold no
 * mesh; one mesh per material, named `material:<name>`, sits under the root with every shape baked
 * into it at the pose the spec gives.
 *
 * A part drawn with a surface shader gets a material of its own, which never merges with another part's: with `merge` it is a
 * mesh of its own, `shader:<part>`. Its parameters move in place with `setPartShader`, and `recolorObject` takes a look into it.
 *
 * Takes a spec that has been through `parseObjectSpec`; throws if a parent is missing.
 */
export function createObjectFromSpec(
  spec: ObjectSpec,
  { palette = neutral.scene, merge, ops, shaders }: ObjectFromSpecOptions = {},
): Group {
  const root = new Group();
  root.name = spec.id;
  const materials = new Map<string, Material>();
  const geometries = new Map<string, BufferGeometry>();
  const nodes = new Map<string, Object3D>();
  const deferred: Deferred[] = [];
  const shaded = new Map<string, ShadedPart>();

  /** A part's material and the mesh it merges into: a spec material, shared, or a shader of its own. */
  const surfaceOf = (part: ObjectSpec["parts"][number]): { readonly material: Material; readonly group: string } => {
    if (part.shader !== undefined) {
      if (shaders === undefined)
        throw new RangeError(
          `part "${part.id}" is drawn with a shader: pass { shaders } (specShaders() from @hedronite/lts-objects/shaders)`,
        );
      let made: ShadedPart;
      try {
        made = shaders.create(part.shader.id, part.shader.params, palette);
      } catch (error: unknown) {
        // The cause says what is wrong (an unknown id, a parameter the shader does not have); the part says where.
        const why = error instanceof Error ? `: ${error.message}` : "";
        throw new Error(`part "${part.id}": shader "${part.shader.id}" could not be made${why}`, { cause: error });
      }
      made.material.name = `shader:${part.id}`;
      shaded.set(part.id, made);
      return { material: made.material, group: `shader:${part.id}` };
    }
    const name = part.material;
    const definition = name === undefined ? undefined : spec.materials[name];
    if (name === undefined || definition === undefined)
      throw new Error(`part "${part.id}" uses unknown material "${String(name)}"`);
    let material = materials.get(name);
    if (material === undefined) {
      material = buildMaterial(definition, palette);
      material.name = name;
      materials.set(name, material);
    }
    return { material, group: `material:${name}` };
  };

  const parentOf = (owner: string, parent: string | undefined): Object3D => {
    if (parent === undefined) return root;
    const node = nodes.get(parent);
    if (node === undefined)
      throw new Error(`"${owner}" names parent "${parent}", which is not a part declared before it`);
    return node;
  };

  for (const part of spec.parts) {
    const { material, group } = surfaceOf(part);
    const key = JSON.stringify(part.shape);
    let geometry = geometries.get(key);
    if (geometry === undefined) {
      geometry = createGeometry(part.shape, ops);
      geometries.set(key, geometry);
    }
    const pivot = new Group();
    pivot.name = part.id;
    pivot.position.set(...part.position);
    pivot.rotation.set(...part.rotation);
    const copies = part.repeat === undefined ? undefined : placements(part, part.repeat);
    if (merge !== undefined) {
      deferred.push({ part, pivot, material, group, geometry, copies });
    } else if (copies === undefined) {
      const mesh = new Mesh(geometry, material);
      mesh.name = part.id;
      mesh.position.set(...part.shapePosition);
      mesh.rotation.set(...part.shapeRotation);
      mesh.scale.set(...part.scale);
      pivot.add(mesh);
    } else {
      // One mesh per copy on the shared geometry: the first keeps the part's name, the rest are `<part>#<n>`.
      copies.forEach((placement, i) => {
        const mesh = new Mesh(geometry, material);
        mesh.name = i === 0 ? part.id : `${part.id}#${String(i)}`;
        placement.decompose(mesh.position, mesh.quaternion, mesh.scale);
        pivot.add(mesh);
      });
    }
    parentOf(part.id, part.parent).add(pivot);
    nodes.set(part.id, pivot);
  }

  for (const socket of spec.sockets) {
    const node = new Object3D();
    node.name = `socket:${socket.id}`;
    node.position.set(...socket.position);
    node.rotation.set(...socket.rotation);
    parentOf(socket.id, socket.parent).add(node);
  }

  if (merge !== undefined) mergeByMaterial(root, deferred, geometries);
  holdShaded(root, shaded);
  return root;
}

/** The baked geometries (non-indexed, position and normal only) end to end as one. Not `mergeGeometries`: that pulls a general merger into every bundle that builds an object. */
function join(geometries: readonly BufferGeometry[]): BufferGeometry {
  const merged = new BufferGeometry();
  for (const name of ["position", "normal"] as const) {
    const arrays = geometries.map((geometry) => geometry.getAttribute(name).array);
    const data = new Float32Array(arrays.reduce((total, array) => total + array.length, 0));
    let offset = 0;
    for (const array of arrays) {
      data.set(array, offset);
      offset += array.length;
    }
    merged.setAttribute(name, new Float32BufferAttribute(data, 3));
  }
  return merged;
}

/** A part whose shape waits to be baked: where it sits, what it is made of, the shape itself, and its copies' placements when it repeats. */
interface Deferred {
  readonly part: ObjectSpec["parts"][number];
  readonly pivot: Object3D;
  readonly material: Material;
  /** The mesh it bakes into: `material:<name>`, shared by the parts of one spec material, or `shader:<part>`, its own. */
  readonly group: string;
  readonly geometry: BufferGeometry;
  readonly copies: readonly Matrix4[] | undefined;
}

/** Adds one baked mesh per spec material (and one per shader part) under the root, in the order they first appear, and frees the shared shapes it baked from. */
function mergeByMaterial(
  root: Group,
  deferred: readonly Deferred[],
  sources: ReadonlyMap<string, BufferGeometry>,
): void {
  root.updateMatrixWorld(true);
  const baked = new Map<string, { readonly material: Material; readonly geometries: BufferGeometry[] }>();
  const local = new Matrix4();
  for (const { part, pivot, material, group: name, geometry, copies } of deferred) {
    const group = baked.get(name) ?? { material, geometries: [] };
    if (copies === undefined) {
      local.compose(
        new Vector3(...part.shapePosition),
        new Quaternion().setFromEuler(new Euler(...part.shapeRotation)),
        new Vector3(...part.scale),
      );
      group.geometries.push(bake(geometry, local.premultiply(pivot.matrixWorld)));
    } else {
      for (const placement of copies)
        group.geometries.push(bake(geometry, placement.clone().premultiply(pivot.matrixWorld)));
    }
    baked.set(name, group);
  }
  for (const [name, { material, geometries }] of baked) {
    const merged = join(geometries);
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, material);
    mesh.name = name;
    root.add(mesh);
  }
  for (const geometry of sources.values()) geometry.dispose();
}
