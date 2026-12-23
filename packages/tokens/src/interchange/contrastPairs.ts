import type { Palette } from "../types.js";

/** WCAG text pair matrix shared with tokens.test.ts */
export const TEXT_PAIRS: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ["fg", "surface"],
  ["fg", "surfaceRaised"],
  ["fgMuted", "surface"],
  ["fgMuted", "surfaceRaised"],
  ["accentText", "surface"],
  ["accentText", "surfaceRaised"],
  ["onAccent", "accent"],
];
