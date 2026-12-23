// The solids renderer's own contract: one icon per primitive, a fixed grid, deterministic output, and no colour anywhere.
import { describe, expect, it } from "vitest";
import { primitive, primitiveIds } from "@hedronite/lts-primitives";
import { solidIcon, solidIconFrom, solidIcons, viewRotate } from "./solids.js";

const EDGE_ON = 1e-9;

/** Each face loop rotated by its own seeded start (not one seed for the whole solid). */
const rotatedPerFace = (faces: readonly (readonly number[])[], seed: number): readonly (readonly number[])[] =>
  faces.map((face, faceIndex) => {
    const at = (seed + faceIndex * 7 + 3) % Math.max(face.length, 1);
    return [...face.slice(at), ...face.slice(0, at)];
  });

const points = (d: string): readonly (readonly [number, number])[] => {
  const pairs: [number, number][] = [];
  for (const match of d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) pairs.push([Number(match[1]), Number(match[2])]);
  return pairs;
};

describe("the solids renderer", () => {
  it("gives one icon per primitive id, and no more", () => {
    const icons = solidIcons();
    expect(icons.map((icon) => icon.id)).toEqual([...primitiveIds]);
    expect(new Set(icons.map((icon) => icon.importName)).size).toBe(icons.length);
  });

  it("draws the cube with three visible faces and nine edges", () => {
    const cube = solidIcon("platonic-cube");
    expect(cube.viewBox).toBe("0 0 64 64");
    // Two shading steps are in view (the top and the two sides), and the edges are one path after them.
    expect(cube.paths).toHaveLength(3);
    const edges = cube.paths.at(-1)?.d ?? "";
    expect(points(edges)).toHaveLength(18);
    expect(cube.paint).toMatchObject({ fill: "none", stroke: "currentColor", strokeWidth: "1.5" });
  });

  it("draws the tetrahedron with at least two filled faces, not a flat triangle", () => {
    const tetra = solidIcon("platonic-tetrahedron");
    const filled = tetra.paths.filter((path) => path.fill === "currentColor");
    expect(filled.length).toBeGreaterThanOrEqual(2);
    expect(tetra.paths.length).toBeGreaterThan(filled.length);
  });

  it("draws an edge-on face as nothing at all", () => {
    const id = "archimedean-rhombicuboctahedron";
    const { vertices, faces } = primitive(id);
    const facing = faces.filter((face) => Math.abs(normalOf(vertices, face)[2]) >= EDGE_ON);
    expect(facing.length).toBeGreaterThan(0);
    expect(JSON.stringify(solidIconFrom(id, { vertices, faces: facing }))).toBe(JSON.stringify(solidIcon(id)));
  });

  it("hides a synthetic face whose normal is edge-on in view space", () => {
    const id = "platonic-cube";
    const { vertices, faces } = primitive(id);
    const extra: [number, number, number][] = [
      [0, 25, 48],
      [10, 25, 48],
      [0, 35, 48 + (10 * 48) / 25],
    ];
    const allVertices = [...vertices, ...extra];
    const synthetic = [vertices.length, vertices.length + 1, vertices.length + 2];
    expect(Math.abs(normalOf(allVertices, synthetic)[2])).toBeLessThan(EDGE_ON);
    const withSynthetic = solidIconFrom(id, { vertices: allVertices, faces: [...faces, synthetic] });
    const withoutSynthetic = solidIconFrom(id, { vertices: allVertices, faces });
    expect(JSON.stringify(withoutSynthetic)).toBe(JSON.stringify(withSynthetic));
    expect(JSON.stringify(solidIconFrom(id, { vertices: allVertices, faces: [synthetic] })).length).toBeLessThan(
      JSON.stringify(withSynthetic).length,
    );
  });

  it("is unchanged when each face loop starts at another vertex, across 41 seeds", () => {
    const base = JSON.stringify(solidIcons());
    for (let seed = 0; seed < 41; seed += 1) {
      const rotatedIcons = primitiveIds.map((id) => {
        const { vertices, faces } = primitive(id);
        return solidIconFrom(id, { vertices, faces: rotatedPerFace(faces, seed) });
      });
      expect(JSON.stringify(rotatedIcons), `seed ${String(seed)}`).toBe(base);
    }
  });

  it("keeps every point on the 64-unit grid, inside it", () => {
    for (const icon of solidIcons()) {
      expect(icon.viewBox).toBe("0 0 64 64");
      for (const path of icon.paths) {
        for (const [x, y] of points(path.d)) {
          expect(x, `${icon.id} x`).toBeGreaterThanOrEqual(0);
          expect(x, `${icon.id} x`).toBeLessThanOrEqual(64);
          expect(y, `${icon.id} y`).toBeGreaterThanOrEqual(0);
          expect(y, `${icon.id} y`).toBeLessThanOrEqual(64);
        }
      }
    }
  });

  it("never writes a colour: the paint is a token or a number", () => {
    const text = JSON.stringify(solidIcons());
    expect(text).not.toMatch(/#[0-9a-f]{3,8}|rgb\(|hsl\(|oklch\(/i);
    const paints = solidIcons().flatMap((icon) => [icon.paint, ...icon.paths]);
    expect(paints.flatMap((paint) => [paint.fill ?? "none", paint.stroke ?? "none"])).not.toContain(
      expect.not.stringMatching(/^(currentColor|none)$/),
    );
  });

  it("is deterministic: the same id renders the same bytes", () => {
    for (const id of primitiveIds) {
      expect(JSON.stringify(solidIcon(id))).toBe(JSON.stringify(solidIcon(id)));
    }
  });
});

/** The view-space normal of a face, the same Newell sum and `viewRotate` the renderer uses. */
function normalOf(
  vertices: readonly (readonly number[])[],
  face: readonly number[],
): readonly [number, number, number] {
  const rotate = (v: readonly number[]): readonly [number, number, number] =>
    viewRotate([v[0] ?? 0, v[1] ?? 0, v[2] ?? 0]);
  const at = face.map((index) => rotate(vertices[index] ?? [0, 0, 0]));
  let x = 0;
  let y = 0;
  let z = 0;
  at.forEach((a, i) => {
    const b = at[(i + 1) % at.length] ?? [0, 0, 0];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}
