// The solids renderer's own contract: one icon per primitive, a fixed grid, deterministic output, and no colour anywhere.
import { describe, expect, it } from "vitest";
import { primitive, primitiveIds } from "@hedronite/lts-primitives";
import { solidIcon, solidIconFrom, solidIcons } from "./solids.js";

const points = (d: string): readonly (readonly [number, number])[] => {
  const pairs: [number, number][] = [];
  for (const match of d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) pairs.push([Number(match[1]), Number(match[2])]);
  return pairs;
};

/** A face loop rotated to a seeded start: the order a primitive's data could arrive in on another host. */
const rotated = (faces: readonly (readonly number[])[], seed: number): readonly (readonly number[])[] =>
  faces.map((face) => {
    const at = seed % Math.max(face.length, 1);
    return [...face.slice(at), ...face.slice(0, at)];
  });

describe("the solids renderer", () => {
  it("gives one icon per primitive id, and no more", () => {
    const icons = solidIcons();
    expect(icons.map((icon) => icon.id)).toEqual([...primitiveIds]);
    expect(new Set(icons.map((icon) => icon.importName)).size).toBe(icons.length);
  });

  it("draws the cube as the isometric a cube is: three visible faces, nine edges", () => {
    const cube = solidIcon("platonic-cube");
    expect(cube.viewBox).toBe("0 0 64 64");
    // Two shading steps are in view (the top and the two sides), and the edges are one path after them.
    expect(cube.paths).toHaveLength(3);
    const edges = cube.paths.at(-1)?.d ?? "";
    expect(points(edges)).toHaveLength(18);
    expect(cube.paint).toMatchObject({ fill: "none", stroke: "currentColor", strokeWidth: "1.5" });
  });

  it("draws an edge-on face as nothing at all", () => {
    // The rhombicuboctahedron has six square faces whose normals lie in the view plane (R34 D1): filling them would shade
    // a zero-area shape, so the icon must be exactly what the same solid without them renders.
    const id = "archimedean-rhombicuboctahedron";
    const { vertices, faces } = primitive(id);
    const facing = faces.filter((face) => Math.abs(normalOf(vertices, face)[2]) >= 1e-9);
    expect(facing.length).toBe(faces.length - 6);
    expect(JSON.stringify(solidIconFrom(id, { vertices, faces: facing }))).toBe(JSON.stringify(solidIcon(id)));
  });

  it("is unchanged when a face loop starts at another vertex, for any seed", () => {
    const base = JSON.stringify(solidIcons());
    for (const seed of [1, 2, 3, 42, 1337]) {
      const rotatedIcons = primitiveIds.map((id) => {
        const { vertices, faces } = primitive(id);
        return solidIconFrom(id, { vertices, faces: rotated(faces, seed) });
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
    expect(paints.flatMap((paint) => [paint.fill ?? "none", paint.stroke ?? "none"])).not.toContain(expect.not.stringMatching(/^(currentColor|none)$/));
  });

  it("is deterministic: the same id renders the same bytes", () => {
    for (const id of primitiveIds) {
      expect(JSON.stringify(solidIcon(id))).toBe(JSON.stringify(solidIcon(id)));
    }
  });
});

/** The view-space normal of a face, the same Newell sum the renderer uses. */
function normalOf(vertices: readonly (readonly number[])[], face: readonly number[]): readonly [number, number, number] {
  const cos45 = Math.SQRT1_2;
  const cosPitch = Math.sqrt(2 / 3);
  const sinPitch = Math.sqrt(1 / 3);
  const rotate = (v: readonly number[]): readonly [number, number, number] => {
    const x = v[0] ?? 0;
    const y = v[1] ?? 0;
    const z = v[2] ?? 0;
    const x1 = x * cos45 + z * cos45;
    const z1 = -x * cos45 + z * cos45;
    return [x1, y * cosPitch - z1 * sinPitch, y * sinPitch + z1 * cosPitch];
  };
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
