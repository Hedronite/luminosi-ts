import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { Preset } from "@hedronite/lts-tokens";
import {
  fromDtcg,
  fromFigmaVariables,
  InterchangeContrastError,
  InterchangeValidationError,
  toDtcg,
  toFigmaVariables,
  canonicalJson,
} from "@hedronite/lts-tokens/interchange";
import { fail, ok, type Envelope } from "../envelope.js";

const LOOK_ID = /^[a-z0-9][a-z0-9-]*$/;

export type TokensImportInput = {
  readonly file: string;
  readonly format: "dtcg" | "figma";
  readonly id: string;
  readonly name: string;
  readonly dryRun: boolean;
  readonly strict: boolean;
  readonly out?: string;
};

function validateSlug(command: string, id: string): Envelope | null {
  if (!LOOK_ID.test(id)) {
    return fail(command, "usage", "--id must match /^[a-z0-9][a-z0-9-]*$/");
  }
  return null;
}

function validateName(command: string, name: string): Envelope | null {
  if (name.trim() === "") {
    return fail(command, "usage", "--name must be non-empty");
  }
  return null;
}

function applyIdentity(preset: Preset, id: string, name: string): Preset {
  return { ...preset, id, name };
}

function serializeImported(format: TokensImportInput["format"], preset: Preset): string {
  if (format === "dtcg") {
    return `${canonicalJson(toDtcg(preset))}\n`;
  }
  return `${JSON.stringify(toFigmaVariables(preset), null, 2)}\n`;
}

export function tokensImport(input: TokensImportInput): Envelope {
  const command = "tokens import";
  const slugError = validateSlug(command, input.id);
  if (slugError !== null) {
    return slugError;
  }
  const nameError = validateName(command, input.name);
  if (nameError !== null) {
    return nameError;
  }
  const sourcePath = resolve(input.file);
  if (!existsSync(sourcePath)) {
    return fail(command, "failed", `no such file: ${sourcePath}`);
  }
  if (input.out !== undefined) {
    const outPath = resolve(input.out);
    if (outPath === sourcePath) {
      return fail(command, "usage", "--out must differ from the input file");
    }
    if (existsSync(outPath)) {
      return fail(command, "exists", `refusing to overwrite existing file: ${outPath}`);
    }
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(sourcePath, "utf8"));
  } catch (error: unknown) {
    return fail(command, "invalid", error instanceof Error ? error.message : "invalid JSON");
  }

  let result;
  try {
    result =
      input.format === "dtcg"
        ? fromDtcg(raw, { strict: input.strict })
        : fromFigmaVariables(raw, { strict: input.strict });
  } catch (error: unknown) {
    if (error instanceof InterchangeValidationError) {
      return fail(command, "invalid", "token interchange validation failed", { data: { issues: error.issues } });
    }
    if (error instanceof InterchangeContrastError) {
      return fail(command, "contrast", error.message, { data: { contrast: error.report } });
    }
    return fail(command, "failed", error instanceof Error ? error.message : String(error));
  }

  const preset = applyIdentity(result.preset, input.id, input.name);
  let written: string | null = null;
  const payload = {
    format: input.format,
    source: basename(sourcePath),
    preset,
    contrast: result.contrast,
    adjustments: result.contrast.adjustments,
    written,
    dryRun: input.dryRun,
  };

  if (input.dryRun || input.out === undefined) {
    return ok(command, payload);
  }

  const outPath = resolve(input.out);
  const text = serializeImported(input.format, preset);
  try {
    writeFileSync(outPath, text, "utf8");
  } catch (error: unknown) {
    return fail(command, "failed", error instanceof Error ? error.message : String(error));
  }
  written = outPath;
  return ok(command, { ...payload, written });
}
