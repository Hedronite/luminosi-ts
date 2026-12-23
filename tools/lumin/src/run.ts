// The commands that work with no checkout, run the same way by the repository's CLI and by the installed one. Each module
// is loaded when its command is asked for, so a command that reads nothing built works in a fresh clone.
import { parseArgs } from "node:util";
import type { PackListing } from "./catalog.js";
import { fail, type Envelope } from "./envelope.js";
import type { Operation } from "./scene/rows.js";

/** Where a run gets what differs between a checkout and an installed package. */
export interface CommandHost {
  /** The folder `add` copies source from: the repository, or the package's snapshot of it. */
  readonly sourceRoot: string;
  readonly operations: () => Promise<readonly Operation[]>;
  readonly iconPacks: () => Promise<readonly PackListing[]>;
}

export const portableCommands = ["kinds", "list", "search", "show", "icon-packs", "tokens", "add", "scene"] as const;

export const isPortable = (command: string): command is (typeof portableCommands)[number] =>
  portableCommands.some((known) => known === command);

const catalog = () => import("./catalog.js");

/** Runs one of the portable commands. */
export async function runPortable(
  command: (typeof portableCommands)[number],
  rest: readonly string[],
  host: CommandHost,
): Promise<Envelope> {
  if (command === "tokens") return (await import("./tokens/command.js")).tokensCommand(rest);
  if (command === "add") return (await import("./add/command.js")).addCommand(rest, host.sourceRoot);
  // The scene operations take their flags from the operation table, so they are read before the fixed list below.
  if (command === "scene") return (await import("./scene/dispatch.js")).runScene(rest, await host.operations());
  let parsed;
  try {
    parsed = parseArgs({
      args: [...rest],
      allowPositionals: true,
      options: {
        kind: { type: "string" },
        package: { type: "string" },
        tag: { type: "string" },
        limit: { type: "string" },
        newest: { type: "boolean" },
      },
    });
  } catch (error: unknown) {
    return fail(command, "usage", error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  const limit = values.limit === undefined ? undefined : Number.parseInt(values.limit, 10);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
    return fail(command, "usage", "--limit must be a positive integer");
  const kind = values.kind === undefined ? {} : { kind: values.kind };
  switch (command) {
    case "kinds":
      return (await catalog()).kinds();
    case "list":
      return (await catalog()).list({
        ...kind,
        ...(values.package === undefined ? {} : { package: values.package }),
        ...(values.tag === undefined ? {} : { tag: values.tag }),
        ...(limit === undefined ? {} : { limit }),
        newest: values.newest === true,
      });
    case "search":
      return (await catalog()).search(positionals.join(" "), { ...kind, ...(limit === undefined ? {} : { limit }) });
    case "show":
      if (positionals[0] === undefined) return fail("show", "usage", "show needs an asset id");
      return (await catalog()).show(positionals[0]);
    case "icon-packs":
      return (await catalog()).iconPacks(await host.iconPacks());
  }
}
