import { disposeObject } from "@hedronite/lts-primitives/three";
import { hedronite, neutral } from "@hedronite/lts-tokens";
import { Box3, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { createObjectFromSpec, usesOps, usesShaders } from "../fromSpec.js";
import { specOps } from "../ops.js";
import { recolorObject } from "../recolor.js";
import { specShaders } from "../shaded.js";
import { parseObjectSpec } from "../spec.js";
import { NEON_SIGN_DRAW, NEON_SIGN_TEXT_WIDTH, neonSignSpec } from "./neonSign.js";

type Drawn = Mesh<BufferGeometry, Material | Material[]>;
const isDrawn = (object: Object3D): object is Drawn => object instanceof Mesh;
const meshes = (root: Object3D): Drawn[] => {
  const found: Drawn[] = [];
  root.traverse((object) => {
    if (isDrawn(object)) found.push(object);
  });
  return found;
};
const triangles = (root: Object3D): number =>
  meshes(root).reduce(
    (total, { geometry }) => total + (geometry.index?.count ?? geometry.getAttribute("position").count) / 3,
    0,
  );
const build = (merge?: "material") =>
  createObjectFromSpec(neonSignSpec(), {
    palette: neutral.scene,
    ops: specOps,
    shaders: specShaders(),
    ...(merge === undefined ? {} : { merge }),
  });

describe("neonSignSpec, the ObjectSpec v2 showcase", () => {
  it("is a version 2 spec that uses every operation, both kinds of repeat, and parts drawn with a shader", () => {
    const spec = neonSignSpec();
    expect(spec.version).toBe(2);
    expect(new Set(spec.parts.map((part) => part.shape.type))).toEqual(
      new Set(["extrude", "text", "tube", "box", "sweep", "cylinder", "torus"]),
    );
    expect(spec.parts.flatMap((part) => (part.repeat === undefined ? [] : [part.repeat.kind])).sort()).toEqual([
      "linear",
      "radial",
    ]);
    expect(spec.parts.filter((part) => part.shader !== undefined).map((part) => [part.id, part.shader?.id])).toEqual([
      ["word", "pulse"],
      ["border", "pulse"],
    ]);
    const plate = spec.parts.find((part) => part.id === "plate")?.shape;
    expect(plate?.type === "extrude" ? [plate.holes.length, plate.bevel?.segments] : undefined).toEqual([2, 3]);
    expect(usesOps(spec)).toBe(true);
    expect(usesShaders(spec)).toBe(true);
  });

  it("is plain data: it survives a JSON round trip, and the same options give the same spec", () => {
    const spec = neonSignSpec({ text: "Hi there", glow: 4 });
    expect(parseObjectSpec(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    expect(neonSignSpec({ text: "Hi there", glow: 4 })).toEqual(spec);
    const word = spec.parts.find((part) => part.id === "word");
    expect(word?.shape.type === "text" ? word.shape.text : undefined).toBe("Hi there");
    expect(word?.shader?.params).toEqual({ speed: 0, intensity: 4 });
  });

  it("refuses text that is not 1 to 12 printable characters, and a glow outside 0 to 10", () => {
    for (const text of ["", " ", "x".repeat(13), "café", "a\nb"])
      expect(() => neonSignSpec({ text })).toThrow(RangeError);
    expect(() => neonSignSpec({ text: "x".repeat(12) })).not.toThrow();
    for (const glow of [-0.1, 10.1, Number.NaN]) expect(() => neonSignSpec({ glow })).toThrow(RangeError);
  });

  it("draws in 15 calls and 5504 triangles, all finite, about 1.2 units across", () => {
    const root = build();
    expect(meshes(root)).toHaveLength(NEON_SIGN_DRAW.draws);
    expect(triangles(root)).toBe(NEON_SIGN_DRAW.triangles);
    expect(
      meshes(root).every(({ geometry }) =>
        Array.from(geometry.getAttribute("position").array).every((value) => Number.isFinite(value)),
      ),
    ).toBe(true);
    const box = new Box3().setFromObject(root, true);
    expect(box.max.x - box.min.x).toBeCloseTo(1.22, 1);
    disposeObject(root);
  });

  it("fits its text to the plate: a long word scales down, the default keeps its size", () => {
    const wordBox = (text: string): { halfWidth: number; height: number; triangles: number } => {
      const root = createObjectFromSpec(neonSignSpec({ text }), {
        palette: neutral.scene,
        ops: specOps,
        shaders: specShaders(),
      });
      const word = meshes(root).find((mesh) => mesh.name === "word");
      if (word === undefined) throw new Error("no word");
      const box = new Box3().setFromObject(word, true);
      const measured = {
        halfWidth: Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
        height: box.max.y - box.min.y,
        triangles: triangles(root),
      };
      disposeObject(root);
      return measured;
    };
    const open = wordBox("OPEN");
    // The default word is not scaled: its cap height plus the stroke radius is the size it asks for, and it fits.
    expect(open.height).toBeCloseTo(0.2 + 2 * 0.016, 2);
    expect(open.halfWidth).toBeLessThan(NEON_SIGN_TEXT_WIDTH / 2);
    for (const text of ["O", "OPEN", "Hi there", "WELCOME", "W".repeat(12)]) {
      const measured = wordBox(text);
      // Stroke centres fit the declared width; the bbox adds the stroke radius, still inside the plate.
      expect(measured.halfWidth).toBeLessThanOrEqual(NEON_SIGN_TEXT_WIDTH / 2 + 0.016 + 1e-6);
      expect(measured.height).toBeLessThanOrEqual(open.height + 1e-6);
    }
    // Scaling changes no triangle: it is the same strokes, drawn smaller.
    const wide = neonSignSpec({ text: "W".repeat(12) });
    const free = {
      ...wide,
      parts: wide.parts.map((part) =>
        part.shape.type === "text" ? { ...part, shape: { ...part.shape, maxWidth: undefined } } : part,
      ),
    };
    const fitted = createObjectFromSpec(wide, { palette: neutral.scene, ops: specOps, shaders: specShaders() });
    const unfitted = createObjectFromSpec(free, { palette: neutral.scene, ops: specOps, shaders: specShaders() });
    expect(triangles(fitted)).toBe(triangles(unfitted));
    disposeObject(fitted);
    disposeObject(unfitted);
  });
  it("merges to one mesh per material and one per shader part, with the same triangles", () => {
    const root = build("material");
    expect(meshes(root).map((mesh) => mesh.name)).toEqual([
      "material:plate",
      "shader:word",
      "shader:border",
      "material:metal",
    ]);
    expect(triangles(root)).toBe(NEON_SIGN_DRAW.triangles);
    disposeObject(root);
  });

  it("takes a look in place, glow included, and is freed once", () => {
    const root = build();
    const before = meshes(root).flatMap((mesh) => [
      mesh.uuid,
      ...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((material) => material.uuid),
    ]);
    recolorObject(root, hedronite.scene);
    expect(
      meshes(root).flatMap((mesh) => [
        mesh.uuid,
        ...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((material) => material.uuid),
      ]),
    ).toEqual(before);
    const resources = new Set<BufferGeometry | Material>(
      meshes(root).flatMap((mesh) => [
        mesh.geometry,
        ...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]),
      ]),
    );
    const spies = [...resources].map((resource) => {
      const spy = vi.fn();
      resource.addEventListener("dispose", spy);
      return spy;
    });
    disposeObject(root);
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});
