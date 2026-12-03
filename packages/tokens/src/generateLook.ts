// The look generator: one seed in, a complete look out, with every text and focus pair at or above its construction target
// because the luminances were chosen to be, not because a candidate was tried and a match found.
//
// The shape of the argument:
//   - WCAG measures only relative luminance, so the generator picks luminances and then gives each one a colour;
//   - a mix in linear light is affine in luminance, so each token's target is a closed form;
//   - the 8-bit step rounds every channel AWAY from the other side of the pair it sits in, so the realised luminance can only
//     move the pair further apart (see `hexFromLinear`);
//   - the accent's luminance sits outside the dead band (0.16, 0.20), where neither a white nor a black label reaches 5:1,
//     so `onAccent` is a decision rather than a repair.
import { atLuminance, hexFromLinear, luminanceOfLinear, toLinear, type Hex } from "./color.js";
import { clipToGamut } from "./oklch.js";
import { deriveSceneLighting } from "./presets.js";
import type { Palette, Preset, SceneLookPalette, ScenePalette } from "./types.js";

/** Two independent draws from one seed. splitmix32 is integer arithmetic only, so every host agrees. */
function splitmix32(state: number): number {
  let z = (state + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
  return (z ^ (z >>> 15)) >>> 0;
}

/** FNV-1a over a field name, so every field gets its own stream from the same seed. */
function keyHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

/** The value one field draws from `(seed, key)`: a number in [0, 1) with no platform-dependent step. */
function draw(seed: number, key: string): number {
  return splitmix32(splitmix32(seed >>> 0) ^ keyHash(key)) / 4294967296;
}

/** Between two bounds, from one field's draw. */
const between = (seed: number, key: string, low: number, high: number): number => low + draw(seed, key) * (high - low);

/** The construction targets. AA is 4.5 for text and 3.0 for a focus ring; the generator promises more, and the tests assert it. */
export const TEXT_TARGET = 5;
export const FOCUS_TARGET = 3.5;

/** The accent's own luminance must leave this band: inside it neither a white nor a black label reaches the text target. */
export const DEAD_BAND = { low: 0.16, high: 0.2 } as const;

type Scheme = "light" | "dark";

interface Band {
  readonly surface: readonly [number, number];
  readonly raised: readonly [number, number];
  readonly fg: readonly [number, number];
  readonly muted: readonly [number, number];
  readonly line: readonly [number, number];
  readonly accent: readonly [number, number];
  readonly accentText: readonly [number, number];
}

/**
 * Each band is derived from the pair inequalities at the targets, against the surface that binds it: the darkest raised
 * surface for a light look (0.81) and the brightest for a dark one (0.032).
 */
const BANDS: Readonly<Record<Scheme, Band>> = {
  light: {
    surface: [0.86, 0.92],
    raised: [0.81, 0.86],
    fg: [0.01, 0.045],
    muted: [0.08, 0.12],
    line: [0.15, 0.19],
    accent: [0.06, 0.14],
    accentText: [0.06, 0.12],
  },
  dark: {
    surface: [0.01, 0.02],
    raised: [0.022, 0.032],
    fg: [0.36, 0.62],
    muted: [0.36, 0.42],
    line: [0.237, 0.3],
    accent: [0.3, 0.5],
    accentText: [0.36, 0.5],
  },
};

/** A token built at a target luminance from a seeded hue and chroma. */
function token(seed: number, key: string, target: number, scheme: Scheme, chroma: number, hue?: number): Hex {
  const degrees = hue ?? between(seed, `${key}.hue`, 0, 360);
  const angle = (degrees * Math.PI) / 180;
  const laid = clipToGamut(0.5, chroma, angle);
  const moved = atLuminance(laid, target);
  // A token rounds away from the other side of its pair: a light look's surfaces brighten, its ink darkens, and back.
  const direction: "up" | "down" = isBackground(key)
    ? scheme === "light"
      ? "up"
      : "down"
    : scheme === "light"
      ? "down"
      : "up";
  return hexFromLinear(moved, direction);
}

/** Surfaces sit under their text, so their rounding direction is the opposite of the ink's. */
const isBackground = (key: string): boolean => key === "surface" || key === "surfaceRaised";

/** The interface colours of one scheme, every pair at or above its target by construction. */
function palette(seed: number, scheme: Scheme): Palette {
  const band = BANDS[scheme];
  const at = (key: keyof Band): number => between(seed, `${scheme}.${key}`, band[key][0], band[key][1]);
  const hue = between(seed, `${scheme}.hue`, 0, 360);
  const accentHue = between(seed, `${scheme}.accentHue`, 0, 360);
  const surface = token(seed, "surface", at("surface"), scheme, 0.014, hue);
  const surfaceRaised = token(seed, "surfaceRaised", at("raised"), scheme, 0.011, hue);
  const fg = token(seed, "fg", at("fg"), scheme, 0.006, hue);
  const fgMuted = token(seed, "fgMuted", at("muted"), scheme, 0.006, hue);
  const line = token(seed, "line", at("line"), scheme, 0.02, hue);
  const accent = token(seed, "accent", at("accent"), scheme, 0.16, accentHue);
  const accentText = token(seed, "accentText", at("accentText"), scheme, 0.08, accentHue);
  const label = scheme === "light" ? "#ffffff" : "#000000";
  return { surface, surfaceRaised, fg, fgMuted, line, accent, accentText, onAccent: label };
}

/** Scene colours for the stage: material colours, no text pair, so no target applies. */
function scene(seed: number, scheme: Scheme): ScenePalette {
  const hue = between(seed, `${scheme}.sceneHue`, 0, 360);
  const accentHue = between(seed, `${scheme}.accentHue`, 0, 360);
  const material = (key: string, chroma: number, target: number, degrees: number): Hex => {
    const angle = (degrees * Math.PI) / 180;
    return hexFromLinear(atLuminance(clipToGamut(0.5, chroma, angle), target), "down");
  };
  return {
    base: material("base", 0.02, between(seed, `${scheme}.base`, 0.55, 0.7), hue),
    accent: material("accent", 0.2, between(seed, `${scheme}.sceneAccent`, 0.55, 0.65), accentHue),
    metal: material("metal", 0.004, between(seed, `${scheme}.metal`, 0.62, 0.78), hue),
    glass: material("glass", 0.045, between(seed, `${scheme}.glass`, 0.72, 0.8), hue),
    emissive: material("emissive", 0.19, between(seed, `${scheme}.emissive`, 0.7, 0.82), accentHue),
  };
}

/** Options a generated look takes: a seed, and optionally the one scheme it is made for. */
export interface GenerateOptions {
  readonly scheme?: Scheme;
}

/**
 * A complete look from one seed. Deterministic: the same seed and options give the same `Preset`, byte for byte.
 * Without a scheme the look serves both, like `neutral`; with one it holds that scheme and says so, like the Omarchy themes.
 */
export function generateLook(seed: number, options: GenerateOptions = {}): Preset {
  const normalised = Math.trunc(seed) >>> 0;
  const scheme = options.scheme;
  const light = palette(normalised, "light");
  const dark = palette(normalised, "dark");
  const fixed = scheme === undefined ? undefined : scheme;
  const id = fixed === undefined ? `generated-${String(normalised)}` : `generated-${String(normalised)}-${fixed}`;
  const name = fixed === undefined ? `Generated ${String(normalised)}` : `Generated ${String(normalised)} (${fixed})`;
  const materials = scene(normalised, fixed ?? "dark");
  const surface = (fixed === "light" ? light : dark).surface;
  const sceneLook: SceneLookPalette = { ...materials, ...deriveSceneLighting(materials, fixed ?? "dark", surface) };
  return {
    id,
    name,
    category: "generated",
    ...(fixed === undefined ? {} : { scheme: fixed }),
    light: fixed === "dark" ? dark : light,
    dark: fixed === "light" ? light : dark,
    scene: sceneLook,
    generated: { seed: normalised },
  };
}

export type InterfaceBandKey = keyof typeof BANDS.light;

/** Target relative luminance the generator aimed this interface token at (for tests). */
export function constructionLuminanceTarget(seed: number, scheme: Scheme, key: InterfaceBandKey): number {
  const band = BANDS[scheme];
  return between(seed, `${scheme}.${key}`, band[key][0], band[key][1]);
}

/** Whether a realised token should sit above or below its construction target after rounding. */
export function tokenLuminanceSide(scheme: Scheme, key: string): "up" | "down" {
  return isBackground(key) ? (scheme === "light" ? "up" : "down") : scheme === "light" ? "down" : "up";
}

/** The relative luminance a colour ended at, for a reader checking a pair by hand. */
export const luminanceOf = (hex: Hex): number => luminanceOfLinear(toLinear(hex));
