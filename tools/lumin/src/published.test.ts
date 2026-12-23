// What the installed `lumin` does with each command: the portable ones run, and every other one says it needs a checkout.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { root } from "./commands.js";
import { mcpMain } from "./mcp/command.js";
import { needsCheckoutCommands, publishedOperations, runPublished } from "./published.js";
import { portableCommands, type CommandHost } from "./run.js";

const host: CommandHost = { sourceRoot: root, operations: publishedOperations, iconPacks: () => Promise.resolve([]) };

describe("the installed lumin", () => {
  it.each(needsCheckoutCommands)("%s answers that it needs a checkout, and does nothing else", async (command) => {
    const envelope = await runPublished([command, "anything", "--flag"], host);
    expect(envelope).toMatchObject({ ok: false, command, kind: "needs_checkout", exit: 1 });
    expect(envelope.ok ? "" : envelope.error).toContain(`lumin ${command} needs a LuminosiTS checkout`);
  });

  it("accounts for every command of the repository's CLI: each runs here or says it needs a checkout", () => {
    const cases = [
      ...readFileSync(join(import.meta.dirname, "cli.ts"), "utf8").matchAll(/^ {4}case "([a-z-]+)":/gm),
    ].map((match) => match[1] ?? "");
    expect(cases.length).toBeGreaterThan(8);
    expect(cases.filter((command) => !needsCheckoutCommands.some((known) => known === command))).toEqual([]);
    const portable: ReadonlySet<string> = new Set(portableCommands);
    expect(needsCheckoutCommands.filter((command) => portable.has(command))).toEqual([]);
  });

  it("answers `scene render` that it needs a checkout, with the row's own input check first", async () => {
    await expect(runPublished(["scene", "render", "doc.json", "--out", "x.png"], host)).resolves.toMatchObject({
      ok: false,
      command: "scene render",
      kind: "needs_checkout",
    });
    await expect(runPublished(["scene", "render", "doc.json"], host)).resolves.toMatchObject({
      ok: false,
      kind: "usage",
      error: "out is required",
    });
  });

  it("runs the portable commands and refuses an unknown one with the list", async () => {
    await expect(runPublished(["kinds"], host)).resolves.toMatchObject({ ok: true, command: "kinds" });
    await expect(runPublished(["search", "crystal", "--limit", "2"], host)).resolves.toMatchObject({ ok: true });
    await expect(runPublished(["icon-packs"], host)).resolves.toMatchObject({
      ok: true,
      data: { packs: [], total: 0 },
    });
    const unknown = await runPublished(["frobnicate"], host);
    expect(unknown).toMatchObject({ ok: false, kind: "usage", exit: 2 });
    expect(unknown.ok ? "" : unknown.error).toContain("These need a LuminosiTS checkout: packages, ");
  });
});

describe("mcp where there is nothing to draw with", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses --allow-render at the start, saying it needs a checkout", async () => {
    const said: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      said.push(String(chunk));
      return true;
    });
    const code = await mcpMain(["--allow-render"], {
      operations: await publishedOperations(),
      installRoot: root,
      renders: false,
    });
    expect(code).toBe(2);
    expect(said.join("")).toContain("--allow-render needs a LuminosiTS checkout");
  });
});
