import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { presets } from "./presets.js";
import { canonicalJson } from "./interchange/canonical.js";
import { InterchangeContrastError, InterchangeValidationError } from "./interchange/errors.js";
import { fromDtcg, toDtcg } from "./interchange/dtcg.js";
import { fromFigmaVariables, toFigmaVariables } from "./interchange/figma.js";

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
    const { preset: back } = fromDtcg(toDtcg(preset));
    expectPresetHexEqual(preset, back);
    expect(back.name).toBe(preset.name);
  });

  it.each(presets.map((p) => [p.id, p] as const))("%s Figma round-trip", (_id, preset) => {
    const { preset: back } = fromFigmaVariables(toFigmaVariables(preset));
    expectPresetHexEqual(preset, back);
    expect(back.name).toBe(preset.name);
  });

  it("DTCG export is deterministic", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample);
    expect(canonicalJson(doc)).toBe(canonicalJson(toDtcg(sample)));
  });

  it("includes all six scale families in DTCG when includeScales is true", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample);
    expect(doc.scales?.type).toBeDefined();
    expect(doc.scales?.spacing).toBeDefined();
    expect(doc.scales?.radius).toBeDefined();
    expect(doc.scales?.duration).toBeDefined();
    expect(doc.scales?.elevation).toBeDefined();
    expect(doc.scales?.easing).toBeDefined();
  });

  it("omits scales when includeScales is false", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample, { includeScales: false });
    expect(doc.scales).toBeUndefined();
  });

  describe("W3C sRGB color objects on import", () => {
    const neutral = presets.find((p) => p.id === "neutral");

    function colorFromComponents(
      slot: { group: "light"; key: "fg" } | { group: "scene"; key: "base" },
      components: readonly [number, number, number],
      hex?: string,
    ): string {
      expect(neutral).toBeDefined();
      if (neutral === undefined) {
        throw new Error("neutral preset missing");
      }
      const doc = structuredClone(toDtcg(neutral));
      const triple: [number, number, number] = [components[0], components[1], components[2]];
      const leaf = {
        $type: "color" as const,
        $value:
          hex === undefined
            ? { colorSpace: "srgb" as const, components: triple }
            : { colorSpace: "srgb" as const, components: triple, hex },
      };
      if (slot.group === "light") {
        doc.light[slot.key] = leaf;
        return fromDtcg(doc).preset.light[slot.key];
      }
      doc.scene[slot.key] = leaf;
      return fromDtcg(doc).preset.scene[slot.key];
    }

    it.each([
      [{ group: "light" as const, key: "fg" as const }, [0.09, 0.09, 0.09], "#171717"],
      [{ group: "light" as const, key: "fg" as const }, [23, 23, 23], "#171717"],
      [{ group: "scene" as const, key: "base" as const }, [0, 0.5, 1], "#0080ff"],
      [{ group: "light" as const, key: "fg" as const }, [0.145, 0.388, 0.922], "#2563eb"],
    ] as const)("components %j → %s", (slot, components, expected) => {
      expect(colorFromComponents(slot, components)).toBe(expected);
    });

    it("prefers hex when both hex and components are present", () => {
      expect(colorFromComponents({ group: "scene", key: "base" }, [0, 0, 0], "#2563eb")).toBe("#2563eb");
    });
  });

  it("throws InterchangeValidationError on malformed DTCG", () => {
    expect(() => fromDtcg({})).toThrow(InterchangeValidationError);
  });

  it("repairs low accentText and records adjustments", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample);
    const broken = structuredClone(doc);
    broken.light.accentText = { $type: "color", $value: "#888888" };
    const { contrast } = fromDtcg(broken);
    expect(contrast.adjustments.some((a) => a.token === "accentText")).toBe(true);
    expect(contrast.ok).toBe(true);
  });

  it("strict mode rejects accentText repair", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample);
    const broken = structuredClone(doc);
    broken.light.accentText = { $type: "color", $value: "#888888" };
    expect(() => fromDtcg(broken, { strict: true })).toThrow(InterchangeContrastError);
  });

  it("throws when body text contrast cannot be met", () => {
    const sample = presets.find((p) => p.id === "neutral");
    expect(sample).toBeDefined();
    if (sample === undefined) {
      return;
    }
    const doc = toDtcg(sample);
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