// Oklch to linear sRGB, and the in-gamut projection the generator uses. Oklch is where hue and chroma are chosen (a
// perceptual wheel), linear light is where luminance is decided (the generator's targets), and the gamut clip is a bounded
// numeric projection at a fixed step count — it touches chroma only, never the luminance a pair depends on.

import type { Linear } from "./color.js";

/** Oklab (L 0–1, a, b) to linear sRGB. */
export function oklabToLinear(L: number, a: number, b: number): Linear {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Linear sRGB to Oklab, for reading a hue back out of a computed colour. */
export function linearToOklab([r, g, b]: Linear): readonly [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How many steps the gamut projection may take. Fixed, so the result never depends on how far out a colour lands. */
const GAMUT_STEPS = 8;
const EDGE = 1e-6;

/** True when every channel of a linear colour is inside [0, 1]. */
export function inGamut(colour: Linear): boolean {
  return colour.every((channel) => channel >= -EDGE && channel <= 1 + EDGE);
}

/**
 * A chroma-reduced colour inside sRGB: bisect chroma toward zero in a fixed number of steps and keep the last in-gamut
 * candidate. Hue and Oklab lightness are untouched, so only saturation pays for the clip.
 */
export function clipToGamut(L: number, chroma: number, hue: number): Linear {
  const at = (c: number): Linear => oklabToLinear(L, c * Math.cos(hue), c * Math.sin(hue));
  let best = at(0);
  if (inGamut(at(chroma))) return at(chroma);
  let low = 0;
  let high = chroma;
  for (let step = 0; step < GAMUT_STEPS; step += 1) {
    const mid = (low + high) / 2;
    const candidate = at(mid);
    if (inGamut(candidate)) {
      best = candidate;
      low = mid;
    } else {
      high = mid;
    }
  }
  return best;
}
