import { z } from "zod";

export const dtcgColorValueSchema = z.union([
  z.string().regex(/^#[0-9a-f]{6}$/i),
  z.object({
    colorSpace: z.literal("srgb"),
    components: z.tuple([z.number(), z.number(), z.number()]),
    hex: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
  }),
]);

export const dtcgColorTokenSchema = z.object({
  $type: z.literal("color"),
  $value: dtcgColorValueSchema,
  $description: z.string().optional(),
});

export const dtcgNumberTokenSchema = z.object({
  $type: z.literal("number"),
  $value: z.number(),
  $description: z.string().optional(),
});

export const dtcgStringTokenSchema = z.object({
  $type: z.literal("string"),
  $value: z.string(),
  $description: z.string().optional(),
});

export const dtcgDimensionTokenSchema = z.object({
  $type: z.literal("dimension"),
  $value: z.string(),
  $description: z.string().optional(),
});

const paletteLeafSchema = dtcgColorTokenSchema;

export const paletteGroupSchema = z.object({
  surface: paletteLeafSchema,
  surfaceRaised: paletteLeafSchema,
  fg: paletteLeafSchema,
  fgMuted: paletteLeafSchema,
  line: paletteLeafSchema,
  accent: paletteLeafSchema,
  accentText: paletteLeafSchema,
  onAccent: paletteLeafSchema,
});

export const toneMappingSchema = z.enum(["aces", "agx", "neutral"]);

export const sceneGroupSchema = z.object({
  base: dtcgColorTokenSchema,
  accent: dtcgColorTokenSchema,
  metal: dtcgColorTokenSchema,
  glass: dtcgColorTokenSchema,
  emissive: dtcgColorTokenSchema,
  key: dtcgColorTokenSchema,
  fill: dtcgColorTokenSchema,
  rim: dtcgColorTokenSchema,
  ambient: dtcgColorTokenSchema,
  sky: dtcgColorTokenSchema,
  ground: dtcgColorTokenSchema,
  toneMapping: dtcgStringTokenSchema,
  exposure: dtcgNumberTokenSchema,
});

export const metadataSchema = z
  .object({
    "luminosi-version": z.string(),
    "preset.id": z.string(),
    "preset.name": z.string(),
    "preset.category": z.enum(["core", "virtualmachinist", "omarchy", "generated"]),
    "preset.scheme": z.enum(["light", "dark"]).optional(),
    "preset.credit": z.string().optional(),
    "preset.generated.seed": z.number().optional(),
  })
  .passthrough();

export const dtcgDocumentSchema = z
  .object({
    $metadata: metadataSchema,
    light: paletteGroupSchema,
    dark: paletteGroupSchema,
    scene: sceneGroupSchema,
    scales: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export type DtcgDocument = z.infer<typeof dtcgDocumentSchema>;