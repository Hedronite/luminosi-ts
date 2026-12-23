import type { Preset } from "@hedronite/lts-tokens";

export type TokenExportFormat = "dtcg" | "figma";

async function interchange() {
  return import("@hedronite/lts-tokens/interchange");
}

export async function serializeLookExport(preset: Preset, format: TokenExportFormat): Promise<string> {
  const { canonicalJson, toDtcg, toFigmaVariables } = await interchange();
  if (format === "dtcg") {
    return `${canonicalJson(toDtcg(preset))}\n`;
  }
  return `${JSON.stringify(toFigmaVariables(preset), null, 2)}\n`;
}

export function downloadFilename(preset: Preset, format: TokenExportFormat): string {
  const ext = format === "dtcg" ? "dtcg.json" : "figma-variables.json";
  return `${preset.id}.${ext}`;
}
