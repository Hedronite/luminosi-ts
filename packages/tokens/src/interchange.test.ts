import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { presets } from "./presets.js";
import { canonicalJson } from "./interchange/canonical.js";
import { InterchangeContrastError, InterchangeValidationError } from "./interchange/errors.js";
import { fromDtcg, toDtcg } from "./interchange/dtcg.js";
import { fromFigmaVariables, toFigmaVariables } from "./interchange/figma.js";
import { dtcgColorValueToHex } from "./interchange/colorCodec.js";

const HEX_KEYS = [
  "surface",
  "surfaceRaised",
  "fg",
  "fgMuted",
  "line",
  "accent",
  "accentText",
  "onAccent",
] as const;

const SCENE_KEYS = [
  "base",
  "accent",
  "metal",
  "glass",
  "emissive",
  "key",
  "fill",
  "rim",
  "ambient",
  "sky",
  "ground",
] as const;

function expectPresetHexEqual(a: (typeof presets)[0], b: (typeof presets)[0]): void {
  for (const key of HEX_KEYS) {
    expect(b.light[key]).toBe(a.light[key]);
    expect(b.dark[key]).toBe(a.dark[key]);
  }
  for (const key of SCENE_KEYS) {
    expect(b.scene[key]).toBe(a.scene[key]);
  }
  expect(b.scene.toneMapping).toBe(a.scene.toneMapping);
  expect(b.scene.exposure).toBe(a.scene.exposure);
  expect(b.id).toBe(a.id);
}

describe("token interchange", () => {
  it.each(presets.map((p) => [p.id, p] as const))("%s DTCG round-trip", (_id, preset) => {
    const doc = toDtcg(preset);
    const { preset: back } = fromDtcg(doc);
    expectPresetHexEqual(preset, back);
  });

  it.each(presets.map((p) => [p.id, p] as const))("%s Figma round-trip", (_id, preset) => {
    const file = toFigmaVariables(preset);
    const { preset: back } = fromFigmaVariables(file);
    expectPresetHexEqual(preset, back);
  });

  it("DTCG export is deterministic", () => {
    const doc = toDtcg(presets[0]!);
    expect(canonicalJson(doc)).toBe(canonicalJson(toDtcg(presets[0]!)));
  });

  it("includes all six scale families in DTCG when includeScales is true", () => {
    const doc = toDtcg(presets[0]!);
    expect(doc.scales?.type).toBeDefined();
    expect(doc.scales?.spacing).toBeDefined();
    expect(doc.scales?.radius).toBeDefined();
    expect(doc.scales?.duration).toBeDefined();
    expect(doc.scales?.elevation).toBeDefined();
    expect(doc.scales?.easing).toBeDefined();
  });

  it("omits scales when includeScales is false", () => {
    const doc = toDtcg(presets[0]!, { includeScales: false });
    expect(doc.scales).toBeUndefined();
  });

  it("accepts W3C sRGB color objects on import", () => {
    const doc = toDtcg(presets[0]!);
    const mutated = structuredClone(doc);
    mutated.light.fg = {
      $type: "color",
      $value: { colorSpace: "srgb", components: [0.09, 0.09, 0.09] },
    };
    const { preset } = fromDtcg(mutated);
    expect(preset.light.fg).toBe(dtcgColorValueToHex({ colorSpace: "srgb", components: [0.09, 0.09, 0.09] }));
  });

  it("throws InterchangeValidationError on malformed DTCG", () => {
    expect(() => fromDtcg({})).toThrow(InterchangeValidationError);
  });

  it("repairs low accentText and records adjustments", () => {
    const doc = toDtcg(presets[0]!);
    const broken = structuredClone(doc);
    broken.light.accentText = { $type: "color", $value: "#888888" };
    const { contrast } = fromDtcg(broken);
    expect(contrast.adjustments.some((a) => a.token === "accentText")).toBe(true);
    expect(contrast.ok).toBe(true);
  });

  it("strict mode rejects accentText repair", () => {
    const doc = toDtcg(presets[0]!);
    const broken = structuredClone(doc);
    broken.light.accentText = { $type: "color", $value: "#888888" };
    expect(() => fromDtcg(broken, { strict: true })).toThrow(InterchangeContrastError);
  });

  it("throws when body text contrast cannot be met", () => {
    const doc = toDtcg(presets[0]!);
    const broken = structuredClone(doc);
    broken.light.fg = { $type: "color", $value: "#cccccc" };
    expect(() => fromDtcg(broken)).toThrow(InterchangeContrastError);
  });
});

describe("interchange bundle boundary", () => {
  it("main index does not import interchange", () => {
    const text = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(text.includes("./interchange")).toBe(false);
    expect(text.includes("interchange/")).toBe(false);
  });
});