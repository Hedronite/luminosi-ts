// The generator's contract, proved over arbitrary seeds rather than shown on one: every text pair at or above the 5.0
// construction target AND WCAG's 4.5, every focus/line pair at 3.5 AND 3.0, the accent outside the dead band where neither
// label reaches the target, deterministic output, and a scheme ordering that cannot be crossed.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "./color.js";
import {
  constructionLuminanceTarget,
  DEAD_BAND,
  FOCUS_TARGET,
  TEXT_TARGET,
  generateLook,
  luminanceOf,
  tokenLuminanceSide,
  type InterfaceBandKey,
} from "./generateLook.js";
import { themeCss } from "./css.js";

/** Ten thousand seeds per property, the same count on every host, plus the edge seeds the PM named. */
const RUNS = 10_000;
const EDGES = [0, 1, 4294967295] as const;
const seed = (): fc.Arbitrary<number> => fc.integer({ min: -2147483648, max: 4294967295 });

interface Palette {
  readonly surface: string;
  readonly surfaceRaised: string;
  readonly fg: string;
  readonly fgMuted: string;
  readonly line: string;
  readonly accent: string;
  readonly accentText: string;
  readonly onAccent: string;
}

/** Every pair the UI uses, with the target its kind carries. */
const textPairs = (p: Palette): readonly (readonly [string, number, number])[] => {
  const rows: (readonly [string, number, number])[] = [];
  for (const [name, ink] of [
    ["fg", p.fg],
    ["fgMuted", p.fgMuted],
    ["accentText", p.accentText],
  ] as const) {
    for (const [ground, background] of [
      ["surface", p.surface],
      ["surfaceRaised", p.surfaceRaised],
    ] as const) {
      const ratio = contrastRatio(ink, background);
      rows.push([`${name} on ${ground}`, ratio, TEXT_TARGET], [`${name} on ${ground} (wcag)`, ratio, 4.5]);
    }
  }
  const label = contrastRatio(p.onAccent, p.accent);
  rows.push(["onAccent on accent", label, TEXT_TARGET], ["onAccent on accent (wcag)", label, 4.5]);
  return rows;
};

const focusPairs = (p: Palette): readonly (readonly [string, number, number])[] => [
  ["line on surface", contrastRatio(p.line, p.surface), FOCUS_TARGET],
  ["line on surface (wcag)", contrastRatio(p.line, p.surface), 3],
  ["accent on surface", contrastRatio(p.accent, p.surface), FOCUS_TARGET],
  ["accent on surface (wcag)", contrastRatio(p.accent, p.surface), 3],
  ["accent on surfaceRaised", contrastRatio(p.accent, p.surfaceRaised), FOCUS_TARGET],
  ["accent on surfaceRaised (wcag)", contrastRatio(p.accent, p.surfaceRaised), 3],
];

/** A look's colours as a flat list, for the shape and ordering tests. */
function solidColours(look: ReturnType<typeof generateLook>): number {
  return [look.light, look.dark].flatMap((palette) => [
    palette.surface,
    palette.surfaceRaised,
    palette.fg,
    palette.fgMuted,
    palette.line,
    palette.accent,
    palette.accentText,
    palette.onAccent,
  ]).length;
}

