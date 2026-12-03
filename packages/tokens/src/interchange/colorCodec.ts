import { parseHex, type Hex } from "../color.js";

const HEX_RE = /^#[0-9a-f]{6}$/;

/** Normalize to lowercase #rrggbb. */
function isHexString(value: string): value is Hex {
  return HEX_RE.test(value);
}

export function normalizeHex(hex: string): Hex {
  const raw = hex.startsWith("#") ? hex : `#${hex}`;
  const lower = raw.toLowerCase();
  if (!isHexString(lower)) {
    throw new Error(`not a #rrggbb color: ${hex}`);
  }
  return lower;
}

export type DtcgSrgbColorObject = {
  readonly colorSpace: "srgb";
  readonly components: readonly [number, number, number];
  readonly hex?: string | undefined;
};

export function dtcgColorValueToHex(value: string | DtcgSrgbColorObject): Hex {
  if (typeof value === "string") {
    return normalizeHex(value);
  }
  if (value.hex !== undefined) {
    return normalizeHex(value.hex);
  }
  const [r, g, b] = value.components;
  const max = Math.max(r, g, b);
  const scale = max > 1 ? 1 : 255;
  const toByte = (channel: number): number =>
    Math.round(Math.min(255, Math.max(0, scale === 1 ? channel * 255 : channel)));
  const bytes = [toByte(r), toByte(g), toByte(b)];
  const merged = `#${bytes.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  return normalizeHex(merged);
}

export type FigmaRgba255 = { readonly r: number; readonly g: number; readonly b: number; readonly a: number };

/** Lossless 0–255 sRGB export for Figma dialect. */
export function hexToFigmaRgba255(hex: Hex): FigmaRgba255 {
  const [r, g, b] = parseHex(hex);
  return { r, g, b, a: 255 };
}

export function figmaRgba255ToHex(color: FigmaRgba255): Hex {
  const clamp = (n: number): number => Math.round(Math.min(255, Math.max(0, n)));
  const r = clamp(color.r);
  const g = clamp(color.g);
  const b = clamp(color.b);
  const merged = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  return normalizeHex(merged);
}