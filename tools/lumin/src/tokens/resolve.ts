import { presets } from "@hedronite/lts-tokens";
import type { Preset } from "@hedronite/lts-tokens";
import { distance } from "../catalog.js";

/** Preset ids for interchange export. */
function lookIds(): readonly string[] {
  return presets.map((preset) => preset.id);
}

export function presetById(id: string): Preset | undefined {
  return presets.find((preset) => preset.id === id);
}

export function closestLookIds(id: string, limit = 5): readonly string[] {
  const ids = lookIds();
  return ids
    .map((candidate) => ({ candidate, d: distance(id, candidate) }))
    .filter(({ candidate, d }) => d <= Math.max(2, Math.ceil(candidate.length * 0.3)))
    .sort((x, y) => x.d - y.d)
    .map((x) => x.candidate)
    .slice(0, limit);
}
