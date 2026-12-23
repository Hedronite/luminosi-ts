// The surface shaders for parts of an ObjectSpec, in a module of their own: the only place the objects package reaches
// @hedronite/lts-shaders, and only ever loaded on demand (by the descriptors, or a caller that imports `./shaders`), so a spec with
// no shader part never loads a shader. `createObjectFromSpec` takes them as `{ shaders: specShaders() }`.
import { effectIds, effectSchemas, isEffectId } from "@hedronite/lts-shaders";
import { applyPalette, createEffect, type EffectClock } from "@hedronite/lts-shaders/three";
import type { SpecShaders } from "./recolor.js";

/** The first parameter key the shader does not have: a misspelt key is an error, never silently stripped. */
function foreignKey(
  schema: { readonly shape: Readonly<Record<string, unknown>> },
  params: Readonly<Record<string, unknown>>,
): string | undefined {
  return Object.keys(params).find((key) => !Object.hasOwn(schema.shape, key));
}

export interface SpecShadersOptions {
  /** Where the shaders read time from. Default: three's wall clock. */
  readonly clock?: EffectClock;
}

/** Makes each shader part from its id and parameters, checked against that shader's own schema here, where the shaders are. */
export function specShaders({ clock }: SpecShadersOptions = {}): SpecShaders {
  return {
    create: (id, params, palette) => {
      if (!isEffectId(id)) throw new RangeError(`no surface shader "${id}": one of ${effectIds.join(", ")}`);
      const schema = effectSchemas[id];
      const unknown = foreignKey(schema, params);
      if (unknown !== undefined) throw new RangeError(`shader "${id}" has no parameter "${unknown}"`);
      let current = schema.parse(params);
      const effect = createEffect(id, current, palette, clock === undefined ? {} : { clock });
      return {
        material: effect.material,
        uniforms: effect.uniforms,
        set: (next) => {
          const unknown = foreignKey(schema, next);
          if (unknown !== undefined) throw new RangeError(`shader "${id}" has no parameter "${unknown}"`);
          const merged = schema.parse({ ...current, ...next });
          if (!effect.set(merged)) return false;
          current = merged;
          return true;
        },
        recolor: (look) => {
          applyPalette(effect, look);
        },
      };
    },
  };
}
