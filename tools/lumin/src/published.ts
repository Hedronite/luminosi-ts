// The installed `lumin`: the commands that need no checkout, and for every other one the same answer, that it needs one.
import { fail, type Envelope } from "./envelope.js";
import { isPortable, portableCommands, runPortable, type CommandHost } from "./run.js";
import type { Operation } from "./scene/rows.js";

/** The repository's commands that the published package leaves out: they read a checkout, or lean on its private tools. */
export const needsCheckoutCommands = [
  "packages",
  "budgets",
  "boundaries",
  "check",
  "new-icon",
  "new-object",
  "review-object",
  "study",
  "adopt",
  "adopt-skill",
  "vendor",
  "ui-facts",
  "ui-render",
] as const;

const needsCheckout = (command: string): Envelope =>
  fail(
    command,
    "needs_checkout",
    `lumin ${command} needs a LuminosiTS checkout and is not part of the installed package: clone https://github.com/Hedronite/luminosi-ts and run \`bun run lumin ${command}\` there`,
  );

const publishedUsage = `commands: ${portableCommands.join(" | ")} | mcp [--root PATH]... [--allow-write]. These need a LuminosiTS checkout: ${needsCheckoutCommands.join(", ")}, scene render, mcp --allow-render.`;

/** The scene operations as installed: every row, with drawing answering that it needs a checkout. */
export const publishedOperations = async (): Promise<readonly Operation[]> => {
  const { operationsWith } = await import("./scene/rows.js");
  return operationsWith(() => Promise.resolve(needsCheckout("scene render")));
};

/** Runs the installed CLI's command line (not `mcp`, which serves rather than answers). */
export async function runPublished(argv: readonly string[], host: CommandHost): Promise<Envelope> {
  const [command = "", ...rest] = argv;
  if (isPortable(command)) return runPortable(command, rest, host);
  if (needsCheckoutCommands.some((known) => known === command)) return needsCheckout(command);
  return fail(
    command || "lumin",
    "usage",
    command === "" ? publishedUsage : `unknown command "${command}". ${publishedUsage}`,
  );
}
