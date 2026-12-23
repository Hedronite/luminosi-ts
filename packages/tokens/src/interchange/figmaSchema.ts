import { z } from "zod";
import { toneMappingSchema } from "./dtcgSchema.js";

export const figmaRgba255Schema = z.object({
  r: z.number().min(0).max(255),
  g: z.number().min(0).max(255),
  b: z.number().min(0).max(255),
  a: z.number().min(0).max(255),
});

export const figmaVariableSchema = z.object({
  name: z.string().min(1),
  resolvedType: z.enum(["COLOR", "FLOAT", "STRING"]),
  valuesByMode: z.record(z.string(), z.union([figmaRgba255Schema, z.number(), z.string()])),
  scopes: z.array(z.string()).optional(),
});

export const figmaCollectionSchema = z.object({
  name: z.string().min(1),
  modes: z.array(z.object({ modeId: z.string(), name: z.string() })).min(1),
  variables: z.array(figmaVariableSchema),
});

export const figmaVariablesFileSchema = z.object({
  version: z.literal("1.0"),
  collections: z.array(figmaCollectionSchema).min(1),
});

export type FigmaVariablesFile = z.infer<typeof figmaVariablesFileSchema>;
export type FigmaVariable = z.infer<typeof figmaVariableSchema>;

export const presetMetaSchema = z.object({
  "preset.id": z.string(),
  "preset.name": z.string(),
  "preset.category": z.enum(["core", "virtualmachinist", "omarchy", "generated"]),
  "preset.scheme": z.enum(["light", "dark"]).optional(),
  "preset.credit": z.string().optional(),
  "preset.generated.seed": z.number().optional(),
});

export { toneMappingSchema };
