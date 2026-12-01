/** An sRGB color as #rrggbb. */
export type Hex = `#${string}`;

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Parses #rrggbb into 0–255 channels. Throws on anything else. */
export function parseHex(hex: string): readonly [number, number, number] {
  const match = HEX.exec(hex);
  if (match === null) {
    throw new Error(`not a #rrggbb color: ${hex}`);
  }
  const [, r = "0", g = "0", b = "0"] = match;
  return [Number.parseInt(r, 16), Number.parseInt(g, 16), Number.parseInt(b, 16)];
}

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG 2 relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2 contrast ratio between two colors, 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Pure black (#000000) and pure white (#ffffff), for neutral mix endpoints and luminance masks. */
export const BLACK: Hex = "#000000";
export const WHITE: Hex = "#ffffff";

/** Mixes two #rrggbb colors in sRGB: t = 0 is `a`, t = 1 is `b`. */
export function mixHex(a: Hex, b: Hex, t: number): Hex {
  const x = parseHex(a);
  const y = parseHex(b);
  const channel = (i: 0 | 1 | 2): string =>
    Math.round(Math.min(255, Math.max(0, x[i] + (y[i] - x[i]) * t)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

// The colour arithmetic `generateLook` builds on. Everything here is exact or correctly rounded on any IEEE host: no
// trigonometric call, no `toFixed`, and the only transcendental (sRGB's transfer curve) is a power that a single platform
// computes the same way for the same input. `mixLinear` is the piece the generator depends on: in linear light, luminance
// is affine in the mix, so a target luminance has a closed form.

/** A colour as linear-light sRGB, 0 to 1 per channel. */
export type Linear = readonly [number, number, number];

/** sRGB 8-bit channel to linear light. */
export function linearise(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear light to the 0–255 sRGB code a display takes. */
export function delinearise(value: number): number {
  const c = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return c * 255;
}

/** WCAG relative luminance of a linear-light colour. */
export function luminanceOfLinear([r, g, b]: Linear): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A #rrggbb colour in linear light. */
export function toLinear(hex: string): Linear {
  const [r, g, b] = parseTriplet(hex);
  return [linearise(r), linearise(g), linearise(b)];
}

function parseTriplet(hex: string): readonly [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new Error(`not a #rrggbb color: ${hex}`);
  const [, r = "00", g = "00", b = "00"] = match;
  return [Number.parseInt(r, 16), Number.parseInt(g, 16), Number.parseInt(b, 16)];
}

/** Mixes two colours in linear light: luminance is affine in `t`, which is what the generator's targets are solved for. */
export function mixLinear(a: Linear, b: Linear, t: number): Linear {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * The linear colour at luminance `target`, moved from `from` toward white or black — whichever side the target is on.
 * Toward black is a scale (hue preserved exactly); toward white is a mix with (1,1,1). Both are closed forms.
 */
export function atLuminance(from: Linear, target: number): Linear {
  const luminance = luminanceOfLinear(from);
  if (luminance <= 0) return [target, target, target];
  if (target >= luminance) {
    const white: Linear = [1, 1, 1];
    return mixLinear(from, white, (target - luminance) / (1 - luminance));
  }
  return [from[0] * (target / luminance), from[1] * (target / luminance), from[2] * (target / luminance)];
}

/**
 * Linear light to #rrggbb, rounding every channel the same way: `up` when the colour must end lighter than its target
 * (so a background keeps its band), `down` when it must end darker (so a text keeps its). The realised luminance is then on
 * the safe side of the target by construction, not by a check.
 */
export function hexFromLinear(colour: Linear, direction: "up" | "down"): Hex {
  const round = direction === "up" ? Math.ceil : Math.floor;
  const channel = (i: 0 | 1 | 2): string => {
    const code = Math.min(255, Math.max(0, round(delinearise(colour[i]))));
    return code.toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}
