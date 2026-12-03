import { parseArgs } from "node:util";
import { fail, type Envelope } from "../envelope.js";
import { luminAdd } from "./add.js";

const usage = "add <id> --dir DIR [--dry-run] [--force]";

export function addCommand(argv: readonly string[], repoRoot: string): Envelope {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        dir: { type: "string" },
        "dry-run": { type: "boolean" },
        force: { type: "boolean" },
      },
    });
  } catch (error: unknown) {
    return fail("lumin add", "usage", error instanceof Error ? error.message : String(error));
  }
  const id = parsed.positionals[0];
  if (id === undefined) {
    return fail("lumin add", "usage", usage);
  }
  if (parsed.positionals.length > 1) {
    return fail("lumin add", "usage", `unexpected argument "${parsed.positionals[1] ?? ""}"`);
  }
  const dir = parsed.values.dir;
  if (dir === undefined || dir === "") {
    return fail("lumin add", "usage", "add needs --dir");
  }
  return luminAdd(
    {
      id,
      dir,
      dryRun: parsed.values["dry-run"] === true,
      force: parsed.values.force === true,
    },
    { repoRoot },
  );
}
