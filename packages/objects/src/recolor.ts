// What a built object can change in place: a look, and the parameters of a part drawn with a surface shader. It imports no
// shader code: the shader parts are made by `@hedronite/lts-objects/shaders`, which loads on its own, and are held here by root.
import { applyPalette as paintMaterials } from "@hedronite/lts-materials/three";
import type { ScenePalette } from "@hedronite/lts-tokens";
import type { Material, Object3D } from "three";

/** One part's surface shader, as an object holds it: its material, and how its parameters and colours change in place. */
export interface ShadedPart {
  readonly material: Material;
  /** The shader's live uniforms by parameter name, to read; `set` writes them. */
  readonly uniforms: Readonly<Record<string, { readonly value: unknown }>>;
  /** Writes the parameters given over the current ones, in place; false (nothing written) when one of them is structural. */
  set(params: Readonly<Record<string, unknown>>): boolean;
  /** Takes the look's colours into the shader's colour uniforms. */
  recolor(palette: ScenePalette): void;
}

/** The surface shaders, for a spec with parts drawn by one: `specShaders()` from `@hedronite/lts-objects/shaders`. */
export interface SpecShaders {
  /** Makes one part's shader, checking `id` and `params` against the shader's own schema; throws on either. */
  create(id: string, params: Readonly<Record<string, unknown>>, palette: ScenePalette): ShadedPart;
}

const shaded = new WeakMap<Object3D, ReadonlyMap<string, ShadedPart>>();

/** Holds a built object's shader parts by part id, for `recolorObject` and `setPartShader`. */
export function holdShaded(root: Object3D, parts: ReadonlyMap<string, ShadedPart>): void {
  if (parts.size > 0) shaded.set(root, parts);
}

/** Recolours an object built from a spec in place for a look: its preset materials and its shader parts, with no new material. */
export function recolorObject(root: Object3D, palette: ScenePalette): void {
  paintMaterials(root, palette);
  for (const part of shaded.get(root)?.values() ?? []) part.recolor(palette);
}

/**
 * Writes a shader part's parameters in place: the same mesh, the same material and program, new uniform values. Returns false, having
 * written nothing, when a parameter is structural (build the object again). Throws for a part that is not drawn with a shader.
 */
export function setPartShader(root: Object3D, partId: string, params: Readonly<Record<string, unknown>>): boolean {
  const part = shaded.get(root)?.get(partId);
  if (part === undefined) throw new RangeError(`"${root.name}" has no part "${partId}" drawn with a shader`);
  try {
    return part.set(params);
  } catch (error) {
    // The shader's own error names the shader and the key; the caller needs the part too.
    if (error instanceof RangeError) throw new RangeError(`part "${partId}": ${error.message}`, { cause: error });
    throw error;
  }
}
