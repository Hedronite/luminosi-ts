import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { generatedObjects } from "./generated/objects.js";
import {
  MAX_COPIES,
  MAX_OPERATION_TRIANGLES,
  MAX_PART_TRIANGLES,
  migrateObjectSpec,
  objectSpecV1Schema,
  parseObjectSpec,
  safeParseObjectSpec,
  type ObjectSpecV1,
} from "./spec.js";
import { dressWatchSpec } from "./specs/dressWatch.js";

type Raw = Record<string, unknown>;
type Point2 = readonly [number, number];
type Point3 = readonly [number, number, number];

/** A spec with one material and the given parts, as JSON would deliver it. */
const specOf = (version: number, parts: readonly Raw[]): Raw => ({
  format: "lts-object-spec",
  version,
  id: "your-thing",
  name: "Your thing",
  materials: { body: { preset: "matte" } },
  parts: parts.map((part, i) => ({ id: `part-${String(i)}`, material: "body", ...part })),
});

const accepts = (input: unknown): boolean => safeParseObjectSpec(input).success;

/** A finite double; never -0, which JSON cannot carry (it writes 0), so no spec delivered as JSON holds one. */
const num = (min: number, max: number) => fc.double({ min, max, noNaN: true, noDefaultInfinity: true }).map((value) => (Object.is(value, -0) ? 0 : value));

/** Points on a circle at evenly spaced angles: none repeats, and together they enclose an area. */
const ring = (count: number, radius: number, [cx, cy]: Point2 = [0, 0]): Point2[] =>
  Array.from({ length: count }, (_, i): Point2 => [cx + radius * Math.cos((2 * Math.PI * i) / count), cy + radius * Math.sin((2 * Math.PI * i) / count)]);

/** A straight run of `count` points one unit apart along x. */
const line = (count: number): Point3[] => Array.from({ length: count }, (_, i): Point3 => [i * 0.1, 0, 0]);

const outlineArb = (maxPoints: number, minRadius: number, maxRadius: number) =>
  fc
    .tuple(fc.integer({ min: 3, max: maxPoints }), num(minRadius, maxRadius), num(0, 1))
    .map(([count, radius, phase]) => Array.from({ length: count }, (_, i): Point2 => [radius * Math.cos(((i + phase) * 2 * Math.PI) / count), radius * Math.sin(((i + phase) * 2 * Math.PI) / count)]));

const step = fc.tuple(num(-1, 1), num(-1, 1), num(-1, 1)).filter(([x, y, z]) => Math.hypot(x, y, z) > 0.01);

const pathArb = (closedAllowed: boolean) =>
  fc
    .record({
      start: fc.tuple(num(-5, 5), num(-5, 5), num(-5, 5)),
      steps: fc.array(step, { minLength: 1, maxLength: 20 }),
      closed: closedAllowed ? fc.boolean() : fc.constant(false),
      kind: fc.constantFrom("polyline", "catmull-rom"),
      tension: num(0, 1),
      segments: fc.integer({ min: 2, max: 200 }),
    })
    .map(({ start, steps, closed, kind, tension, segments }) => {
      const points = steps.reduce<Point3[]>((all, [x, y, z]) => {
        const [lx, ly, lz] = all[all.length - 1] ?? start;
        return [...all, [lx + x, ly + y, lz + z]];
      }, [start]);
      return kind === "polyline" ? { kind, points, closed } : { kind, points, closed, tension, segments };
    })
    .filter(({ points, closed }) => !closed || (points.length >= 3 && JSON.stringify(points[0]) !== JSON.stringify(points[points.length - 1])));

const extrudeArb = fc.record(
  {
    type: fc.constant("extrude"),
    profile: outlineArb(64, 1, 3),
    holes: fc.array(outlineArb(16, 0.05, 0.2), { maxLength: 8 }),
    depth: num(0.01, 5),
    bevel: fc.record({ thickness: num(0.001, 0.2), size: num(0.001, 0.2), segments: fc.integer({ min: 1, max: 8 }) }),
  },
  { requiredKeys: ["type", "profile", "depth"] },
);
const sweepArb = fc.record({ type: fc.constant("sweep"), profile: outlineArb(32, 0.05, 0.5), path: pathArb(false) });
const tubeArb = fc.record({ type: fc.constant("tube"), path: pathArb(true), radius: num(0.01, 1), radialSegments: fc.integer({ min: 3, max: 64 }) });
const boxArb = fc.record({ type: fc.constant("box"), size: fc.tuple(num(0.01, 3), num(0.01, 3), num(0.01, 3)) });
const repeatArb = fc.oneof(
  fc.record({ kind: fc.constant("linear"), count: fc.integer({ min: 2, max: 64 }), offset: fc.tuple(num(-2, 2), num(-2, 2), num(-2, 2)) }),
  fc.record({ kind: fc.constant("radial"), count: fc.integer({ min: 2, max: 64 }), axis: fc.constantFrom("x", "y", "z"), arc: num(0.01, 2 * Math.PI) }, { requiredKeys: ["kind", "count", "axis"] }),
);

