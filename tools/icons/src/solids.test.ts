// The solids renderer's own contract: one icon per primitive, a fixed grid, deterministic output, and no colour anywhere.
import { describe, expect, it } from "vitest";
import { primitiveIds } from "@hedronite/lts-primitives";
import { solidIcon, solidIcons } from "./solids.js";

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

  it("draws the cube as the isometric a cube is: three visible faces, nine edges", () => {
    const cube = solidIcon("platonic-cube");
    expect(cube.viewBox).toBe("0 0 64 64");
    // Two shading steps are in view (the top and the two sides), and the edges are one path after them.
    expect(cube.paths).toHaveLength(3);
    const edges = cube.paths.at(-1)?.d ?? "";
    expect(points(edges)).toHaveLength(18);
    expect(cube.paint).toMatchObject({ fill: "none", stroke: "currentColor", strokeWidth: "1.5" });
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
    // Every paint either names a token or says none; an undefined value is the same as absent.
    expect(paints.flatMap((paint) => [paint.fill ?? "none", paint.stroke ?? "none"])).not.toContain(expect.not.stringMatching(/^(currentColor|none)$/));
  });

  it("is deterministic: the same id renders the same bytes", () => {
    for (const id of primitiveIds) {
      expect(JSON.stringify(solidIcon(id))).toBe(JSON.stringify(solidIcon(id)));
    }
  });
});
