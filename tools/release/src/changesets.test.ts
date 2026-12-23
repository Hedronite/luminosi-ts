// The release rules that need no network and no git history: the config as ruled, and the pending changesets.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { changesetDir, changesetProblems, parseChangeset, pendingChangesets } from "./changesets.js";
import { identityOf, publishableFolders, root } from "./packages.js";
import { headRef, isReleaseBranch, ownRepo, releaseExemption } from "./versions.js";

const read = (path: string): string => readFileSync(join(root, path), "utf8");
const rootManifest = z
  .looseObject({ scripts: z.record(z.string(), z.string()), devDependencies: z.record(z.string(), z.string()) })
  .parse(JSON.parse(read("package.json")));

const packages = [
  { name: "@hedronite/lts-a", version: "0.0.0" },
  { name: "@hedronite/lts-b", version: "0.2.0" },
];
const problems = (...lines: readonly string[]): string =>
  changesetProblems([parseChangeset("one.md", `---\n${lines.join("\n")}\n---\n\nA change.\n`)], packages).join("\n");

describe("changesetProblems", () => {
  it("passes a minor or patch for packages that exist", () => {
    expect(problems('"@hedronite/lts-a": minor', "'@hedronite/lts-b': patch")).toBe("");
  });

  it("refuses a major at 0.x, a package that is not publishable, and a new package left out", () => {
    expect(problems('"@hedronite/lts-a": major')).toContain("never major");
    expect(problems('"@hedronite/lts-a": minor', '"catalog": patch')).toContain(
      '"catalog" is not a publishable package',
    );
    expect(problems('"@hedronite/lts-b": patch')).toContain('"@hedronite/lts-a" has never been released');
    expect(changesetProblems([], [{ name: "@hedronite/lts-b", version: "0.2.0" }])).toEqual([]);
  });

  it("refuses a file that is not a changeset", () => {
    expect(() => parseChangeset("x.md", "no front matter")).toThrow("x.md");
    expect(() => parseChangeset("x.md", '---\n"a": huge\n---\n\nText.\n')).toThrow("not a release line");
    expect(() => parseChangeset("x.md", '---\n"a": patch\n---\n')).toThrow("then a summary");
  });
});

describe("isReleaseBranch", () => {
  const before = new Map([["a", "0.0.0"]]);

  const moved = new Map([["a", "0.1.0"]]);

  it("is release/next with no changeset left and a version moved, and nothing else", () => {
    expect(isReleaseBranch("release/next", 0, before, moved)).toBe(true);
    expect(isReleaseBranch("release/next", 1, before, moved)).toBe(false);
    expect(isReleaseBranch("release/next", 0, before, new Map([["a", "0.0.0"]]))).toBe(false);
    // A package that is new on the branch is a change to describe, not a release.
    expect(
      isReleaseBranch(
        "release/next",
        0,
        before,
        new Map([
          ["a", "0.0.0"],
          ["b", "0.0.0"],
        ]),
      ),
    ).toBe(false);
  });

  it("is no other branch, whatever its versions did", () => {
    const others = ["main", "release/next-2", "feature/release/next", "release", "bump-by-hand", "HEAD", ""];
    expect(others.filter((head) => isReleaseBranch(head, 0, before, moved))).toEqual([]);
  });

  it("reads the branch from the pull request's head, then the pushed ref, then git", () => {
    const git = (): string => "from-git";
    expect(headRef({ GITHUB_HEAD_REF: "release/next", GITHUB_REF_NAME: "12/merge" }, git)).toBe("release/next");
    expect(headRef({ GITHUB_HEAD_REF: "", GITHUB_REF_NAME: "main" }, git)).toBe("main");
    expect(headRef({}, git)).toBe("from-git");
  });
});

describe("the release branch's repository", () => {
  const before = new Map([["a", "0.0.0"]]);
  const moved = new Map([["a", "0.1.0"]]);
  const base = { full_name: "Hedronite/luminosi-ts" };
  const of = (head: string): unknown => ({ repository: base, pull_request: { head: { repo: { full_name: head } } } });
  const exempt = (payload: unknown, head = "release/next"): boolean =>
    releaseExemption({ head, pending: 0, before, now: moved, payload });

  it("exempts release/next on our own pull request, and on no payload at all", () => {
    expect(exempt(undefined)).toBe(true);
    expect(exempt(of("Hedronite/luminosi-ts"))).toBe(true);
    // A push carries no pull request: the branch rule stands, as before.
    expect(exempt({ repository: base })).toBe(true);
  });

  it("refuses a fork's release/next, and anything it cannot read", () => {
    expect(exempt(of("someone/luminosi-ts"))).toBe(false);
    expect(exempt({})).toBe(false);
    expect(exempt({ repository: base, pull_request: { head: { repo: {} } } })).toBe(false);
    // The same refusal through the head ref the runner reports: the name alone is never enough.
    expect(
      isReleaseBranch(
        headRef({ GITHUB_HEAD_REF: "release/next" }, () => "unused"),
        0,
        before,
        moved,
      ) && ownRepo(of("someone/luminosi-ts")),
    ).toBe(false);
  });
});

describe("this repository's release setup", () => {
  it("has the changesets config as ruled: one fixed group, private packages versioned and never tagged, apps and tools ignored", () => {
    const config: unknown = JSON.parse(readFileSync(join(changesetDir, "config.json"), "utf8"));
    expect(config).toEqual({
      changelog: "@changesets/cli/changelog",
      commit: false,
      fixed: [["@hedronite/*"]],
      linked: [],
      access: "public",
      baseBranch: "main",
      updateInternalDependencies: "patch",
      privatePackages: { version: true, tag: false },
      ignore: ["catalog", "site", "img-to-object", "tool-*"],
      changedFilePatterns: ["src/**", "!src/**/*.test.*", "package.json", "LICENSE*", "CREDITS.md", "licenses/**"],
    });
  });

  it("pins the changesets CLI and runs the status check in `check` and in CI with the history it needs", () => {
    expect(rootManifest.devDependencies["@changesets/cli"]).toBe("3.1.0");
    expect(rootManifest.scripts["release:status"]).toBe("bun tools/release/src/status.ts");
    expect(rootManifest.scripts["check"]).toContain(" && bun run release:status && ");
    const staticJob = /\n {2}static:\n([\s\S]*?)\n {2}unit:\n/.exec(read(".github/workflows/ci.yml"))?.[1] ?? "";
    expect(staticJob).toContain("fetch-depth: 0");
    expect(staticJob).toContain("- run: bun run release:status\n");
  });

  it("releases every package that has never been released, with no major and no unknown name", () => {
    const publishable = publishableFolders().map((folder) => identityOf(folder));
    expect(changesetProblems(pendingChangesets(), publishable)).toEqual([]);
  });
});
