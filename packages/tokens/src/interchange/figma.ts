import { z } from "zod";
import { duration, easing, elevation, radius, spacing, type } from "../scales.js";
import { hydratePreset } from "../presets.js";
import type { Hex } from "../color.js";
import type { Preset, RawPreset } from "../types.js";
import { sortKeysDeep } from "./canonical.js";
import { figmaRgba255ToHex, hexToFigmaRgba255 } from "./colorCodec.js";
import { finalizeContrast } from "./contrast.js";
import { InterchangeValidationError } from "./errors.js";
import {
  figmaRgba255Schema,
  figmaVariablesFileSchema,
  toneMappingSchema,
  type FigmaVariable,
  type FigmaVariablesFile,
} from "./figmaSchema.js";
import type { InterchangeExportOptions, InterchangeImportOptions } from "./options.js";

const LIGHT = "Light";
const DARK = "Dark";
const COLOR_SCOPES = ["ALL_FILLS", "TEXT_FILL", "STROKE_COLOR"] as const;

const paletteKeys = ["surface", "surfaceRaised", "fg", "fgMuted", "line", "accent", "accentText", "onAccent"] as const;

const sceneColorKeys = [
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

function colorVar(name: string, light: Hex, dark: Hex): FigmaVariable {
  return {
    name,
    resolvedType: "COLOR",
    valuesByMode: { [LIGHT]: hexToFigmaRgba255(light), [DARK]: hexToFigmaRgba255(dark) },
    scopes: [...COLOR_SCOPES],
  };
}

function sceneColorVar(name: string, hex: Hex): FigmaVariable {
  const rgba = hexToFigmaRgba255(hex);
  return {
    name,
    resolvedType: "COLOR",
    valuesByMode: { [LIGHT]: rgba, [DARK]: rgba },
    scopes: [...COLOR_SCOPES],
  };
}

function stringVar(name: string, value: string): FigmaVariable {
  return {
    name,
    resolvedType: "STRING",
    valuesByMode: { [LIGHT]: value, [DARK]: value },
  };
}

function floatVar(name: string, value: number): FigmaVariable {
  return {
    name,
    resolvedType: "FLOAT",
    valuesByMode: { [LIGHT]: value, [DARK]: value },
  };
}

function metadataVariables(preset: Preset): FigmaVariable[] {
  const hydrated = hydratePreset(preset);
  const vars: FigmaVariable[] = [
    stringVar("$metadata/preset.category", hydrated.category),
    stringVar("$metadata/preset.id", hydrated.id),
    stringVar("$metadata/preset.name", hydrated.name),
  ];
  if (hydrated.scheme !== undefined) {
    vars.push(stringVar("$metadata/preset.scheme", hydrated.scheme));
  }
  if (hydrated.credit !== undefined) {
    vars.push(stringVar("$metadata/preset.credit", hydrated.credit));
  }
  if (hydrated.generated !== undefined) {
    vars.push(floatVar("$metadata/preset.generated.seed", hydrated.generated.seed));
  }
  return vars;
}

function lookVariables(preset: Preset): FigmaVariable[] {
  const hydrated = hydratePreset(preset);
  const vars: FigmaVariable[] = [...metadataVariables(hydrated)];
  for (const key of paletteKeys) {
    vars.push(colorVar(`interface/${key}`, hydrated.light[key], hydrated.dark[key]));
  }
  for (const key of sceneColorKeys) {
    vars.push(sceneColorVar(`scene/${key}`, hydrated.scene[key]));
  }
  vars.push(stringVar("scene/toneMapping", hydrated.scene.toneMapping));
  vars.push(floatVar("scene/exposure", hydrated.scene.exposure));
  vars.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return vars;
}

function scalesVariables(): FigmaVariable[] {
  const vars: FigmaVariable[] = [];
  for (const [step, value] of Object.entries(type)) {
    vars.push(floatVar(`scales/type/${step}/size`, value.size));
    vars.push(floatVar(`scales/type/${step}/lineBox`, value.lineBox));
    vars.push(floatVar(`scales/type/${step}/leading`, value.leading));
  }
  for (const [step, rem] of Object.entries(spacing)) {
    vars.push(floatVar(`scales/spacing/${step}`, rem));
  }
  for (const [step, rem] of Object.entries(radius)) {
    vars.push(floatVar(`scales/radius/${step}`, rem));
  }
  for (const [step, ms] of Object.entries(duration)) {
    vars.push(floatVar(`scales/duration/${step}`, ms));
  }
  for (const [step, shadow] of Object.entries(elevation)) {
    vars.push(stringVar(`scales/elevation/${step}`, shadow));
  }
  for (const [step, curve] of Object.entries(easing)) {
    vars.push(stringVar(`scales/easing/${step}`, curve));
  }
  vars.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return vars;
}

export function toFigmaVariables(preset: Preset, options?: InterchangeExportOptions): FigmaVariablesFile {
  const includeScales = options?.includeScales ?? true;
  const hydrated = hydratePreset(preset);
  const collections: FigmaVariablesFile["collections"] = [
    {
      name: `LuminosiTS / ${hydrated.name}`,
      modes: [
        { modeId: "light", name: LIGHT },
        { modeId: "dark", name: DARK },
      ],
      variables: lookVariables(hydrated),
    },
    ...(includeScales
      ? [
          {
            name: "LuminosiTS / scales",
            modes: [{ modeId: "default", name: "Default" }],
            variables: scalesVariables(),
          },
        ]
      : []),
  ];
  return figmaVariablesFileSchema.parse(sortKeysDeep({ version: "1.0", collections }));
}

function readRgba(value: unknown): Hex {
  const parsed = figmaRgba255Schema.parse(value);
  return figmaRgba255ToHex(parsed);
}

function varMap(collection: FigmaVariablesFile["collections"][0]): Map<string, FigmaVariable> {
  return new Map(collection.variables.map((v) => [v.name, v]));
}

function readString(vars: Map<string, FigmaVariable>, name: string): string {
  const variable = vars.get(name);
  if (variable === undefined || variable.resolvedType !== "STRING") {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [name], message: `missing STRING variable ${name}` }]),
    );
  }
  const value = variable.valuesByMode[LIGHT] ?? variable.valuesByMode[Object.keys(variable.valuesByMode)[0] ?? ""];
  if (typeof value !== "string") {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [name], message: "expected string" }]),
    );
  }
  return value;
}

