import { disposeObject } from "@hedronite/lts-primitives/three";
import { hedronite, neutral } from "@hedronite/lts-tokens";
import { Color, Mesh, MeshPhysicalMaterial, type BufferGeometry, type Material, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { createObjectFromSpec, usesShaders } from "./fromSpec.js";
import { specOps } from "./ops.js";
import { recolorObject, setPartShader } from "./recolor.js";
import { specShaders } from "./shaded.js";
import { parseObjectSpec, type ObjectSpec } from "./spec.js";

type Raw = Record<string, unknown>;
type Drawn = Mesh<BufferGeometry, Material | Material[]>;
const isDrawn = (object: Object3D): object is Drawn => object instanceof Mesh;
const meshes = (root: Object3D): Drawn[] => {
  const found: Drawn[] = [];
  root.traverse((object) => {
    if (isDrawn(object)) found.push(object);
  });
  return found;
};
const materialsOf = (mesh: Drawn): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const identities = (root: Object3D): string[] =>
  meshes(root).flatMap((mesh) => [mesh.uuid, ...materialsOf(mesh).map((material) => material.uuid)]);

/** A spec of these parts; it declares the one material, `body`, only when a part uses it. */
const specOf = (parts: readonly Raw[]): ObjectSpec =>
  parseObjectSpec({
    format: "lts-object-spec",
    version: 2,
    id: "your-sign",
    name: "Your sign",
    materials: parts.some((part) => part["material"] === "body") ? { body: { preset: "satin" } } : {},
    parts: parts.map((part, i) => ({ id: `part-${String(i)}`, ...part })),
  });

const box = { type: "box", size: [0.5, 0.5, 0.5] };
const signParts: readonly Raw[] = [
  { shape: box, material: "body" },
  {
    shape: { type: "sphere", radius: 0.3, widthSegments: 12, heightSegments: 8 },
    shader: { id: "toon", params: { outline: 0.2 } },
    position: [1, 0, 0],
  },
  { shape: { type: "text", text: "Hi", size: 0.3 }, shader: { id: "fresnel-glow" }, position: [0, 1, 0] },
];
const sign = (): ObjectSpec => specOf(signParts);
const build = (spec: ObjectSpec, merge?: "material"): Object3D =>
  createObjectFromSpec(spec, {
    palette: neutral.scene,
    ops: specOps,
    shaders: specShaders(),
    ...(merge === undefined ? {} : { merge }),
  });

const readers = new WeakMap<Object3D, (part: string, key: string) => unknown>();
const readUniform = (root: Object3D, part: string, key: string): unknown => readers.get(root)?.(part, key);

/** Builds while recording each shader part the object holds, so a test can read the uniforms it writes in place. */
function buildRecorded(spec: ObjectSpec, merge?: "material"): Object3D {
  const shaders = specShaders();
  const made = new Map<string, ReturnType<typeof shaders.create>>();
  let next = 0;
  const ids = spec.parts.filter((part) => part.shader !== undefined).map((part) => part.id);
  const root = createObjectFromSpec(spec, {
    palette: neutral.scene,
    ops: specOps,
    shaders: {
      create: (id, params, palette) => {
        const part = shaders.create(id, params, palette);
        made.set(ids[next] ?? "", part);
        next += 1;
        return part;
      },
    },
    ...(merge === undefined ? {} : { merge }),
  });
  readers.set(root, (part, key) => made.get(part)?.uniforms[key]?.value);
  return root;
}

describe("parts drawn with a surface shader", () => {
  it("says when a spec needs the shaders, and refuses to build one without them, naming the part", () => {
    expect(usesShaders(sign())).toBe(true);
    expect(usesShaders(specOf([{ shape: box, material: "body" }]))).toBe(false);
    expect(() => createObjectFromSpec(sign(), { ops: specOps })).toThrow(/part "part-1" is drawn with a shader/);
  });

  it("checks a shader's id and parameters against its own schema when the part is built", () => {
    const bad =
      (shader: Raw): (() => Object3D) =>
      () =>
        build(specOf([{ shape: box, shader }]));
    expect(bad({ id: "not-a-shader" })).toThrow(/part "part-0": shader "not-a-shader" could not be made/);
    const caught = ((): unknown => {
      try {
        bad({ id: "not-a-shader" })();
      } catch (error: unknown) {
        return error;
      }
      return undefined;
    })();
    expect(caught instanceof Error && caught.cause instanceof Error ? caught.cause.message : "").toMatch(
      /no surface shader "not-a-shader"/,
    );
    expect(bad({ id: "toon", params: { outline: 2 } })).toThrow(/could not be made/);
    expect(bad({ id: "toon", params: { bands: 9 } })).toThrow(/could not be made/);
  });

  it("rejects a parameter the shader does not have, naming the part and the key, at build and at set", () => {
    const bad =
      (shader: Raw): (() => Object3D) =>
      () =>
        build(specOf([{ shape: box, shader }]));
    expect(bad({ id: "toon", params: { colour: "#ffffff" } })).toThrow(
      /part "part-0": shader "toon" could not be made: shader "toon" has no parameter "colour"/,
    );
    const root = buildRecorded(sign());
    expect(() => setPartShader(root, "part-1", { colour: "#ffffff" })).toThrow(
      /part "part-1": shader "toon" has no parameter "colour"/,
    );
    expect(readUniform(root, "part-1", "outline")).toBe(0.2);
    disposeObject(root);
  });
  it("gives each shader part a material of its own, even two alike, and copies of one part share it", () => {
    const root = build(
      specOf([
        { shape: box, shader: { id: "pulse" } },
        { shape: box, shader: { id: "pulse" } },
        { shape: box, shader: { id: "pulse" }, repeat: { kind: "linear", count: 3, offset: [1, 0, 0] } },
      ]),
    );
    const named = meshes(root).map((mesh) => materialsOf(mesh)[0]?.name);
    expect(named).toEqual(["shader:part-0", "shader:part-1", "shader:part-2", "shader:part-2", "shader:part-2"]);
    expect(new Set(meshes(root).map((mesh) => materialsOf(mesh)[0])).size).toBe(3);
    disposeObject(root);
  });

  it("moves a parameter in place: the same meshes and materials, the new value in the uniform", () => {
    const root = buildRecorded(sign());
    const before = identities(root);
    expect(readUniform(root, "part-1", "outline")).toBe(0.2);
    expect(setPartShader(root, "part-1", { outline: 0.5 })).toBe(true);
    expect(readUniform(root, "part-1", "outline")).toBe(0.5);
    expect(setPartShader(root, "part-2", { intensity: 4, power: 3 })).toBe(true);
    expect(readUniform(root, "part-2", "intensity")).toBe(4);
    expect(identities(root)).toEqual(before);
    disposeObject(root);
  });

  it("says when a parameter is structural, and writes nothing", () => {
    const root = buildRecorded(sign());
    expect(setPartShader(root, "part-1", { bands: 5, outline: 0.4 })).toBe(false);
    expect(readUniform(root, "part-1", "outline")).toBe(0.2);
    expect(() => setPartShader(root, "part-1", { outline: 9 })).toThrow();
    expect(() => setPartShader(root, "part-0", { outline: 0.1 })).toThrow(/no part "part-0" drawn with a shader/);
    expect(() => setPartShader(root, "nope", {})).toThrow(/no part "nope"/);
    disposeObject(root);
  });

  it("takes a look into the shader parts and the preset materials in place", () => {
    const root = buildRecorded(sign());
    const before = identities(root);
    recolorObject(root, hedronite.scene);
    expect(identities(root)).toEqual(before);
    const color = readUniform(root, "part-1", "color");
    expect(color instanceof Color ? `#${color.getHexString()}` : color).toBe(
      new Color(hedronite.scene.accent).getHexString().replace(/^/, "#"),
    );
    const glow = readUniform(root, "part-2", "glow");
    expect(glow instanceof Color ? `#${glow.getHexString()}` : glow).toBe(
      `#${new Color(hedronite.scene.emissive).getHexString()}`,
    );
    const body = meshes(root)
      .flatMap(materialsOf)
      .find((material) => material.name === "body");
    expect(body instanceof MeshPhysicalMaterial ? body.color.getHexString() : undefined).not.toBe(
      new Color(neutral.scene.base).getHexString(),
    );
    disposeObject(root);
  });

  it("keeps a shader colour given as a parameter when the look changes", () => {
    const root = buildRecorded(
      specOf([{ shape: box, shader: { id: "toon", params: { color: neutral.scene.metal } } }]),
    );
    recolorObject(root, hedronite.scene);
    const color = readUniform(root, "part-0", "color");
    expect(color instanceof Color ? `#${color.getHexString()}` : color).toBe(
      `#${new Color(neutral.scene.metal).getHexString()}`,
    );
    disposeObject(root);
  });

  it("never merges a shader part with another part: one mesh per spec material, one per shader part, the params still live", () => {
    const spec = specOf([
      ...signParts,
      { shape: box, material: "body", position: [0, 0, 1] },
      { shape: box, shader: { id: "toon" }, repeat: { kind: "radial", count: 4, axis: "y" } },
    ]);
    const root = buildRecorded(spec, "material");
    expect(meshes(root).map((mesh) => mesh.name)).toEqual([
      "material:body",
      "shader:part-1",
      "shader:part-2",
      "shader:part-4",
    ]);
    const before = identities(root);
    expect(setPartShader(root, "part-4", { outline: 0.1 })).toBe(true);
    expect(readUniform(root, "part-4", "outline")).toBe(0.1);
    recolorObject(root, hedronite.scene);
    expect(identities(root)).toEqual(before);
    disposeObject(root);
  });

  it("makes one shader per shader part and frees every one it made, merged or not", () => {
    for (const merge of [undefined, "material"] as const) {
      const shaders = specShaders();
      const made: Material[] = [];
      const root = createObjectFromSpec(sign(), {
        ops: specOps,
        shaders: {
          create: (id, params, palette) => {
            const part = shaders.create(id, params, palette);
            made.push(part.material);
            return part;
          },
        },
        ...(merge === undefined ? {} : { merge }),
      });
      expect(made).toHaveLength(2);
      const spies = made.map((material) => {
        const spy = vi.fn();
        material.addEventListener("dispose", spy);
        return spy;
      });
      disposeObject(root);
      for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    }
  });

  it("is fully freed by disposeObject, each geometry and material once, the shader materials included, merged or not", () => {
    for (const merge of [undefined, "material"] as const) {
      const root = build(sign(), merge);
      const resources = new Set<BufferGeometry | Material>();
      for (const mesh of meshes(root)) {
        resources.add(mesh.geometry);
        for (const material of materialsOf(mesh)) resources.add(material);
      }
      expect(
        [...resources]
          .filter((resource): resource is Material => !("attributes" in resource))
          .map((material) => material.name)
          .sort(),
      ).toEqual(["body", "shader:part-1", "shader:part-2"]);
      const spies = [...resources].map((resource) => {
        const spy = vi.fn();
        resource.addEventListener("dispose", spy);
        return spy;
      });
      disposeObject(root);
      for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    }
  });
});
