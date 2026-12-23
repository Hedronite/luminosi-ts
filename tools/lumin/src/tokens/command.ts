import { parseArgs } from "node:util";
import { fail, type Envelope } from "../envelope.js";
import { tokensExport } from "./export.js";
import { tokensImport } from "./import.js";

const usage =
  "tokens export --look <id> --format dtcg|figma [--out FILE] [--include-scales|--no-include-scales] | tokens import <FILE> --format dtcg|figma --id <slug> --name <name> [--dry-run] [--strict] [--out FILE]";

function tokenFormat(value: string): "dtcg" | "figma" | undefined {
  if (value === "dtcg" || value === "figma") {
    return value;
  }
  return undefined;
}

function parseIncludeScales(values: {
  readonly "include-scales"?: boolean;
  readonly "no-include-scales"?: boolean;
}): boolean {
  if (values["no-include-scales"] === true) {
    return false;
  }
  if (values["include-scales"] === true) {
    return true;
  }
  return true;
}

function tokensExportCommand(args: readonly string[]): Envelope {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        look: { type: "string" },
        format: { type: "string" },
        out: { type: "string" },
        "include-scales": { type: "boolean" },
        "no-include-scales": { type: "boolean" },
      },
    });
  } catch (error: unknown) {
    return fail("tokens export", "usage", error instanceof Error ? error.message : String(error));
  }
  if (parsed.positionals.length > 0) {
    return fail("tokens export", "usage", `unexpected argument "${parsed.positionals[0] ?? ""}"`);
  }
  const look = parsed.values.look;
  const format = parsed.values.format;
  if (look === undefined || format === undefined) {
    return fail("tokens export", "usage", "tokens export needs --look and --format");
  }
  const parsedFormat = tokenFormat(format);
  if (parsedFormat === undefined) {
    return fail("tokens export", "usage", '--format must be "dtcg" or "figma"');
  }
  return tokensExport({
    look,
    format: parsedFormat,
    ...(parsed.values.out === undefined ? {} : { out: parsed.values.out }),
    includeScales: parseIncludeScales(parsed.values),
  });
}

function tokensImportCommand(args: readonly string[]): Envelope {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        format: { type: "string" },
        id: { type: "string" },
        name: { type: "string" },
        out: { type: "string" },
        "dry-run": { type: "boolean" },
        strict: { type: "boolean" },
      },
    });
  } catch (error: unknown) {
    return fail("tokens import", "usage", error instanceof Error ? error.message : String(error));
  }
  const file = parsed.positionals[0];
  if (file === undefined) {
    return fail("tokens import", "usage", "tokens import needs a FILE path");
  }
  if (parsed.positionals.length > 1) {
    return fail("tokens import", "usage", `unexpected argument "${parsed.positionals[1] ?? ""}"`);
  }
  const format = parsed.values.format;
  const id = parsed.values.id;
  const name = parsed.values.name;
  if (format === undefined || id === undefined || name === undefined) {
    return fail("tokens import", "usage", "tokens import needs --format, --id, and --name");
  }
  const parsedFormat = tokenFormat(format);
  if (parsedFormat === undefined) {
    return fail("tokens import", "usage", '--format must be "dtcg" or "figma"');
  }
  return tokensImport({
    file,
    format: parsedFormat,
    id,
    name,
    dryRun: parsed.values["dry-run"] === true,
    strict: parsed.values.strict === true,
    ...(parsed.values.out === undefined ? {} : { out: parsed.values.out }),
  });
}

export function tokensCommand(argv: readonly string[]): Envelope {
  const [sub, ...rest] = argv;
  if (sub === "export") {
    return tokensExportCommand(rest);
  }
  if (sub === "import") {
    return tokensImportCommand(rest);
  }
  if (sub === undefined) {
    return fail("tokens", "usage", usage);
  }
  return fail("tokens", "usage", `unknown tokens subcommand "${sub}". ${usage}`);
}