function readFloat(vars: Map<string, FigmaVariable>, name: string): number {
  const variable = vars.get(name);
  if (variable === undefined || variable.resolvedType !== "FLOAT") {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [name], message: `missing FLOAT variable ${name}` }]),
    );
  }
  const value = variable.valuesByMode[LIGHT] ?? variable.valuesByMode[Object.keys(variable.valuesByMode)[0] ?? ""];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [name], message: "expected finite number" }]),
    );
  }
  return value;
}

function readInterfaceHex(vars: Map<string, FigmaVariable>, key: string, mode: typeof LIGHT | typeof DARK): Hex {
  const variable = vars.get(`interface/${key}`);
  if (variable === undefined || variable.resolvedType !== "COLOR") {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [`interface/${key}`], message: "missing COLOR variable" }]),
    );
  }
  return readRgba(variable.valuesByMode[mode]);
}

function readSceneHex(vars: Map<string, FigmaVariable>, key: string): Hex {
  const variable = vars.get(`scene/${key}`);
  if (variable === undefined || variable.resolvedType !== "COLOR") {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: [`scene/${key}`], message: "missing COLOR variable" }]),
    );
  }
  return readRgba(variable.valuesByMode[LIGHT] ?? variable.valuesByMode[DARK]);
}

function rawFromLookCollection(collection: FigmaVariablesFile["collections"][0]): RawPreset {
  const vars = varMap(collection);
  const category = z
    .enum(["core", "virtualmachinist", "omarchy", "generated"])
    .parse(readString(vars, "$metadata/preset.category"));
  const id = readString(vars, "$metadata/preset.id");
  const name = readString(vars, "$metadata/preset.name");
  const schemeVar = vars.get("$metadata/preset.scheme");
  const creditVar = vars.get("$metadata/preset.credit");
  const seedVar = vars.get("$metadata/preset.generated.seed");

  const light: RawPreset["light"] = {
    surface: readInterfaceHex(vars, "surface", LIGHT),
    surfaceRaised: readInterfaceHex(vars, "surfaceRaised", LIGHT),
    fg: readInterfaceHex(vars, "fg", LIGHT),
    fgMuted: readInterfaceHex(vars, "fgMuted", LIGHT),
    line: readInterfaceHex(vars, "line", LIGHT),
    accent: readInterfaceHex(vars, "accent", LIGHT),
    accentText: readInterfaceHex(vars, "accentText", LIGHT),
    onAccent: readInterfaceHex(vars, "onAccent", LIGHT),
  };
  const dark: RawPreset["dark"] = {
    surface: readInterfaceHex(vars, "surface", DARK),
    surfaceRaised: readInterfaceHex(vars, "surfaceRaised", DARK),
    fg: readInterfaceHex(vars, "fg", DARK),
    fgMuted: readInterfaceHex(vars, "fgMuted", DARK),
    line: readInterfaceHex(vars, "line", DARK),
    accent: readInterfaceHex(vars, "accent", DARK),
    accentText: readInterfaceHex(vars, "accentText", DARK),
    onAccent: readInterfaceHex(vars, "onAccent", DARK),
  };

  return {
    id,
    name,
    category,
    ...(schemeVar === undefined
      ? {}
      : { scheme: z.enum(["light", "dark"]).parse(readString(vars, "$metadata/preset.scheme")) }),
    ...(creditVar === undefined ? {} : { credit: readString(vars, "$metadata/preset.credit") }),
    ...(seedVar === undefined ? {} : { generated: { seed: readFloat(vars, "$metadata/preset.generated.seed") } }),
    light,
    dark,
    scene: {
      base: readSceneHex(vars, "base"),
      accent: readSceneHex(vars, "accent"),
      metal: readSceneHex(vars, "metal"),
      glass: readSceneHex(vars, "glass"),
      emissive: readSceneHex(vars, "emissive"),
      key: readSceneHex(vars, "key"),
      fill: readSceneHex(vars, "fill"),
      rim: readSceneHex(vars, "rim"),
      ambient: readSceneHex(vars, "ambient"),
      sky: readSceneHex(vars, "sky"),
      ground: readSceneHex(vars, "ground"),
      toneMapping: toneMappingSchema.parse(readString(vars, "scene/toneMapping")),
      exposure: readFloat(vars, "scene/exposure"),
    },
  };
}

export function fromFigmaVariables(input: unknown, options?: InterchangeImportOptions) {
  const parsed = figmaVariablesFileSchema.safeParse(input);
  if (!parsed.success) {
    throw new InterchangeValidationError(parsed.error);
  }
  const look =
    parsed.data.collections.find((c) => c.name.startsWith("LuminosiTS / ") && c.name !== "LuminosiTS / scales") ??
    parsed.data.collections[0];
  if (look === undefined) {
    throw new InterchangeValidationError(
      new z.ZodError([{ code: "custom", path: ["collections"], message: "missing look collection" }]),
    );
  }
  const raw = rawFromLookCollection(look);
  const hydrated = hydratePreset(raw);
  return finalizeContrast(hydrated, raw, options?.strict);
}
