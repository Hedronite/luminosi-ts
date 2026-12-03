import { hydratePreset } from "../presets.js";
import type { Hex } from "../color.js";
import type { LookCategoryId, RawPreset, Preset, SceneLookPalette } from "../types.js";
import { sortKeysDeep } from "./canonical.js";
import { dtcgColorValueToHex, normalizeHex } from "./colorCodec.js";
import { finalizeContrast } from "./contrast.js";
import { dtcgColorValueSchema, dtcgDocumentSchema, toneMappingSchema, type DtcgDocument } from "./dtcgSchema.js";
import { InterchangeValidationError } from "./errors.js";
import type { InterchangeExportOptions, InterchangeImportOptions } from "./options.js";
import { scalesDtcgGroup } from "./scalesDocument.js";

const colorLeaf = (hex: Hex) => ({ $type: "color" as const, $value: normalizeHex(hex) });
const stringLeaf = (value: string) => ({ $type: "string" as const, $value: value });
const numberLeaf = (value: number) => ({ $type: "number" as const, $value: value });

function paletteGroup(palette: Preset["light"]): DtcgDocument["light"] {
  return {
    surface: colorLeaf(palette.surface),
    surfaceRaised: colorLeaf(palette.surfaceRaised),
    fg: colorLeaf(palette.fg),
    fgMuted: colorLeaf(palette.fgMuted),
    line: colorLeaf(palette.line),
    accent: colorLeaf(palette.accent),
    accentText: colorLeaf(palette.accentText),
    onAccent: colorLeaf(palette.onAccent),
  };
}

function sceneGroup(scene: SceneLookPalette): DtcgDocument["scene"] {
  return {
    base: colorLeaf(scene.base),
    accent: colorLeaf(scene.accent),
    metal: colorLeaf(scene.metal),
    glass: colorLeaf(scene.glass),
    emissive: colorLeaf(scene.emissive),
    key: colorLeaf(scene.key),
    fill: colorLeaf(scene.fill),
    rim: colorLeaf(scene.rim),
    ambient: colorLeaf(scene.ambient),
    sky: colorLeaf(scene.sky),
    ground: colorLeaf(scene.ground),
    toneMapping: stringLeaf(scene.toneMapping),
    exposure: numberLeaf(scene.exposure),
  };
}

export function toDtcg(preset: Preset, options?: InterchangeExportOptions): DtcgDocument {
  const hydrated = hydratePreset(preset);
  const metadata: DtcgDocument["$metadata"] = {
    "luminosi-version": "1",
    "preset.id": hydrated.id,
    "preset.name": hydrated.name,
    "preset.category": hydrated.category,
    ...(hydrated.scheme === undefined ? {} : { "preset.scheme": hydrated.scheme }),
    ...(hydrated.credit === undefined ? {} : { "preset.credit": hydrated.credit }),
    ...(hydrated.generated === undefined ? {} : { "preset.generated.seed": hydrated.generated.seed }),
  };

  const includeScales = options?.includeScales ?? true;
  const doc: DtcgDocument = {
    $metadata: metadata,
    light: paletteGroup(hydrated.light),
    dark: paletteGroup(hydrated.dark),
    scene: sceneGroup(hydrated.scene),
    ...(includeScales ? { scales: scalesDtcgGroup() } : {}),
  };
  return dtcgDocumentSchema.parse(sortKeysDeep(doc));
}

function readColor(token: { readonly $value: unknown }): Hex {
  const parsed = dtcgColorValueSchema.parse(token.$value);
  return dtcgColorValueToHex(parsed);
}

function mapRaw(doc: DtcgDocument): RawPreset {
  const meta = doc.$metadata;
  const category: LookCategoryId = meta["preset.category"];
  const raw: RawPreset = {
    id: meta["preset.id"],
    name: meta["preset.name"],
    category,
    ...(meta["preset.scheme"] === undefined ? {} : { scheme: meta["preset.scheme"] }),
    ...(meta["preset.credit"] === undefined ? {} : { credit: meta["preset.credit"] }),
    ...(meta["preset.generated.seed"] === undefined
      ? {}
      : { generated: { seed: meta["preset.generated.seed"] } }),
    light: {
      surface: readColor(doc.light.surface),
      surfaceRaised: readColor(doc.light.surfaceRaised),
      fg: readColor(doc.light.fg),
      fgMuted: readColor(doc.light.fgMuted),
      line: readColor(doc.light.line),
      accent: readColor(doc.light.accent),
      accentText: readColor(doc.light.accentText),
      onAccent: readColor(doc.light.onAccent),
    },
    dark: {
      surface: readColor(doc.dark.surface),
      surfaceRaised: readColor(doc.dark.surfaceRaised),
      fg: readColor(doc.dark.fg),
      fgMuted: readColor(doc.dark.fgMuted),
      line: readColor(doc.dark.line),
      accent: readColor(doc.dark.accent),
      accentText: readColor(doc.dark.accentText),
      onAccent: readColor(doc.dark.onAccent),
    },
    scene: {
      base: readColor(doc.scene.base),
      accent: readColor(doc.scene.accent),
      metal: readColor(doc.scene.metal),
      glass: readColor(doc.scene.glass),
      emissive: readColor(doc.scene.emissive),
      key: readColor(doc.scene.key),
      fill: readColor(doc.scene.fill),
      rim: readColor(doc.scene.rim),
      ambient: readColor(doc.scene.ambient),
      sky: readColor(doc.scene.sky),
      ground: readColor(doc.scene.ground),
      toneMapping: toneMappingSchema.parse(doc.scene.toneMapping.$value),
      exposure: doc.scene.exposure.$value,
    },
  };
  return raw;
}

export function fromDtcg(input: unknown, options?: InterchangeImportOptions) {
  const parsed = dtcgDocumentSchema.safeParse(input);
  if (!parsed.success) {
    throw new InterchangeValidationError(parsed.error);
  }
  const raw = mapRaw(parsed.data);
  const hydrated = hydratePreset(raw);
  return finalizeContrast(hydrated, raw, options?.strict);
}