describe("generateLook", () => {
  it("holds at the edge seeds the PM named", () => {
    const broken: string[] = [];
    for (const value of EDGES) {
      const look = generateLook(value);
      for (const palette of [look.light, look.dark]) {
        for (const [name, ratio, target] of [...textPairs(palette), ...focusPairs(palette)]) {
          if (ratio < target) broken.push(`${String(value)} ${name}: ${ratio.toFixed(3)} < ${String(target)}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("keeps every text pair at its construction target and its WCAG bar, for any seed", () => {
    const failures: string[] = [];
    let checked = 0;
    fc.assert(
      fc.property(seed(), (value) => {
        const look = generateLook(value);
        for (const palette of [look.light, look.dark]) {
          for (const [name, ratio, target] of [...textPairs(palette), ...focusPairs(palette)]) {
            checked += 1;
            if (ratio < target) failures.push(`${String(value)} ${name}: ${ratio.toFixed(3)} < ${String(target)}`);
          }
        }
        return failures.length === 0;
      }),
      { numRuns: RUNS },
    );
    expect(failures.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(0);
  }, 120_000);

  it("puts the accent outside the dead band, so a black or a white label always reaches the target", () => {
    const inside: string[] = [];
    fc.assert(
      fc.property(seed(), (value) => {
        const look = generateLook(value);
        for (const palette of [look.light, look.dark]) {
          const lum = relativeLuminance(palette.accent);
          if (lum > DEAD_BAND.low && lum < DEAD_BAND.high)
            inside.push(`${String(value)} accent luminance ${lum.toFixed(4)}`);
        }
        return inside.length === 0;
      }),
      { numRuns: RUNS },
    );
    expect(inside.slice(0, 5)).toEqual([]);
    expect(inside).toHaveLength(0);
  }, 120_000);

  it("gives the same look for the same seed, and a different look for a neighbouring one", () => {
    expect(JSON.stringify(generateLook(42))).toBe(JSON.stringify(generateLook(42)));
    let different = 0;
    for (let value = 0; value < 1000; value += 1) {
      if (JSON.stringify(generateLook(value)) !== JSON.stringify(generateLook(value + 1))) different += 1;
    }
    expect(different).toBeGreaterThanOrEqual(900);
  });

  it("keeps the light look lighter than the dark one, and its ink darker", () => {
    fc.assert(
      fc.property(seed(), (value) => {
        const look = generateLook(value);
        return (
          relativeLuminance(look.light.surface) > relativeLuminance(look.dark.surface) &&
          relativeLuminance(look.light.fg) < relativeLuminance(look.dark.fg)
        );
      }),
      { numRuns: RUNS },
    );
    expect(fc).toBeDefined();
  }, 120_000);

  it("writes every colour as a lowercase six-digit hex", () => {
    fc.assert(
      fc.property(seed(), (value) => {
        const look = generateLook(value);
        const colours = [look.light, look.dark].flatMap((palette) => [
          palette.surface,
          palette.surfaceRaised,
          palette.fg,
          palette.fgMuted,
          palette.line,
          palette.accent,
          palette.accentText,
          palette.onAccent,
        ]);
        return colours.every((colour) => /^#[0-9a-f]{6}$/.test(colour));
      }),
      { numRuns: 2_000 },
    );
    expect(solidColours(generateLook(7))).toBeGreaterThan(0);
  });

  it("names itself by its seed, and says which scheme it is fixed to", () => {
    expect(generateLook(42)).toMatchObject({
      id: "generated-42",
      name: "Generated 42",
      category: "generated",
      generated: { seed: 42 },
    });
    expect(generateLook(42, { scheme: "dark" })).toMatchObject({ id: "generated-42-dark", scheme: "dark" });
    expect(generateLook(42, { scheme: "dark" }).light).toEqual(generateLook(42).dark);
  });

  it("emits one theme block per look and scheme, so contrast cannot skip a generated look", () => {
    const generated = [
      generateLook(42),
      generateLook(1337),
      generateLook(2027, { scheme: "light" }),
      generateLook(8080, { scheme: "dark" }),
    ];
    const css = themeCss(generated);
    for (const look of generated) {
      const blocks = css.split(`data-preset="${look.id}"`).length - 1;
      expect(blocks).toBe(look.scheme === undefined ? 2 : 1);
    }
    // A token the contrast rule reads has to be in the block, or the look is invisible to it.
    expect(css).toContain("--lts-accent-text:");
    expect(luminanceOf("#000000")).toBe(0);
  });
  it("lands every interface token on the safe side of its construction luminance target", () => {
    const keys: readonly InterfaceBandKey[] = ["surface", "raised", "fg", "muted", "line", "accent", "accentText"];
    const paletteKey: Record<InterfaceBandKey, keyof ReturnType<typeof generateLook>["light"]> = {
      surface: "surface",
      raised: "surfaceRaised",
      fg: "fg",
      muted: "fgMuted",
      line: "line",
      accent: "accent",
      accentText: "accentText",
    };
    const misses: string[] = [];
    fc.assert(
      fc.property(seed(), (value) => {
        const look = generateLook(value);
        for (const scheme of ["light", "dark"] as const) {
          const palette = scheme === "light" ? look.light : look.dark;
          for (const key of keys) {
            const role = paletteKey[key];
            const hex = palette[role];
            const target = constructionLuminanceTarget(value, scheme, key);
            const lum = relativeLuminance(hex);
            const side = tokenLuminanceSide(scheme, role);
            const ok = side === "up" ? lum + 1e-4 >= target : lum <= target + 1e-4;
            if (!ok)
              misses.push(`${String(value)} ${scheme} ${role}: ${lum.toFixed(4)} vs ${target.toFixed(4)} (${side})`);
          }
        }
        return misses.length === 0;
      }),
      { numRuns: RUNS },
    );
    expect(misses.slice(0, 5)).toEqual([]);
  }, 120_000);
});
