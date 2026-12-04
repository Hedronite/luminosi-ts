// The MCP server's host in a checkout: every operation, drawing included, run from the repository root.
import { root } from "../commands.js";
import { operations } from "../scene/table.js";
import type { Host } from "./tools.js";

export const repoHost: Host = { operations, installRoot: root, renders: true };
