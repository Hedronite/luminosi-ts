// The API report gate: the built declarations of every package against the report checked in beside it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render, reportChanges, reportFile, reportOf } from "./api.js";
import { pathOf, publishableFolders, root } from "./packages.js";

const files: Readonly<Record<string, string>> = {
  "dist/index.d.ts":
    '/** What it does. */\nexport declare function area(width: number): number;\nexport type { Size } from "./size.js";\nexport declare const kind: import("./kind.js").Kind;\n',
  "dist/size.d.ts": "export interface Size {\n    readonly width: number;\n}\n",
  "dist/kind.d.ts": 'export type Kind = "box";\n',
  "dist/unreached.d.ts": "export declare const hidden: 1;\n",
};
const reportWith = (change: Readonly<Record<string, string>> = {}): string =>
  render("@hedronite/lts-example", [{ entry: ".", types: "dist/index.d.ts" }], (path) => {
    const text = { ...files, ...change }[path];
    if (text === undefined) throw new Error(`no ${path}`);
    return text;
  });

const edit = (path: string, from: string, to: string): string =>
  reportWith({ [path]: (files[path] ?? "").replace(from, to) });

describe("render", () => {
  it("follows re-exports and import() types to every reachable file, in path order, without comments", () => {
    const report = reportWith();
    expect([...report.matchAll(/^## (dist\/.*)$/gm)].map((match) => match[1])).toEqual([
      "dist/index.d.ts",
      "dist/kind.d.ts",
      "dist/size.d.ts",
    ]);
    expect(report).toContain(". -> dist/index.d.ts");
    expect(report).not.toContain("What it does");
    expect(report).not.toContain("hidden");
  });

  it("changes for an added export, a widened parameter and a change behind a re-export, and not for a comment", () => {
    const base = reportWith();
    expect(
      reportChanges(base, edit("dist/index.d.ts", "export type", "export declare const added: 1;\nexport type")),
    ).toContain("+ export declare const added: 1;");
    expect(reportChanges(base, edit("dist/index.d.ts", "width: number)", "width: number | string)"))).toContain(
      "+ export declare function area(width: number | string): number;",
    );
    expect(reportChanges(base, edit("dist/size.d.ts", "readonly width", "width"))).toContain(
      "-     readonly width: number;",
    );
    expect(reportChanges(base, edit("dist/index.d.ts", "What it does", "Said differently"))).toBe("");
  });
});

describe("the checked-in API reports", () => {
  it.each(publishableFolders())("%s matches its api-report.txt", (folder) => {
    const path = join(root, pathOf(folder), reportFile);
    expect(existsSync(path)).toBe(true);
    expect(reportChanges(readFileSync(path, "utf8"), reportOf(folder))).toBe("");
  });
});