/** Parses, writes as JSON and parses again: the same spec comes back. */
const roundTrips = (raw: Raw): void => {
  const spec = parseObjectSpec(raw);
  expect(parseObjectSpec(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
};

describe("ObjectSpec version 2 round trips", () => {
  it.each([
    ["extrude", extrudeArb],
    ["sweep", sweepArb],
    ["tube", tubeArb],
  ] as const)("%s, on its own and repeated", (_, shapeArb) => {
    expect(() => {
      fc.assert(
        fc.property(shapeArb, fc.option(repeatArb, { nil: undefined }), (shape, repeat) => {
          roundTrips(specOf(2, [{ shape, ...(repeat === undefined ? {} : { repeat: { ...repeat, count: Math.min(repeat.count, 4) } }) }]));
        }),
        { numRuns: 100 },
      );
    }).not.toThrow();
  });

  it("repeat, linear and radial, on a version 1 shape", () => {
    expect(() => {
      fc.assert(
        fc.property(boxArb, repeatArb, (shape, repeat) => {
          roundTrips(specOf(2, [{ shape, repeat }]));
        }),
        { numRuns: 200 },
      );
    }).not.toThrow();
  });
});

/** A version 1 spec: a few parts of version 1 shapes, nested, with transforms and sockets. */
const versionOneArb = fc
  .array(
    fc.record({
      shape: fc.oneof(
        boxArb,
        fc.record({ type: fc.constant("sphere"), radius: num(0.01, 2) }),
        fc.record({ type: fc.constant("cylinder"), radiusTop: num(0.01, 1), radiusBottom: num(0, 1), height: num(0.01, 2), segments: fc.integer({ min: 3, max: 64 }) }),
        fc.record({ type: fc.constant("torus"), radius: num(0.1, 2), tube: num(0.01, 0.5) }),
        fc.record({ type: fc.constant("primitive"), id: fc.constantFrom("platonic-cube", "platonic-icosahedron") }),
      ),
      position: fc.tuple(num(-3, 3), num(-3, 3), num(-3, 3)),
      rotation: fc.tuple(num(-4, 4), num(-4, 4), num(-4, 4)),
      scale: fc.tuple(num(0.1, 3), num(0.1, 3), num(0.1, 3)),
      nested: fc.boolean(),
    }),
    { minLength: 1, maxLength: 8 },
  )
  .map((parts): Raw => ({
    ...specOf(
      1,
      parts.map(({ nested, ...part }, i) => (nested && i > 0 ? { ...part, parent: `part-${String(i - 1)}` } : part)),
    ),
    sockets: [{ id: "mount", parent: "part-0", position: [0, 1, 0] }],
  }));

describe("migration from version 1", () => {
  it("is a pure function: only the version moves, the input is untouched, and version 1 reads back the same", () => {
    fc.assert(
      fc.property(versionOneArb, (raw) => {
        const v1 = objectSpecV1Schema.parse(raw);
        const before = structuredClone(v1);
        const v2 = migrateObjectSpec(Object.freeze(v1));
        expect(v1).toEqual(before);
        expect(v2).toEqual({ ...before, version: 2 });
        expect(objectSpecV1Schema.parse({ ...v2, version: 1 })).toEqual(before);
      }),
      { numRuns: 200 },
    );
  });

  it("is what parseObjectSpec does, and version 2 reads the same document the same way", () => {
    fc.assert(
      fc.property(versionOneArb, (raw) => {
        const migrated = migrateObjectSpec(objectSpecV1Schema.parse(raw));
        expect(parseObjectSpec(raw)).toEqual(migrated);
        expect(parseObjectSpec({ ...raw, version: 2 })).toEqual(migrated);
      }),
      { numRuns: 200 },
    );
  });

  it("keeps version 1 strict: no operation and no repeat", () => {
    const operations: readonly Raw[] = [
      { type: "extrude", profile: ring(4, 1), depth: 1 },
      { type: "sweep", profile: ring(4, 0.1), path: { kind: "polyline", points: line(3) } },
      { type: "tube", path: { kind: "polyline", points: line(3) }, radius: 0.1 },
    ];
    for (const shape of operations) {
      expect(accepts(specOf(1, [{ shape }]))).toBe(false);
      expect(accepts(specOf(2, [{ shape }]))).toBe(true);
    }
    const repeated = { shape: { type: "box", size: [1, 1, 1] }, repeat: { kind: "linear", count: 2, offset: [1, 0, 0] } };
    const result = objectSpecV1Schema.safeParse(specOf(1, [repeated]));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain("repeat needs version 2");
    expect(accepts(specOf(2, [repeated]))).toBe(true);
  });

  it("reads every version 1 object in the library unchanged, as written", () => {
    expect(generatedObjects.length).toBeGreaterThan(0);
    for (const { id, spec: raw } of generatedObjects) {
      const v1 = objectSpecV1Schema.safeParse(raw);
      expect(v1.success ? id : `${id} is not a valid version 1 spec`).toBe(id);
      if (!v1.success) continue;
      expect(parseObjectSpec(raw)).toEqual({ ...v1.data, version: 2 });
    }
  });

  it("reads the dress watch as the version 1 spec it is", () => {
    const watch = dressWatchSpec();
    const v1: ObjectSpecV1 = objectSpecV1Schema.parse({ ...watch, version: 1 });
    expect(migrateObjectSpec(v1)).toEqual(watch);
  });
});

describe("version 2 bounds", () => {
  const extrude = (fields: Raw): Raw => specOf(2, [{ shape: { type: "extrude", profile: ring(4, 1), depth: 1, ...fields } }]);
  const sweep = (fields: Raw): Raw => specOf(2, [{ shape: { type: "sweep", profile: ring(4, 0.1), path: { kind: "polyline", points: line(3) }, ...fields } }]);
  const tube = (path: Raw, fields: Raw = {}): Raw => specOf(2, [{ shape: { type: "tube", path, radius: 0.1, ...fields } }]);
  const repeats = {
    linear: (count: number): Raw => ({ kind: "linear", count, offset: [1, 0, 0] }),
    radial: (count: number): Raw => ({ kind: "radial", count, axis: "y" }),
  };

  it.each(["linear", "radial"] as const)("bounds %s repeat at 2 to 64 copies a part", (kind) => {
    const repeated = (count: number): Raw => specOf(2, [{ shape: { type: "box", size: [1, 1, 1] }, repeat: repeats[kind](count) }]);
    expect(accepts(repeated(64))).toBe(true);
    expect(accepts(repeated(65))).toBe(false);
    expect(accepts(repeated(2))).toBe(true);
    expect(accepts(repeated(1))).toBe(false);
  });

  it(`bounds repeat at ${String(MAX_COPIES)} copies a spec`, () => {
    const full = Array.from({ length: MAX_COPIES / 64 }, () => ({ shape: { type: "box", size: [1, 1, 1] }, repeat: { kind: "linear", count: 64, offset: [1, 0, 0] } }));
    expect(accepts(specOf(2, full))).toBe(true);
    expect(accepts(specOf(2, [...full, { shape: { type: "box", size: [1, 1, 1] }, repeat: { kind: "linear", count: 2, offset: [1, 0, 0] } }]))).toBe(false);
  });

  it("bounds an extrude's outlines, holes and bevel", () => {
    expect(accepts(extrude({ profile: ring(256, 1) }))).toBe(true);
    expect(accepts(extrude({ profile: ring(257, 1) }))).toBe(false);
    const hole = (count: number, i: number): Point2[] => ring(count, 0.05, [-0.6 + 0.15 * i, 0]);
    expect(accepts(extrude({ holes: Array.from({ length: 8 }, (_, i) => hole(3, i)) }))).toBe(true);
    expect(accepts(extrude({ holes: Array.from({ length: 9 }, (_, i) => hole(3, i)) }))).toBe(false);
    expect(accepts(extrude({ holes: [hole(128, 0)] }))).toBe(true);
    expect(accepts(extrude({ holes: [hole(129, 0)] }))).toBe(false);
    // 256 + 8 × 96 = 1024 outline points in all, then one more.
    const many = (last: number): Raw => extrude({ profile: ring(256, 1), holes: Array.from({ length: 8 }, (_, i) => hole(i === 7 ? last : 96, i)) });
    expect(accepts(many(96))).toBe(true);
    expect(accepts(many(97))).toBe(false);
    expect(accepts(extrude({ bevel: { thickness: 0.1, size: 0.1, segments: 8 } }))).toBe(true);
    expect(accepts(extrude({ bevel: { thickness: 0.1, size: 0.1, segments: 9 } }))).toBe(false);
  });

  it("bounds a sweep's profile and a path's points and segments", () => {
    expect(accepts(sweep({ profile: ring(128, 0.1) }))).toBe(true);
    expect(accepts(sweep({ profile: ring(129, 0.1) }))).toBe(false);
    expect(accepts(tube({ kind: "polyline", points: line(256) }))).toBe(true);
    expect(accepts(tube({ kind: "polyline", points: line(257) }))).toBe(false);
    expect(accepts(tube({ kind: "catmull-rom", points: line(4), segments: 1024 }))).toBe(true);
    expect(accepts(tube({ kind: "catmull-rom", points: line(4), segments: 1025 }))).toBe(false);
    expect(accepts(tube({ kind: "polyline", points: line(3) }, { radialSegments: 64 }))).toBe(true);
    expect(accepts(tube({ kind: "polyline", points: line(3) }, { radialSegments: 65 }))).toBe(false);
  });

  it(`bounds what one part draws at ${String(MAX_PART_TRIANGLES)} triangles`, () => {
    // A tube of 1024 segments and 64 sides draws exactly the most a part may.
    expect(accepts(tube({ kind: "catmull-rom", points: line(4), segments: 1024 }, { radialSegments: 64 }))).toBe(true);
    // A custom mesh of 43,691 triangles, three times over, draws one more than that.
    const mesh = (triangles: number): Raw => ({ type: "mesh", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: Array.from({ length: 3 * triangles }, (_, i) => i % 3) });
    const copies = (triangles: number, count: number): Raw => specOf(2, [{ shape: mesh(triangles), repeat: { kind: "linear", count, offset: [1, 0, 0] } }]);
    expect(3 * 43_691).toBe(MAX_PART_TRIANGLES + 1);
    expect(accepts(copies(43_690, 3))).toBe(true);
    expect(accepts(copies(43_691, 3))).toBe(false);
  });

  it(`bounds what the parts with operations or repeats draw together at ${String(MAX_OPERATION_TRIANGLES)} triangles`, () => {
    const full = { shape: { type: "tube", path: { kind: "catmull-rom", points: line(4), segments: 1024 }, radius: 0.1, radialSegments: 64 } };
    expect(accepts(specOf(2, [full, full]))).toBe(true);
    expect(accepts(specOf(2, [full, full, { shape: { type: "tube", path: { kind: "polyline", points: line(2) }, radius: 0.1, radialSegments: 3 } }]))).toBe(false);
    // Version 1 parts are bounded by their shapes alone, as they always were.
    expect(accepts(specOf(2, [full, full, { shape: { type: "box", size: [1, 1, 1] } }]))).toBe(true);
  });

  it("rejects degenerate outlines and paths, which would build NaN", () => {
    expect(accepts(extrude({ profile: [[0, 0], [1, 0], [2, 0]] }))).toBe(false);
    expect(accepts(extrude({ profile: [[0, 0], [1, 0], [1, 0], [0, 1]] }))).toBe(false);
    expect(accepts(extrude({ profile: [[0, 0], [1, 0], [0, 1], [0, 0]] }))).toBe(false);
    expect(accepts(tube({ kind: "polyline", points: [[0, 0, 0], [0, 0, 0], [1, 0, 0]] }))).toBe(false);
    expect(accepts(tube({ kind: "polyline", points: [[0, 0, 0], [1, 0, 0], [0, 0, 0]], closed: true }))).toBe(false);
    expect(accepts(tube({ kind: "polyline", points: [[0, 0, 0], [1, 0, 0]], closed: true }))).toBe(false);
    expect(accepts(sweep({ path: { kind: "polyline", points: line(3), closed: true } }))).toBe(false);
  });
});
