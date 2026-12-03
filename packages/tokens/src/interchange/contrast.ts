import { contrastRatio } from "../color.js";
import { deriveAccentText } from "../presets.js";
import type { Hex } from "../color.js";
import type { BasePalette, Palette, Preset, RawPreset } from "../types.js";
import { TEXT_PAIRS } from "./contrastPairs.js";
import { InterchangeContrastError } from "./errors.js";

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

const ACCENT_UI_MIN = 3;

function checkAccentUi(palette: Palette, scheme: "light" | "dark", pairsChecked: ContrastPairResult[]): void {
  for (const bg of ["surface", "surfaceRaised"] as const) {
    const ratio = contrastRatio(palette.accent, palette[bg]);
    pairsChecked.push({ scheme, fg: "accent", bg, ratio, pass: ratio >= ACCENT_UI_MIN });
    if (ratio < ACCENT_UI_MIN) {
      throw new InterchangeContrastError(
        { ok: false, pairsChecked, adjustments: [] },
        `accent on ${bg} below 3:1`,
      );
    }
  }
}

/** Re-derive adjustable text tokens and refuse presets that still miss WCAG AA. */
export function finalizeContrast(preset: Preset, raw: RawPreset, strict?: boolean): InterchangeResult {
  const adjustments: ContrastAdjustment[] = [];
  const pairsChecked: ContrastPairResult[] = [];

  let light: Palette = { ...preset.light };
  let dark: Palette = { ...preset.dark };

  const passScheme = (
    scheme: "light" | "dark",
    palette: Palette,
    base: BasePalette & { readonly accentText?: Hex },
  ): Palette => {
    let next = palette;
    for (const [fgKey, bgKey] of TEXT_PAIRS) {
      let ratio = contrastRatio(next[fgKey], next[bgKey]);
      let pass = ratio >= 4.5;
      pairsChecked.push({ scheme, fg: fgKey, bg: bgKey, ratio, pass });

      if (pass) {
        continue;
      }

      if (fgKey === "accentText") {
        const repaired = deriveAccentText(base, scheme);
        const repairedOk = (["surface", "surfaceRaised"] as const).every(
          (bg) => contrastRatio(repaired, next[bg]) >= 4.5,
        );
        if (!repairedOk) {
          throw new InterchangeContrastError(
            { ok: false, pairsChecked, adjustments },
            "accentText cannot meet 4.5:1 after repair",
          );
        }
        const before = next.accentText;
        if (before.toLowerCase() !== repaired.toLowerCase()) {
          if (strict) {
            throw new InterchangeContrastError(
              { ok: false, pairsChecked, adjustments },
              "strict mode rejects accentText repair",
            );
          }
          adjustments.push({
            token: "accentText",
            scheme,
            reason: "re-derived accentText to meet 4.5:1 on text surfaces",
            before,
            after: repaired,
          });
        }
        next = { ...next, accentText: repaired };
        for (const bg of ["surface", "surfaceRaised"] as const) {
          const repairedRatio = contrastRatio(next.accentText, next[bg]);
          if (repairedRatio < 4.5) {
            throw new InterchangeContrastError(
              { ok: false, pairsChecked, adjustments },
              "accentText still below 4.5:1 after repair",
            );
          }
        }
        continue;
      }

      throw new InterchangeContrastError(
        { ok: false, pairsChecked, adjustments },
        `${String(fgKey)} on ${String(bgKey)} below 4.5:1`,
      );
    }

    checkAccentUi(next, scheme, pairsChecked);
    return next;
  };

  light = passScheme("light", light, raw.light);
  dark = passScheme("dark", dark, raw.dark);

  const nextPreset: Preset = { ...preset, light, dark };
  const report: ContrastReport = { ok: true, pairsChecked, adjustments };
  return { preset: nextPreset, contrast: report };
}