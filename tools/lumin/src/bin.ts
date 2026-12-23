#!/usr/bin/env node
// The installed `lumin`. What it reads beside itself is written by the package's build (build-package.ts): the source
// `add` copies from, and the list of icon packs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { publishedOperations, runPublished } from "./published.js";
import type { CommandHost } from "./run.js";

const beside = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const packList = z.array(
  z.strictObject({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    count: z.number(),
    license: z.string(),
    credit: z.string(),
    source: z.string(),
    from: z.string(),
  }),
);

const host: CommandHost = {
  sourceRoot: beside("./snapshot"),
  operations: publishedOperations,
  iconPacks: () => Promise.resolve(packList.parse(JSON.parse(readFileSync(beside("./data/icon-packs.json"), "utf8")))),
};

if (process.argv[2] === "mcp") {
  // The MCP server speaks JSON-RPC on stdout for as long as its input lasts, so it prints no envelope of its own; it ends when stdin does.
  const { mcpMain } = await import("./mcp/command.js");
  process.exitCode = await mcpMain(process.argv.slice(3), {
    operations: await publishedOperations(),
    installRoot: beside(".."),
    renders: false,
  });
} else {
  const envelope = await runPublished(process.argv.slice(2), host);
  console.log(JSON.stringify(envelope));
  process.exitCode = envelope.ok ? 0 : envelope.exit;
}
