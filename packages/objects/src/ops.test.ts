import { primitive, primitiveIds } from "@hedronite/lts-primitives";
import { createPolyhedronGeometry, disposeObject } from "@hedronite/lts-primitives/three";
import { neutral } from "@hedronite/lts-tokens";
import { Box3, Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { createObjectFromSpec, usesOps } from "./fromSpec.js";
import { simplexGlyphs } from "./generated/glyphs.js";
import { simplexMaxima } from "./generated/glyphMaxima.js";
import { decodeGlyph, specOps } from "./ops.js";
import {
  MAX_PART_TRIANGLES,
  PRIMITIVE_TRIANGLES,
  capTriangles,
  parseObjectSpec,
  shapeTriangles,
  type ObjectShape,
  type ObjectSpec,
} from "./spec.js";

type Raw = Record<string, unknown>;
type Point2 = readonly [number, number];
type Drawn = Mesh<BufferGeometry, Material | Material[]>;

const isDrawn = (object: Object3D): object is Drawn => object instanceof Mesh;

const meshes = (root: Object3D): Drawn[] => {
  const found: Drawn[] = [];
  root.traverse((object) => {
    if (isDrawn(object)) found.push(object);
  });
  return found;
};

/** The bounding box, from its vertices. */
const boundsOf = (geometry: BufferGeometry): Box3 => {
  geometry.computeBoundingBox();
  if (geometry.boundingBox === null) throw new Error("no bounding box");
  return geometry.boundingBox.clone();
};

const triangles = (geometry: BufferGeometry): number =>
  (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;

const specOf = (parts: readonly Raw[], materials: Raw = { body: { preset: "matte" } }): ObjectSpec =>
  parseObjectSpec({
    format: "lts-object-spec",
    version: 2,
    id: "your-thing",
    name: "Your thing",
    materials,
    parts: parts.map((part, i) => ({ id: `part-${String(i)}`, material: "body", ...part })),
  });

/** The one shape of a one-part spec, parsed (defaults filled in). */
const shapeOf = (raw: Raw): ObjectShape => {
  const [part] = specOf([{ shape: raw }]).parts;
  if (part === undefined) throw new Error("no part");
  return part.shape;
};

const ring = (count: number, radius: number, [cx, cy]: Point2 = [0, 0]): Point2[] =>
  Array.from({ length: count }, (_, i): Point2 => [
    cx + radius * Math.cos((2 * Math.PI * i) / count),
    cy + radius * Math.sin((2 * Math.PI * i) / count),
  ]);

const corner = [
  [0, 0, 0],
  [3, 0, 0],
  [3, 1, 0],
];

const cases: readonly (readonly [string, Raw])[] = [
  ["a plain extrude", { type: "extrude", profile: ring(6, 1), depth: 0.5 }],
  [
    "an extrude with holes and a bevel",
    {
      type: "extrude",
      profile: ring(6, 1),
      holes: [ring(5, 0.3), ring(3, 0.2, [0.5, 0])],
      depth: 0.5,
      bevel: { thickness: 0.05, size: 0.04, segments: 3 },
    },
  ],
  ["a sweep along a polyline", { type: "sweep", profile: ring(5, 0.1), path: { kind: "polyline", points: corner } }],
  [
    "a sweep along a spline",
    {
      type: "sweep",
      profile: ring(7, 0.1),
      path: {
        kind: "catmull-rom",
        points: [
          [0, 0, 0],
          [1, 1, 0],
          [2, 0, 1],
        ],
        segments: 20,
      },
    },
  ],
  [
    "a tube along a polyline",
    { type: "tube", path: { kind: "polyline", points: corner }, radius: 0.1, radialSegments: 8 },
  ],
  [
    "a tube along a closed polyline",
    { type: "tube", path: { kind: "polyline", points: corner, closed: true }, radius: 0.1, radialSegments: 8 },
  ],
  [
    "a tube along a closed spline",
    {
      type: "tube",
      path: {
        kind: "catmull-rom",
        points: [
          [0, 0, 0],
          [1, 1, 0],
          [2, 0, 1],
        ],
        closed: true,
        segments: 30,
      },
      radius: 0.1,
    },
  ],
];

const build = (shape: ObjectShape): BufferGeometry => {
  if (shape.type === "extrude") return specOps.extrude(shape);
  if (shape.type === "sweep") return specOps.sweep(shape);
  if (shape.type === "tube") return specOps.tube(shape);
  if (shape.type === "text") return specOps.text(shape);
  throw new Error(`${shape.type} is not an operation`);
};

const finite = (geometry: BufferGeometry): boolean =>
  ["position", "normal"].every((name) =>
    Array.from(geometry.getAttribute(name).array).every((value) => Number.isFinite(value)),
  );

describe("the geometry operations", () => {
  it.each(cases)("build %s into finite geometry with exactly the triangles the schema bounds", (_, raw) => {
    const shape = shapeOf(raw);
    const geometry = build(shape);
    expect(finite(geometry)).toBe(true);
    expect(triangles(geometry)).toBe(shapeTriangles(shape));
    geometry.dispose();
  });

  it("extrudes along +z from 0 to its depth, and a bevel grows it by its thickness and size", () => {
    const plain = build(shapeOf({ type: "extrude", profile: ring(4, 1), depth: 0.5 }));
    const box = boundsOf(plain);
    expect(box.min.z).toBeCloseTo(0, 6);
    expect(box.max.z).toBeCloseTo(0.5, 6);
    expect(box.max.x).toBeCloseTo(1, 6);
    const bevelled = build(
      shapeOf({ type: "extrude", profile: ring(4, 1), depth: 0.5, bevel: { thickness: 0.1, size: 0.05, segments: 2 } }),
    );
    const grown = boundsOf(bevelled);
    expect(grown.min.z).toBeCloseTo(-0.1, 6);
    expect(grown.max.z).toBeCloseTo(0.6, 6);
    expect(grown.max.x).toBeGreaterThan(1);
    // A bevel's size moves a square's corner out along its diagonal: by size × √2 at most.
    expect(grown.max.x).toBeLessThanOrEqual(1 + 0.05 * Math.SQRT2 + 1e-6);
    plain.dispose();
    bevelled.dispose();
  });

  it("puts every ring of a tube at its radius around a centre on the path", () => {
    const radial = 8;
    for (const path of [
      { kind: "polyline", points: corner },
      {
        kind: "catmull-rom",
        points: [
          [0, 0, 0],
          [1, 1, 0],
          [2, 0, 1],
        ],
        segments: 30,
      },
    ]) {
      const geometry = build(shapeOf({ type: "tube", path, radius: 0.1, radialSegments: radial }));
      const position = geometry.getAttribute("position");
      const rings = position.count / (radial + 1);
      for (let r = 0; r < rings; r += 1) {
        const centre = new Vector3();
        for (let k = 0; k < radial; k += 1)
          centre.add(new Vector3().fromBufferAttribute(position, r * (radial + 1) + k));
        centre.divideScalar(radial);
        for (let k = 0; k <= radial; k += 1)
          expect(new Vector3().fromBufferAttribute(position, r * (radial + 1) + k).distanceTo(centre)).toBeCloseTo(
            0.1,
            5,
          );
      }
      geometry.dispose();
    }
  });

  it("samples a polyline at its vertices, so a corner stays sharp even where the edges differ in length", () => {
    const radial = 8;
    const geometry = build(
      shapeOf({ type: "tube", path: { kind: "polyline", points: corner }, radius: 0.1, radialSegments: radial }),
    );
    const position = geometry.getAttribute("position");
    const centres = Array.from({ length: 3 }, (_, r) => {
      const centre = new Vector3();
      for (let k = 0; k < radial; k += 1) centre.add(new Vector3().fromBufferAttribute(position, r * (radial + 1) + k));
      return centre.divideScalar(radial).toArray();
    });
    for (const [centre, vertex] of centres.map((each, i) => [each, corner[i]] as const)) {
      expect(centre[0]).toBeCloseTo(vertex?.[0] ?? Number.NaN, 5);
      expect(centre[1]).toBeCloseTo(vertex?.[1] ?? Number.NaN, 5);
      expect(centre[2]).toBeCloseTo(vertex?.[2] ?? Number.NaN, 5);
    }
    geometry.dispose();
  });

  it("keeps a sweep within its path's reach: the profile's radius, mitred at a corner", () => {
    const geometry = build(
      shapeOf({ type: "sweep", profile: ring(5, 0.1), path: { kind: "polyline", points: corner } }),
    );
    const box = boundsOf(geometry);
    const reach = 0.1 * Math.SQRT2 + 1e-6;
    expect(
      box.min.toArray().every((value, i) => value >= Math.min(...corner.map((point) => point[i] ?? 0)) - reach),
    ).toBe(true);
    expect(
      box.max.toArray().every((value, i) => value <= Math.max(...corner.map((point) => point[i] ?? 0)) + reach),
    ).toBe(true);
    geometry.dispose();
  });

  it(`bounds every primitive at ${String(PRIMITIVE_TRIANGLES)} triangles, the figure a repeated primitive is counted at`, () => {
    for (const id of primitiveIds) {
      const geometry = createPolyhedronGeometry(primitive(id), id);
      expect(triangles(geometry)).toBeLessThanOrEqual(PRIMITIVE_TRIANGLES);
      geometry.dispose();
    }
  });

  it(`builds a part at the triangle ceiling (${String(MAX_PART_TRIANGLES)}) to exactly that`, () => {
    const shape = shapeOf({
      type: "tube",
      path: {
        kind: "catmull-rom",
        points: [
          [0, 0, 0],
          [1, 0, 0],
          [2, 1, 0],
          [3, 1, 1],
        ],
        segments: 1024,
      },
      radius: 0.1,
      radialSegments: 64,
    });
    const geometry = build(shape);
    expect(triangles(geometry)).toBe(MAX_PART_TRIANGLES);
    expect(finite(geometry)).toBe(true);
    geometry.dispose();
  });
});

describe("createObjectFromSpec with operations and repeats", () => {
  const extrude = { type: "extrude", profile: ring(6, 0.2), depth: 0.1 };
  const tube = { type: "tube", path: { kind: "polyline", points: corner }, radius: 0.05 };

  it("says when a spec needs the operations, and refuses to build one without them", () => {
    const withOps = specOf([{ shape: extrude }]);
    const without = specOf([
      { shape: { type: "box", size: [1, 1, 1] }, repeat: { kind: "linear", count: 2, offset: [1, 0, 0] } },
    ]);
    expect(usesOps(withOps)).toBe(true);
    expect(usesOps(without)).toBe(false);
    expect(() => createObjectFromSpec(withOps)).toThrow(/extrude shape needs the geometry operations/);
    const built = createObjectFromSpec(without);
    expect(meshes(built)).toHaveLength(2);
    disposeObject(built);
  });

  it("places linear copies a further offset along each, named after the part", () => {
    const built = createObjectFromSpec(
      specOf([
        {
          shape: { type: "box", size: [0.1, 0.1, 0.1] },
          shapePosition: [0, 1, 0],
          repeat: { kind: "linear", count: 3, offset: [0.5, 0, 0] },
        },
      ]),
      { ops: specOps },
    );
    expect(meshes(built).map((mesh) => mesh.name)).toEqual(["part-0", "part-0#1", "part-0#2"]);
    const at = meshes(built).map((mesh) =>
      mesh
        .getWorldPosition(new Vector3())
        .toArray()
        .map((value) => Math.round(value * 1e6) / 1e6),
    );
    expect(at).toEqual([
      [0, 1, 0],
      [0.5, 1, 0],
      [1, 1, 0],
    ]);
    disposeObject(built);
  });

  it("turns radial copies about the pivot's axis, the arc shared evenly", () => {
    const built = createObjectFromSpec(
      specOf([
        {
          shape: { type: "box", size: [0.1, 0.1, 0.1] },
          shapePosition: [1, 0, 0],
          repeat: { kind: "radial", count: 4, axis: "y" },
        },
      ]),
    );
    const at = meshes(built).map((mesh) =>
      mesh
        .getWorldPosition(new Vector3())
        .toArray()
        .map((value) => Math.round(value * 1e6) / 1e6 + 0),
    );
    expect(at).toEqual([
      [1, 0, 0],
      [0, 0, -1],
      [-1, 0, 0],
      [0, 0, 1],
    ]);
    disposeObject(built);
  });

  it("shares one geometry among a part's copies", () => {
    const built = createObjectFromSpec(specOf([{ shape: extrude, repeat: { kind: "radial", count: 5, axis: "z" } }]), {
      ops: specOps,
    });
    expect(new Set(meshes(built).map((mesh) => mesh.geometry)).size).toBe(1);
    disposeObject(built);
  });

  it("still merges to one mesh per material, copies and operations baked in, with the same triangles and bounds", () => {
    const spec = specOf(
      [
        { shape: extrude, material: "body", repeat: { kind: "radial", count: 6, axis: "z" } },
        { shape: tube, material: "trim", repeat: { kind: "linear", count: 3, offset: [0, 0, 0.3] } },
        {
          shape: {
            type: "sweep",
            profile: ring(4, 0.05),
            path: {
              kind: "catmull-rom",
              points: [
                [0, 0, 0],
                [1, 1, 0],
                [2, 0, 0],
              ],
              segments: 16,
            },
          },
          material: "trim",
          parent: "part-0",
          position: [0, 0, 1],
        },
        {
          shape: { type: "box", size: [0.2, 0.2, 0.2] },
          material: "body",
          repeat: { kind: "linear", count: 4, offset: [0.3, 0, 0] },
        },
      ],
      { body: { preset: "matte" }, trim: { preset: "metal" } },
    );
    const parts = createObjectFromSpec(spec, { ops: specOps });
    const merged = createObjectFromSpec(spec, { ops: specOps, merge: "material" });
    expect(meshes(parts)).toHaveLength(6 + 3 + 1 + 4);
    expect(meshes(merged).map((mesh) => mesh.name)).toEqual(["material:body", "material:trim"]);
    const sum = (root: Object3D): number => meshes(root).reduce((total, mesh) => total + triangles(mesh.geometry), 0);
    expect(sum(merged)).toBe(sum(parts));
    // Precise: from the vertices, since a turned copy's own bounding box, turned, is larger than the copy.
    const before = new Box3().setFromObject(parts, true);
    const after = new Box3().setFromObject(merged, true);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-5);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-5);
    disposeObject(parts);
    disposeObject(merged);
  });

  it("is fully freed by disposeObject, each geometry and material once, merged or not", () => {
    for (const merge of [undefined, "material"] as const) {
      const spec = specOf([
        { shape: extrude, repeat: { kind: "radial", count: 3, axis: "z" } },
        { shape: tube },
        { shape: { type: "sweep", profile: ring(4, 0.05), path: { kind: "polyline", points: corner } } },
      ]);
      const built = createObjectFromSpec(spec, { ops: specOps, ...(merge === undefined ? {} : { merge }) });
      const resources = new Set<BufferGeometry | Material>();
      for (const mesh of meshes(built)) {
        resources.add(mesh.geometry);
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material);
      }
      const spies = [...resources].map((resource) => {
        const spy = vi.fn();
        resource.addEventListener("dispose", spy);
        return spy;
      });
      disposeObject(built);
      for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    }
  });

  it("builds under any palette", () => {
    const built = createObjectFromSpec(specOf([{ shape: tube }]), { ops: specOps, palette: neutral.scene });
    expect(new Box3().setFromObject(built).isEmpty()).toBe(false);
    disposeObject(built);
  });
});

