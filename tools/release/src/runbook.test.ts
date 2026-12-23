// RELEASING.md against the workflows it describes: every variable and secret they read is named there, so the list of
// what the owner supplies cannot fall behind.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRegistry } from "@hedronite/lts-registry";
import { describe, expect, it } from "vitest";
import { root } from "./packages.js";

const read = (path: string): string => readFileSync(join(root, path), "utf8");
const workflows = readdirSync(join(root, ".github/workflows"))
  .map((file) => read(`.github/workflows/${file}`))
  .join("\n");
const runbook = read("RELEASING.md");

/** The repository variables and secrets the workflows read. */
const inputsOf = (source: string): readonly string[] =>
  [
    ...new Set([...source.matchAll(/\b(?:vars|secrets)\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1] ?? "")),
  ].sort();

const unnamed = (source: string, text: string): readonly string[] =>
  inputsOf(source).filter((name) => !text.includes(`\`${name}\``));

/** The environments the workflows' jobs run in. */
const environmentsOf = (source: string): readonly string[] =>
  [...new Set([...source.matchAll(/^ +environment: (\S+)$/gm)].map((match) => match[1] ?? ""))].sort();

/** Those the file does not tell the owner to protect. */
const unprotected = (source: string, text: string): readonly string[] =>
  environmentsOf(source).filter(
    (name) =>
      !text
        .split("\n")
        .some(
          (line) =>
            line.includes(`**The \`${name}\` environment**`) &&
            line.includes("required reviewers") &&
            line.includes("deployment branches limited to `main`"),
        ),
  );

describe("RELEASING.md", () => {
  it("names every variable and secret the workflows read", () => {
    expect(inputsOf(workflows)).toEqual([
      "CF_PAGES_PROJECT_CATALOG",
      "CF_PAGES_PROJECT_SITE",
      "CLOUDFLARE_ACCOUNT_ID",
      "CLOUDFLARE_API_TOKEN",
      "LTS_PUBLISH_ENABLED",
      "RELEASE_GIT_EMAIL",
      "RELEASE_GIT_NAME",
    ]);
    expect(unnamed(workflows, runbook)).toEqual([]);
  });

  it("would not, if a workflow read one more, or the file dropped one", () => {
    expect(unnamed(`${workflows}\n\${{ vars.ANOTHER_ONE }}`, runbook)).toEqual(["ANOTHER_ONE"]);
    expect(unnamed(workflows, runbook.replaceAll("`RELEASE_GIT_EMAIL`", "the address"))).toEqual(["RELEASE_GIT_EMAIL"]);
  });

  it("has the owner protect every environment a job runs in: reviewers, and main alone", () => {
    expect(environmentsOf(workflows)).toEqual(["npm", "pages"]);
    expect(unprotected(workflows, runbook)).toEqual([]);
    expect(runbook).toContain("as secrets of the `pages` environment**, not of the repository");
  });

  it("would not, if a job ran in another environment, or the file dropped a protection", () => {
    expect(unprotected(`${workflows}\n    environment: other\n`, runbook)).toEqual(["other"]);
    expect(unprotected(workflows, runbook.replace("**The `pages` environment**", "**An environment**"))).toEqual([
      "pages",
    ]);
    expect(unprotected(workflows, runbook.replaceAll("deployment branches limited to `main`", "any branch"))).toEqual([
      "npm",
      "pages",
    ]);
  });

  it("lists the other things only the owner can do, the environment before the switch that uses it", () => {
    const said = [
      "**The npm scope.**",
      "**The go-ahead change.**",
      "**One manual first publish for each of the 19 packages.**",
      "**A trusted publisher for each package**",
      "with required reviewers",
      "**Two Pages projects**",
    ];
    expect(said.filter((phrase) => !runbook.includes(phrase))).toEqual([]);
    expect(runbook.indexOf("with required reviewers")).toBeLessThan(runbook.indexOf("`LTS_PUBLISH_ENABLED`"));
    expect(runbook).toContain("bun tools/release/src/deploy/verify.ts");
  });

  it("names no asset as broken before the first publish", () => {
    const registry = loadRegistry();
    expect(runbook).not.toContain("## Blockers before the first publish");
    expect(registry.list().filter((one) => runbook.includes(`lumin add ${one.id}`))).toEqual([]);
  });
});
