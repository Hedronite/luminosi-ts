import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalJson, toDtcg, toFigmaVariables } from "@hedronite/lts-tokens/interchange";
import { fail, ok, type Envelope } from "../envelope.js";
import { closestLookIds, presetById } from "./resolve.js";

export type TokensExportInput = {
  readonly look: string;
  readonly format: "dtcg" | "figma";
  readonly out?: string;
  readonly includeScales: boolean;
};

function serialize(
  format: TokensExportInput["format"],
  preset: NonNullable<ReturnType<typeof presetById>>,
  includeScales: boolean,
): string {
  if (format === "dtcg") {
    return `${canonicalJson(toDtcg(preset, { includeScales }))}\n`;
  }
  return `${JSON.stringify(toFigmaVariables(preset, { includeScales }), null, 2)}\n`;
}

export function tokensExport(input: TokensExportInput): Envelope {
  const command = "tokens export";
  const preset = presetById(input.look);
  if (preset === undefined) {
    return fail(command, "unknown_look", `no look "${input.look}"`, { matches: closestLookIds(input.look) });
  }
  const text = serialize(input.format, preset, input.includeScales);
  const bytes = Buffer.byteLength(text, "utf8");
  if (input.out !== undefined) {
    const target = resolve(input.out);
    if (existsSync(target)) {
      return fail(command, "exists", `refusing to overwrite existing file: ${target}`);
    }
    try {
      writeFileSync(target, text, "utf8");
    } catch (error: unknown) {
      return fail(command, "failed", error instanceof Error ? error.message : String(error));
    }
    return ok(command, { lookId: preset.id, format: input.format, bytes, written: target });
  }
  const document: unknown = JSON.parse(text.trimEnd());
  return ok(command, { lookId: preset.id, format: input.format, bytes, written: null, document });
}
