import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { toDtcg } from "@hedronite/lts-tokens/interchange";
import { neutral } from "@hedronite/lts-tokens";
import { tokensCommand } from "./command.js";
import { tokensExport } from "./export.js";
import { tokensImport } from "./import.js";

const json = (value: unknown): string => JSON.stringify(value);

describe("tokens export", () => {
  it("returns the document inline when --out is omitted", () => {
    const envelope = tokensExport({ look: "neutral", format: "dtcg", includeScales: true });
    expect(envelope.ok).toBe(true);
    expect(json(envelope)).toContain('"lookId":"neutral"');
    expect(json(envelope)).toContain('"format":"dtcg"');
    expect(json(envelope)).toContain('"written":null');
    expect(json(envelope)).toContain('"preset.id":"neutral"');
    expect(json(envelope)).toMatch(/"bytes":\d+/);
  });

  it("writes to --out and omits document", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-"));
    const out = join(dir, "neutral.dtcg.json");
    const envelope = tokensExport({ look: "neutral", format: "figma", out, includeScales: false });
    expect(envelope.ok).toBe(true);
    expect(json(envelope)).toContain(JSON.stringify(out).slice(1, -1));
    expect(json(envelope)).not.toContain('"document"');
    expect(readFileSync(out, "utf8")).toContain('"version"');
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses unknown looks with matches", () => {
    const envelope = tokensExport({ look: "neutralx", format: "dtcg", includeScales: true });
    expect(envelope).toMatchObject({ ok: false, kind: "unknown_look", exit: 1 });
  });

  it("refuses existing --out", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-"));
    const out = join(dir, "taken.json");
    writeFileSync(out, "{}", "utf8");
    const envelope = tokensExport({ look: "neutral", format: "dtcg", out, includeScales: true });
    expect(envelope).toMatchObject({ ok: false, kind: "exists", exit: 1 });
    expect(readFileSync(out, "utf8")).toBe("{}");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("tokens import", () => {
  it("returns a full preset and respects dry-run", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-"));
    const file = join(dir, "in.json");
    writeFileSync(file, `${JSON.stringify(toDtcg(neutral))}\n`, "utf8");
    const envelope = tokensImport({
      file,
      format: "dtcg",
      id: "imported-neutral",
      name: "Imported Neutral",
      dryRun: true,
      strict: false,
    });
    expect(envelope.ok).toBe(true);
    const body = json(envelope);
    expect(body).toContain('"id":"imported-neutral"');
    expect(body).toContain('"name":"Imported Neutral"');
    expect(body).toContain('"dryRun":true');
    expect(body).toContain('"written":null');
    expect(body).toContain(neutral.light.surface);
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses --out equal to the input path", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-"));
    const file = join(dir, "same.json");
    writeFileSync(file, "{}", "utf8");
    const envelope = tokensImport({
      file,
      format: "dtcg",
      id: "x",
      name: "X",
      dryRun: false,
      strict: false,
      out: file,
    });
    expect(envelope).toMatchObject({ ok: false, kind: "usage", exit: 2 });
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses existing --out", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-"));
    const file = join(dir, "in.json");
    const out = join(dir, "out.json");
    writeFileSync(file, `${JSON.stringify(toDtcg(neutral))}\n`, "utf8");
    writeFileSync(out, "{}", "utf8");
    const envelope = tokensImport({
      file,
      format: "dtcg",
      id: "z",
      name: "Z",
      dryRun: false,
      strict: false,
      out,
    });
    expect(envelope).toMatchObject({ ok: false, kind: "exists", exit: 1 });
    expect(existsSync(file)).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("tokensCommand", () => {
  it("parses export flags", () => {
    const envelope = tokensCommand(["export", "--look=neutral", "--format=dtcg"]);
    expect(envelope.ok).toBe(true);
  });
});
