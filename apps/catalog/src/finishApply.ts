import { finishDefaultParams, finishList, isFinishId } from "@hedronite/lts-materials/finishes/ids";
import { materialPreset, type MaterialId } from "@hedronite/lts-materials";
import type { SceneSurface } from "@hedronite/lts-scene";
import type { FinishChoice } from "./FinishControls.js";

export interface FinishApplyResult {
  readonly material: MaterialId;
  readonly finish: FinishChoice | undefined;
  readonly hint?: string;
}

export function finishChoiceFromSurface(
  surface: Extract<SceneSurface, { material: string }>,
): FinishChoice | undefined {
  if (surface.finish === undefined) return undefined;
  const rawId = surface.finish.id;
  if (!isFinishId(rawId)) return undefined;
  const params: FinishChoice["params"] = { ...finishDefaultParams[rawId] };
  const raw = surface.finish.params;
  if (raw !== undefined) {
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        params[key] = value;
      }
    }
  }
  return { id: rawId, params };
}

/** Playground rule: keep the node's material when the finish allows it; otherwise take the finish's first declared preset. */
export function finishForNode(material: MaterialId, choice: FinishChoice | undefined): FinishApplyResult {
  if (choice === undefined) return { material, finish: undefined };
  const meta = finishList.find((row) => row.id === choice.id);
  const presets = meta?.presets ?? [];
  if (presets.includes(material)) return { material, finish: choice };
  const next = presets[0];
  if (next === undefined) return { material, finish: choice };
  return {
    material: next,
    finish: choice,
    hint: `Switched surface to ${materialPreset(next).name} so this finish reads as intended.`,
  };
}
