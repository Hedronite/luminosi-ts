// The workflows, read as data: what could publish, when, and with what. And what a publish would do, without doing one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { root } from "./packages.js";
import { npmIsTooOld, publishCommand, publishOrder, type Tarball } from "./publish-plan.js";

const permissions = z.record(z.string(), z.string()).optional();
const job = z.looseObject({
  needs: z.union([z.string(), z.array(z.string())]).optional(),
  if: z.string().optional(),
  environment: z.unknown().optional(),
  permissions,
  steps: z.array(z.looseObject({ run: z.string().optional(), uses: z.string().optional(), env: z.record(z.string(), z.string()).optional(), with: z.record(z.string(), z.unknown()).optional() })).optional(),
});
const workflow = z.looseObject({ on: z.record(z.string(), z.unknown()), permissions, jobs: z.record(z.string(), job) });
type Workflow = z.infer<typeof workflow>;

const dir = join(root, ".github/workflows");
const files = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
const text = (file: string): string => readFileSync(join(dir, file), "utf8");
const read = (source: string): Workflow => workflow.parse(parse(source));

const publishes = /\b(npm|bun|pnpm|yarn)\s+publish\b|\bchangeset\s+publish\b|publish\.ts\b|--dry-run[^\n]*publish/;

/** Everything about the release workflow that lets, or stops, a publish. */
export function releaseProblems(release: string, others: Readonly<Record<string, string>>): readonly string[] {
  const parsed = read(release);
  const problems: string[] = [];
  const say = (ok: boolean, problem: string): void => {
    if (!ok) problems.push(problem);
  };
  say(Object.keys(parsed.on).join() === "workflow_dispatch", `release is triggered by ${Object.keys(parsed.on).join(", ")}, not by dispatch alone`);
  say(JSON.stringify(parsed.permissions) === '{"contents":"read"}', "release does not default to read-only permissions");
  const publish = parsed.jobs["publish"];
  say(publish?.if === "inputs.step == 'publish' && github.ref == 'refs/heads/main' && vars.LTS_PUBLISH_ENABLED == 'true'", `publish runs if: ${publish?.if ?? "always"}`);
  say(publish?.environment === "npm", "publish is not in the npm environment");
  say(publish?.permissions?.["id-token"] === "write", "publish cannot make an identity token");
  for (const [name, one] of Object.entries(parsed.jobs)) {
    const runs = (one.steps ?? []).map((step) => step.run ?? "").join("\n");
    say(name === "publish" || one.permissions?.["id-token"] === undefined, `${name} may make an identity token`);
    say(name === "version" || name === "publish" || one.permissions === undefined, `${name} widens its permissions`);
    say(name === "publish" || !publishes.test(runs), `${name} publishes`);
    const pushes = runs.split("\n").filter((line) => /\bgit\s+push\b/.test(line));
    say(pushes.every((line) => name === "version" && line.trim() === "git push origin HEAD:refs/heads/release/next"), `${name} pushes: ${pushes.join("; ")}`);
  }
  say(!/\bsecrets\b/.test(release.replace(/^\s*#.*$/gm, "")), "release names a secret");
  say(!/NODE_AUTH_TOKEN|NPM_TOKEN|_authToken|registry-url/.test(release), "release sets up a token or a registry login");
  for (const [file, source] of Object.entries(others)) {
    const other = read(source);
    const runs = Object.values(other.jobs).flatMap((one) => (one.steps ?? []).map((step) => step.run ?? ""));
    say(!runs.some((run) => publishes.test(run)), `${file} publishes`);
    say(other.permissions?.["id-token"] === undefined && Object.values(other.jobs).every((one) => one.permissions?.["id-token"] === undefined), `${file} may make an identity token`);
  }
  return problems;
}

const release = text("release.yml");
const others = Object.fromEntries(files.filter((file) => file !== "release.yml").map((file) => [file, text(file)]));
const edit = (source: string, from: string, to: string): string => {
  if (!source.includes(from)) throw new Error(`nothing to edit: ${from}`);
  return source.replace(from, to);
};

describe("what could publish", () => {
  it("is the publish job of the release workflow alone, by hand, on main, behind the variable", () => {
    expect(Object.keys(others)).toContain("ci.yml");
    expect(releaseProblems(release, others)).toEqual([]);
  });

  it.each([
    ["a push trigger", "on:\n  workflow_dispatch:", "on:\n  push:\n  workflow_dispatch:", "is triggered by push"],
    ["the variable guard gone", " && vars.LTS_PUBLISH_ENABLED == 'true'", "", "publish runs if:"],
    ["no environment", "    environment: npm\n", "", "not in the npm environment"],
    ["another job with a token", "      contents: write\n", "      contents: write\n      id-token: write\n", "version may make an identity token"],
    ["a publish elsewhere in it", "      - run: bun run consumer\n", "      - run: bun run consumer\n      - run: npm publish x.tgz\n", "pack publishes"],
    ["a push to main", "git push origin HEAD:refs/heads/release/next", "git push origin HEAD:main", "version pushes"],
    ["a forced push", "git push origin HEAD:refs/heads/release/next", "git push --force origin HEAD:refs/heads/release/next", "version pushes"],
    ["a secret", "          LTS_PUBLISH_ENABLED: ${{ vars.LTS_PUBLISH_ENABLED }}", "          LTS_PUBLISH_ENABLED: ${{ vars.LTS_PUBLISH_ENABLED }}\n          T: ${{ secrets.T }}", "names a secret"],
    ["a registry login", "          node-version: 24\n      - uses: oven-sh", "          node-version: 24\n          registry-url: https://registry.npmjs.org\n      - uses: oven-sh", "registry login"],
  ])("would not be with %s", (_label, from, to, problem) => {
    expect(releaseProblems(edit(release, from, to), others).join("\n")).toContain(problem);
  });

  it("would not be if the CI workflow published, or made a token", () => {
    const ci = others["ci.yml"] ?? "";
    expect(releaseProblems(release, { "ci.yml": edit(ci, "      - run: bun run knip\n", "      - run: bun run knip\n      - run: npm publish --dry-run\n") }).join()).toContain("ci.yml publishes");
    expect(releaseProblems(release, { "ci.yml": edit(ci, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  id-token: write\n") }).join()).toContain("ci.yml may make an identity token");
  });
});

describe("the pull request's pack job", () => {
  const ci = read(others["ci.yml"] ?? "");

  it("packs, lints and runs the consumer, and the required check waits for it", () => {
    const runs = (ci.jobs["pack"]?.steps ?? []).map((step) => step.run ?? "").filter((run) => run !== "");
    expect(runs).toEqual(expect.arrayContaining(["bun run build", "bunx turbo run test --filter=tool-release", "bun run consumer:prime", "bun run consumer"]));
    expect(ci.jobs["check"]?.needs).toContain("pack");
  });
});

describe("publishOrder", () => {
  const pack = (name: string, dependencies: Readonly<Record<string, string>> = {}, more: Partial<Tarball> = {}): Tarball => ({ file: `${name}.tgz`, name, version: "0.1.0", dependencies, ...more });

  it("sends each after what it depends on, peers included", () => {
    const order = publishOrder([pack("c", { b: "0.1.0" }), pack("b", { zod: "^4" }, { peerDependencies: { a: "^0.1.0" } }), pack("a")]);
    expect(order.map((one) => one.name)).toEqual(["a", "b", "c"]);
  });

  it("refuses a private package, an empty folder and a circle, before anything is sent", () => {
    expect(() => publishOrder([pack("a"), pack("b", {}, { private: true })])).toThrow("refusing to publish private packages: b");
    expect(() => publishOrder([])).toThrow("no tarball");
    expect(() => publishOrder([pack("a", { b: "1" }), pack("b", { a: "1" })])).toThrow("depend on each other: a → b → a");
  });

  it("sends a tarball with provenance, and needs an npm that can", () => {
    expect(publishCommand("x.tgz")).toEqual(["npm", "publish", "x.tgz", "--provenance", "--access", "public"]);
    expect(["11.5.1", "11.19.1", "12.0.0"].filter(npmIsTooOld)).toEqual([]);
    expect(["11.5.0", "11.4.9", "10.9.9", "nonsense"].filter(npmIsTooOld)).toHaveLength(4);
  });
});