describe("text", () => {
  const textShape = (fields: Raw) => {
    const shape = shapeOf({ type: "text", text: "A", ...fields });
    if (shape.type !== "text") throw new Error("not text");
    return shape;
  };
  const glyphOf = (char: string) => decodeGlyph(simplexGlyphs[char.charCodeAt(0) - 32] ?? "");
  const turnsOf = (char: string): number =>
    glyphOf(char).strokes.reduce((total, stroke) => {
      const points = stroke.map(([x, y]) => new Vector3(x, y, 0));
      return (
        total +
        points.filter(
          (point, i) =>
            i > 0 &&
            i < points.length - 1 &&
            new Vector3()
              .subVectors(point, points[i - 1] ?? point)
              .angleTo(new Vector3().subVectors(points[i + 1] ?? point, point)) >
              (simplexMaxima.sharpTurnDegrees * Math.PI) / 180,
        ).length
      );
    }, 0);
  /** What one character draws: a tube along each segment, a round at each stroke end and at each sharp turn. */
  const expected = (char: string, radial: number): number => {
    const { strokes } = glyphOf(char);
    const segments = strokes.reduce((total, stroke) => total + stroke.length - 1, 0);
    return 2 * radial * segments + capTriangles(radial) * (2 * strokes.length + turnsOf(char));
  };

  it("decodes the glyphs it holds: space draws nothing, A is three strokes, ~ two", () => {
    expect(simplexGlyphs).toHaveLength(95);
    expect(glyphOf(" ")).toEqual({ left: -8, right: 8, strokes: [] });
    expect(glyphOf("A")).toEqual({
      left: -9,
      right: 9,
      strokes: [
        [
          [0, -12],
          [-8, 9],
        ],
        [
          [0, -12],
          [8, 9],
        ],
        [
          [-5, 2],
          [5, 2],
        ],
      ],
    });
    expect(glyphOf("~").strokes).toHaveLength(2);
  });

  it("holds maxima that are the glyphs' own: the most strokes, segments and sharp turns of any one", () => {
    const chars = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
    expect(Math.max(...chars.map((char) => glyphOf(char).strokes.length))).toBe(simplexMaxima.strokes);
    expect(
      Math.max(...chars.map((char) => glyphOf(char).strokes.reduce((total, stroke) => total + stroke.length - 1, 0))),
    ).toBe(simplexMaxima.segments);
    expect(Math.max(...chars.map(turnsOf))).toBe(simplexMaxima.joins);
  });

  it("builds every printable character into finite geometry with exactly its strokes, caps and joins, within the bound", () => {
    const wrong: string[] = [];
    for (let code = 33; code <= 126; code += 1) {
      const char = String.fromCharCode(code);
      for (const radialSegments of [3, 6, 12]) {
        const shape = textShape({ text: char, radialSegments });
        const geometry = build(shape);
        const drawn = triangles(geometry);
        if (!finite(geometry) || drawn !== expected(char, radialSegments) || drawn > shapeTriangles(shape))
          wrong.push(`${char} at ${String(radialSegments)} sides: ${String(drawn)}`);
        geometry.dispose();
      }
    }
    expect(wrong).toEqual([]);
  });

  it("builds a whole line within its bound, and a space adds nothing but its advance", () => {
    const line = textShape({ text: "Hello, World ~ 0123456789 @&#" });
    const geometry = build(line);
    expect(finite(geometry)).toBe(true);
    expect(triangles(geometry)).toBeLessThanOrEqual(shapeTriangles(line));
    const tight = build(textShape({ text: "AB" }));
    const spaced = build(textShape({ text: "A B" }));
    expect(triangles(spaced)).toBe(triangles(tight));
    expect(boundsOf(spaced).max.x - boundsOf(tight).max.x).toBeCloseTo((16 / 21) * 0.2, 6);
    for (const each of [geometry, tight, spaced]) each.dispose();
  });

  it("stands on the baseline at its size: a capital from y = 0 to the size, plus the stroke's radius", () => {
    const geometry = build(textShape({ text: "A", size: 1, radius: 0.05 }));
    const box = boundsOf(geometry);
    expect(box.min.y).toBeCloseTo(-0.05, 5);
    expect(box.max.y).toBeCloseTo(1.05, 5);
    expect(box.min.z).toBeCloseTo(-0.05, 5);
    expect(box.max.z).toBeCloseTo(0.05, 5);
    geometry.dispose();
  });

  it("aligns about x = 0, and spacing widens each gap by its share of the size", () => {
    const at = (fields: Raw) => {
      const geometry = build(textShape({ text: "AVA", size: 1, ...fields }));
      const box = boundsOf(geometry);
      geometry.dispose();
      return box;
    };
    const left = at({ align: "left" });
    const center = at({ align: "center" });
    const right = at({ align: "right" });
    const width = (18 + 18 + 18) / 21;
    expect(center.min.x).toBeCloseTo(left.min.x - width / 2, 5);
    expect(right.max.x).toBeCloseTo(left.max.x - width, 5);
    expect(center.min.x + center.max.x).toBeCloseTo(0, 5);
    const spaced = at({ align: "left", spacing: 0.5 });
    expect(spaced.max.x - left.max.x).toBeCloseTo(2 * 0.5, 5);
  });

  it("merges with the other parts of its material, repeated or not", () => {
    const spec = specOf([
      { shape: { type: "text", text: "LTS", size: 0.2 }, repeat: { kind: "linear", count: 3, offset: [0, -0.3, 0] } },
      { shape: { type: "box", size: [1, 0.05, 0.05] } },
    ]);
    const parts = createObjectFromSpec(spec, { ops: specOps });
    const merged = createObjectFromSpec(spec, { ops: specOps, merge: "material" });
    expect(meshes(merged).map((mesh) => mesh.name)).toEqual(["material:body"]);
    const sum = (root: Object3D): number => meshes(root).reduce((total, mesh) => total + triangles(mesh.geometry), 0);
    expect(sum(merged)).toBe(sum(parts));
    disposeObject(parts);
    disposeObject(merged);
  });
});
