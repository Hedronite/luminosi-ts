import type { Hex } from "../color.js";
import type { Palette, Preset } from "../types.js";

export type ContrastAdjustment = {
  readonly token: string;
  readonly scheme: "light" | "dark";
  readonly reason: string;
  readonly before: Hex;
  readonly after: Hex;
};

export type ContrastPairResult = {
  readonly scheme: "light" | "dark";
  readonly fg: keyof Palette | "accent";
  readonly bg: keyof Palette;
  readonly ratio: number;
  readonly pass: boolean;
};

export type ContrastReport = {
  readonly ok: boolean;
  readonly pairsChecked: readonly ContrastPairResult[];
  readonly adjustments: readonly ContrastAdjustment[];
};

export type InterchangeResult = {
  readonly preset: Preset;
  readonly contrast: ContrastReport;
};
