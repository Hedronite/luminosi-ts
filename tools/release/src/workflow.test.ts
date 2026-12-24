// The workflows, read as data: what could publish, when, and with what. And what a publish would do, without doing one.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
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
  uses: z.string().optional(),
  secrets: z.unknown().optional(),
  steps: z
    .array(
      z.looseObject({
        id: z.string().optional(),
        if: z.string().optional(),
        run: z.string().optional(),
        uses: z.string().optional(),
        env: z.record(z.string(), z.string()).optional(),
        with: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .optional(),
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
  say(
    Object.keys(parsed.on).join() === "workflow_dispatch",
    `release is triggered by ${Object.keys(parsed.on).join(", ")}, not by dispatch alone`,
  );
  say(
    JSON.stringify(parsed.permissions) === '{"contents":"read"}',
    "release does not default to read-only permissions",
  );
  const publish = parsed.jobs["publish"];
  say(
    publish?.if === "inputs.step == 'publish' && github.ref == 'refs/heads/main' && vars.LTS_PUBLISH_ENABLED == 'true'",
    `publish runs if: ${publish?.if ?? "always"}`,
  );
  say(publish?.environment === "npm", "publish is not in the npm environment");
  say(publish?.permissions?.["id-token"] === "write", "publish cannot make an identity token");
  for (const [name, one] of Object.entries(parsed.jobs)) {
    const runs = (one.steps ?? []).map((step) => step.run ?? "").join("\n");
    say(name === "publish" || one.permissions?.["id-token"] === undefined, `${name} may make an identity token`);
    say(name === "version" || name === "publish" || one.permissions === undefined, `${name} widens its permissions`);
    say(name === "publish" || !publishes.test(runs), `${name} publishes`);
    const pushes = runs.split("\n").filter((line) => /\bgit\s+push\b/.test(line));
    say(
      pushes.every((line) => name === "version" && line.trim() === "git push origin HEAD:refs/heads/release/next"),
      `${name} pushes: ${pushes.join("; ")}`,
    );
  }
  say(!/\bsecrets\b/.test(release.replace(/^\s*#.*$/gm, "")), "release names a secret");
  say(
    !/NODE_AUTH_TOKEN|NPM_TOKEN|_authToken|registry-url/.test(release),
    "release sets up a token or a registry login",
  );
  for (const [file, source] of Object.entries(others)) {
    const other = read(source);
    const runs = Object.values(other.jobs).flatMap((one) => (one.steps ?? []).map((step) => step.run ?? ""));
    say(!runs.some((run) => publishes.test(run)), `${file} publishes`);
    say(
      other.permissions?.["id-token"] === undefined &&
        Object.values(other.jobs).every((one) => one.permissions?.["id-token"] === undefined),
      `${file} may make an identity token`,
    );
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
    [
      "another job with a token",
      "      contents: write\n",
      "      contents: write\n      id-token: write\n",
      "version may make an identity token",
    ],
    [
      "a publish elsewhere in it",
      "      - run: bun run consumer\n",
      "      - run: bun run consumer\n      - run: npm publish x.tgz\n",
      "pack publishes",
    ],
    ["a push to main", "git push origin HEAD:refs/heads/release/next", "git push origin HEAD:main", "version pushes"],
    [
      "a forced push",
      "git push origin HEAD:refs/heads/release/next",
      "git push --force origin HEAD:refs/heads/release/next",
      "version pushes",
    ],
    [
      "a secret",
      "          LTS_PUBLISH_ENABLED: ${{ vars.LTS_PUBLISH_ENABLED }}",
      "          LTS_PUBLISH_ENABLED: ${{ vars.LTS_PUBLISH_ENABLED }}\n          T: ${{ secrets.T }}",
      "names a secret",
    ],
    [
      "a registry login",
      "          node-version: 24\n      - uses: oven-sh",
      "          node-version: 24\n          registry-url: https://registry.npmjs.org\n      - uses: oven-sh",
      "registry login",
    ],
  ])("would not be with %s", (_label, from, to, problem) => {
    expect(releaseProblems(edit(release, from, to), others).join("\n")).toContain(problem);
  });

  it("would not be if the CI workflow published, or made a token", () => {
    const ci = others["ci.yml"] ?? "";
    expect(
      releaseProblems(release, {
        "ci.yml": edit(
          ci,
          "      - run: bun run knip\n",
          "      - run: bun run knip\n      - run: npm publish --dry-run\n",
        ),
      }).join(),
    ).toContain("ci.yml publishes");
    expect(
      releaseProblems(release, {
        "ci.yml": edit(ci, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  id-token: write\n"),
      }).join(),
    ).toContain("ci.yml may make an identity token");
  });
});

describe("the pull request's pack job", () => {
  const ci = read(others["ci.yml"] ?? "");

  it("packs, lints and runs the consumer, and the required check waits for it", () => {
    const runs = (ci.jobs["pack"]?.steps ?? []).map((step) => step.run ?? "").filter((run) => run !== "");
    expect(runs).toEqual(
      expect.arrayContaining([
        "bun run build",
        "bunx turbo run test --filter=tool-release",
        "bun run consumer:prime",
        "bun run consumer",
      ]),
    );
    expect(ci.jobs["check"]?.needs).toContain("pack");
  });
});

describe("publishOrder", () => {
  const pack = (
    name: string,
    dependencies: Readonly<Record<string, string>> = {},
    more: Partial<Tarball> = {},
  ): Tarball => ({ file: `${name}.tgz`, name, version: "0.1.0", dependencies, ...more });

  it("sends each after what it depends on, peers included", () => {
    const order = publishOrder([
      pack("c", { b: "0.1.0" }),
      pack("b", { zod: "^4" }, { peerDependencies: { a: "^0.1.0" } }),
      pack("a"),
    ]);
    expect(order.map((one) => one.name)).toEqual(["a", "b", "c"]);
  });

  it("refuses a private package, an empty folder and a circle, before anything is sent", () => {
    expect(() => publishOrder([pack("a"), pack("b", {}, { private: true })])).toThrow(
      "refusing to publish private packages: b",
    );
    expect(() => publishOrder([])).toThrow("no tarball");
    expect(() => publishOrder([pack("a", { b: "1" }), pack("b", { a: "1" })])).toThrow(
      "depend on each other: a → b → a",
    );
  });

  it("sends a tarball with provenance, and needs an npm that can", () => {
    expect(publishCommand("x.tgz")).toEqual(["npm", "publish", "x.tgz", "--provenance", "--access", "public"]);
    expect(["11.5.1", "11.19.1", "12.0.0"].filter(npmIsTooOld)).toEqual([]);
    expect(["11.5.0", "11.4.9", "10.9.9", "nonsense"].filter(npmIsTooOld)).toHaveLength(4);
  });
});

/** The actions a workflow may use, each pinned to a commit. Anything else, a publishing action among them, is refused. */
const allowedActions: ReadonlySet<string> = new Set([
  "actions/cache",
  "actions/checkout",
  "actions/download-artifact",
  "actions/setup-node",
  "actions/upload-artifact",
  "oven-sh/setup-bun",
]);

/** The only secrets any workflow may name, and only the Pages workflow: its four inputs. */
const pagesInputs = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "CF_PAGES_PROJECT_CATALOG",
  "CF_PAGES_PROJECT_SITE",
];

/** Every workflow, held to the actions it may use and the secrets it may name. */
export function everyWorkflowProblems(all: Readonly<Record<string, string>>): readonly string[] {
  return Object.entries(all).flatMap(([file, source]) => {
    const parsed = read(source);
    const used = Object.values(parsed.jobs)
      .flatMap((one) => [one.uses, ...(one.steps ?? []).map((step) => step.uses)])
      .filter((uses) => uses !== undefined);
    const refused = used.filter((uses) => {
      const [action = "", ref = ""] = uses.split("@");
      return !allowedActions.has(action) || !/^[0-9a-f]{40}$/.test(ref);
    });
    // Every mention of the secrets context, however it is written, outside comments.
    const mentions = source.replace(/^\s*#.*$/gm, "").match(/\bsecrets\b(\.[A-Za-z_][A-Za-z0-9_]*)?/g) ?? [];
    const named = mentions.filter(
      (mention) => !(file === "pages.yml" && pagesInputs.some((name) => mention === `secrets.${name}`)),
    );
    // Only the Pages workflow deploys: no other may so much as run the tool, with or without a token.
    const deploys =
      file === "pages.yml" ? [] : (source.replace(/^\s*#.*$/gm, "").match(/\bwrangler\b|\bpages\s+deploy\b/gi) ?? []);
    // Nothing needs GITHUB_ENV, and a step that already holds a token can write it there for every later step with no
    // `secrets.` in sight. GITHUB_OUTPUT and GITHUB_PATH stay allowed: they carry no environment.
    const handedOn = source.replace(/^\s*#.*$/gm, "").match(/\bGITHUB_ENV\b/g) ?? [];
    return [
      ...refused.map((uses) => `${file} uses ${uses}, which is not an allowed action pinned to a commit`),
      ...named.map((mention) => `${file} names ${mention}`),
      ...deploys.map((mention) => `${file} deploys: ${mention}`),
      ...handedOn.map(() => `${file} writes GITHUB_ENV, which carries a value to every later step`),
    ];
  });
}

/** The four browser jobs take their system packages from the pinned list, never from Playwright's blanket apt run. */
export function browserDepsProblems(all: Readonly<Record<string, string>>): readonly string[] {
  const ci = read(all["ci.yml"] ?? "");
  return ["e2e", "golden", "container-e2e", "webtops-shard"].flatMap((name) => {
    const steps = ci.jobs[name]?.steps ?? [];
    const runs = steps.map((step) => step.run ?? "").join("\n");
    const cached = steps.some((step) => {
      const path = step.with?.["path"];
      return typeof path === "string" && path.includes("/var/cache/apt/archives");
    });
    return [
      ...(/install-deps|--with-deps/.test(runs) ? [`${name} runs playwright install-deps`] : []),
      ...(runs.includes("bash .github/playwright-deps.sh") ? [] : [`${name} does not run .github/playwright-deps.sh`]),
      ...(cached ? [] : [`${name} does not cache the apt archives`]),
    ];
  });
}

const upload = (app: string): string =>
  `bunx wrangler@4.171.0 pages deploy apps/${app}/dist --project-name="$CF_PAGES_PROJECT_${app.toUpperCase()}"`;
const ready = "steps.inputs.outputs.ready == 'true'";

/** What lets, or stops, a deploy. */
export function pagesProblems(source: string): readonly string[] {
  const parsed = read(source);
  const problems: string[] = [];
  const say = (ok: boolean, problem: string): void => {
    if (!ok) problems.push(problem);
  };
  say(
    Object.keys(parsed.on).join() === "workflow_dispatch",
    `pages is triggered by ${Object.keys(parsed.on).join(", ")}, not by dispatch alone`,
  );
  say(
    JSON.stringify(parsed.permissions) === '{"contents":"read"}' &&
      Object.values(parsed.jobs).every((one) => one.permissions === undefined),
    "pages has more than read access",
  );
  say(Object.keys(parsed.jobs).join() === "deploy", "pages has a job beside deploy");
  const deploy = parsed.jobs["deploy"];
  say(deploy?.if === "github.ref == 'refs/heads/main'", `pages deploys if: ${deploy?.if ?? "always"}`);
  say(deploy?.environment === "pages", "pages does not run in the pages environment");
  const steps = parsed.jobs["deploy"]?.steps ?? [];
  const [check, ...rest] = steps;
  say(
    check?.id === "inputs" && check.if === undefined && pagesInputs.every((name) => check.run?.includes(name) === true),
    "pages does not first check its four inputs",
  );
  say(
    rest.length > 0 && rest.every((step) => step.if === ready),
    "a step of pages runs without the check having passed",
  );
  const uploads = steps.map((step) => step.run ?? "").filter((run) => /wrangler/.test(run));
  say(
    JSON.stringify(uploads) === JSON.stringify([upload("catalog"), upload("site")]),
    `pages runs wrangler as: ${uploads.join("; ") || "never"}`,
  );
  // The API token: in the env of the check and of the two uploads, and nowhere else in the file.
  const tokens = (value: unknown): number =>
    JSON.stringify(value ?? null).match(/secrets\.CLOUDFLARE_API_TOKEN/g)?.length ?? 0;
  const using = steps.filter((step) => step.id === "inputs" || /wrangler/.test(step.run ?? ""));
  say(
    tokens(parsed) === using.reduce((sum, step) => sum + tokens(step.env), 0),
    "pages gives the API token to more than the check and the uploads",
  );
  return problems;
}

const pages = text("pages.yml");
const all = Object.fromEntries(files.map((file) => [file, text(file)]));

/** Every manifest the workspace has: the root's and one per folder. */
const manifests = [
  "package.json",
  ...["apps", "packages", "tools"].flatMap((folder) =>
    readdirSync(join(root, folder)).map((name) => `${folder}/${name}/package.json`),
  ),
];

/** A deploy hidden in a package script: the workflow text scan cannot see it, and `bun run deploy` would run it. */
export function scriptProblems(paths: readonly string[]): readonly string[] {
  const manifest = z.looseObject({ scripts: z.record(z.string(), z.string()).optional() });
  return paths.flatMap((path) => {
    const file = isAbsolute(path) ? path : join(root, path);
    if (!existsSync(file)) return [];
    const parsed = manifest.parse(JSON.parse(readFileSync(file, "utf8")));
    return Object.entries(parsed.scripts ?? {}).flatMap(([name, run]) =>
      (run.match(/\bwrangler\b|\bpages\s+deploy\b/gi) ?? []).map((mention) => `${path} ${name} deploys: ${mention}`),
    );
  });
}

describe("every workflow", () => {
  it("uses only the allowed actions, pinned, and names no secret but the four Pages inputs in pages.yml", () => {
    expect(Object.keys(all).sort()).toEqual(["ci.yml", "pages.yml", "release.yml"]);
    expect(everyWorkflowProblems(all)).toEqual([]);
  });

  const withStep = (file: string, step: string): Readonly<Record<string, string>> => ({
    ...all,
    [file]: edit(all[file] ?? "", "      - run: bun run consumer\n", `      - run: bun run consumer\n${step}`),
  });

  it("would not pass a publishing action with a token in the pull request's pack job", () => {
    const found = everyWorkflowProblems(
      withStep(
        "ci.yml",
        "      - uses: JS-DevTools/npm-publish@v3\n        with:\n          token: ${{ secrets.NPM_TOKEN }}\n",
      ),
    ).join("\n");
    expect(found).toContain("ci.yml uses JS-DevTools/npm-publish@v3, which is not an allowed action");
    expect(found).toContain("ci.yml names secrets.NPM_TOKEN");
  });

  it.each([
    [
      "a changesets publish action, pinned",
      "      - uses: changesets/action@0123456789012345678901234567890123456789\n",
      "changesets/action",
    ],
    ["an allowed action by tag", "      - uses: actions/checkout@v7\n", "actions/checkout@v7"],
    [
      "a Pages input outside pages.yml",
      "      - run: echo ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
      "ci.yml names secrets.CLOUDFLARE_API_TOKEN",
    ],
    ["the whole secrets context", "      - run: echo '${{ toJSON(secrets) }}'\n", "ci.yml names secrets"],
    ["a secret by index", "      - run: echo ${{ secrets['NPM_TOKEN'] }}\n", "ci.yml names secrets"],
    [
      "a token handed to every later step through GITHUB_ENV",
      '      - run: echo "CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN" >> "$GITHUB_ENV"\n',
      "ci.yml writes GITHUB_ENV",
    ],
  ])("would not pass %s", (_label, step, problem) => {
    expect(everyWorkflowProblems(withStep("ci.yml", step)).join("\n")).toContain(problem);
  });

  it.each([
    [
      "wrangler uploading from the pull request's pack job, with no secret",
      "ci.yml",
      "      - run: bunx wrangler@4.171.0 pages deploy apps/site/dist\n",
      "ci.yml deploys: wrangler",
    ],
    [
      "another way to say the same",
      "ci.yml",
      "      - run: npx cf pages  deploy apps/site/dist\n",
      "ci.yml deploys: pages  deploy",
    ],
    [
      "wrangler in the release workflow",
      "release.yml",
      "      - run: npx Wrangler deploy\n",
      "release.yml deploys: Wrangler",
    ],
  ])("would not pass %s", (_label, file, step, problem) => {
    expect(everyWorkflowProblems(withStep(file, step)).join("\n")).toContain(problem);
  });

  it("would not pass a third secret in pages.yml, or inherited secrets", () => {
    expect(
      everyWorkflowProblems({
        ...all,
        "pages.yml": edit(pages, "secrets.CLOUDFLARE_ACCOUNT_ID }}\n        run:", "secrets.OTHER }}\n        run:"),
      }).join(),
    ).toContain("pages.yml names secrets.OTHER");
    expect(
      everyWorkflowProblems({
        ...all,
        "x.yml": "on:\n  push:\njobs:\n  a:\n    uses: o/r/.github/workflows/w.yml@main\n    secrets: inherit\n",
      }).join(),
    ).toContain("x.yml names secrets");
  });
});

describe("the browser jobs' system packages", () => {
  const ci = others["ci.yml"] ?? "";
  const install = "run: bash .github/playwright-deps.sh";

  it("are installed from the pinned list, cached by Ubuntu release, in the four jobs that open a browser", () => {
    expect(browserDepsProblems(others)).toEqual([]);
  });

  it("would not be, if a job went back to Playwright's own blanket apt run", () => {
    const found = browserDepsProblems({
      ...others,
      "ci.yml": edit(ci, install, "run: bunx playwright install-deps chromium"),
    });
    expect(found).toEqual(["e2e runs playwright install-deps", "e2e does not run .github/playwright-deps.sh"]);
  });

  it("would not be, if a job stopped caching the .debs the install runs from", () => {
    expect(browserDepsProblems({ ...others, "ci.yml": edit(ci, "            /var/cache/apt/archives\n", "") })).toEqual(
      ["e2e does not cache the apt archives"],
    );
  });

  it("lists at least 20 packages, each a bare apt name", () => {
    const names = readFileSync(join(root, ".github/playwright-deps.txt"), "utf8")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#") && line.trim() !== "");
    expect(names.length).toBeGreaterThanOrEqual(20);
    expect(names.filter((name) => !/^[a-z0-9][a-z0-9.+-]*$/.test(name))).toEqual([]);
  });
});

describe("the workspace gate jobs", () => {
  const workspaceJob = z.looseObject({
    needs: z.union([z.string(), z.array(z.string())]).optional(),
    strategy: z.looseObject({ matrix: z.looseObject({ shard: z.array(z.number()) }) }).optional(),
    steps: z
      .array(
        z.looseObject({
          uses: z.string().optional(),
          run: z.string().optional(),
          env: z.record(z.string(), z.string()).optional(),
          with: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .optional(),
  });
  const workspaceWorkflow = z.looseObject({
    jobs: z.looseObject({
      "webtops-shard": workspaceJob,
      webtops: workspaceJob,
      check: workspaceJob,
    }),
  });
  const raw = workspaceWorkflow.parse(parse(others["ci.yml"] ?? ""));
  const stepsOf = (job: z.infer<typeof workspaceJob>) => job.steps ?? [];

  it("runs four pinned workspace shards with browser, vendor and Nu setup and uploads each hidden partial", () => {
    const shard = raw.jobs["webtops-shard"];
    expect(shard.strategy?.matrix.shard).toEqual([1, 2, 3, 4]);
    const steps = stepsOf(shard);
    const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    const gate = steps.find((step) => (step.run ?? "").includes("webtops gate --shard"));
    expect(gate?.run).toBe('bunx webtops gate --shard "${{ matrix.shard }}/4" --changed --base origin/main');
    expect(gate?.env).toEqual({ LUMIN_REQUIRE_NU: "1" });
    const upload = steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(upload?.with).toMatchObject({
      name: "webtops-shard-${{ matrix.shard }}",
      path: ".web-tops/out/workspace/shard-${{ matrix.shard }}.json",
      "include-hidden-files": true,
      "if-no-files-found": "error",
    });
    const runs = steps.map((step) => step.run ?? "").join("\n");
    expect(runs).toContain("bash .github/playwright-deps.sh");
    expect(runs).toContain("bunx playwright install chromium");
    expect(runs).toContain("nu-0.108.0-x86_64-unknown-linux-gnu.tar.gz");
    expect(runs).toContain("bun run vendor:fetch");
    expect(runs).toContain("bun run build");
    expect(runs).toContain("bun run validate");
    expect(runs.indexOf("bun run build")).toBeLessThan(runs.indexOf("bun run validate"));
    expect(runs.indexOf("bun run validate")).toBeLessThan(runs.indexOf("webtops gate --shard"));
  });

  it("joins the shard partials and feeds check.needs while keeping every existing job", () => {
    const join = raw.jobs["webtops"];
    expect(join.needs).toBe("webtops-shard");
    const steps = stepsOf(join);
    const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    const download = steps.find((step) => step.uses?.startsWith("actions/download-artifact@"));
    expect(download?.with).toMatchObject({
      pattern: "webtops-shard-*",
      path: ".web-tops/out/workspace",
      "merge-multiple": true,
    });
    const gate = steps.find((step) => (step.run ?? "").includes("webtops gate --join"));
    expect(gate?.run).toBe("bunx webtops gate --join .web-tops/out/workspace --changed --base origin/main");
    expect(raw.jobs["check"].needs).toEqual(["static", "unit", "forge", "e2e", "golden", "pack", "webtops"]);
    expect(Object.keys(raw.jobs)).toEqual(
      expect.arrayContaining([
        "static",
        "unit",
        "forge",
        "e2e",
        "golden",
        "container-e2e",
        "pack",
        "webtops-shard",
        "webtops",
        "check",
        "container",
      ]),
    );
  });
});

describe("the Pages workflow", () => {
  it("is run by hand, checks its inputs first, and uploads the two built apps", () => {
    expect(pagesProblems(pages)).toEqual([]);
  });

  it.each([
    ["a push trigger", "on:\n  workflow_dispatch:", "on:\n  push:\n  workflow_dispatch:", "triggered by push"],
    [
      "an upload that skips the check",
      `--project-name="$CF_PAGES_PROJECT_SITE"\n        if: ${ready}\n`,
      '--project-name="$CF_PAGES_PROJECT_SITE"\n',
      "without the check",
    ],
    [
      "an unpinned wrangler",
      "bunx wrangler@4.171.0 pages deploy apps/site",
      "bunx wrangler pages deploy apps/site",
      "pages runs wrangler as",
    ],
    ["another folder uploaded", "pages deploy apps/site/dist", "pages deploy apps/site", "pages runs wrangler as"],
    ["write access", "permissions:\n  contents: read\n", "permissions:\n  contents: write\n", "more than read access"],
    [
      "an input left out of the check",
      "CF_PAGES_PROJECT_CATALOG CF_PAGES_PROJECT_SITE; do",
      "CF_PAGES_PROJECT_CATALOG; do",
      "does not first check",
    ],
    ["the main guard gone", "    if: github.ref == 'refs/heads/main'\n", "", "pages deploys if: always"],
    [
      "a guard for another branch",
      "github.ref == 'refs/heads/main'",
      "github.ref != 'refs/heads/main'",
      "pages deploys if:",
    ],
    ["no environment", "    environment: pages\n", "", "not run in the pages environment"],
    [
      "the token given to the whole job",
      "    env:\n      CF_PAGES_PROJECT_CATALOG:",
      "    env:\n      CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n      CF_PAGES_PROJECT_CATALOG:",
      "more than the check and the uploads",
    ],
    [
      "the token given to every job",
      "permissions:\n  contents: read\n",
      "permissions:\n  contents: read\nenv:\n  T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
      "more than the check and the uploads",
    ],
    [
      "the token given to the build",
      "      - run: bun run build\n",
      "      - run: bun run build\n        env:\n          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
      "more than the check and the uploads",
    ],
  ])("would not be with %s", (_label, from, to, problem) => {
    expect(pagesProblems(edit(pages, from, to)).join("\n")).toContain(problem);
  });

  it("never has wrangler as a dependency of the repository", () => {
    expect(manifests.filter((path) => /"wrangler"\s*:/.test(readFileSync(join(root, path), "utf8")))).toEqual([]);
  });

  it("keeps wrangler and pages deploy out of every package script, including one script calling another", () => {
    expect(scriptProblems(manifests)).toEqual([]);
    // A manifest that is not there is not a deploy.
    expect(scriptProblems(["x/package.json"])).toEqual([]);
    const direct = mkdtempSync(join(tmpdir(), "lts-scripts-"));
    const indirect = mkdtempSync(join(tmpdir(), "lts-indirect-"));
    try {
      const one = join(direct, "package.json");
      writeFileSync(
        one,
        JSON.stringify({ scripts: { deploy: "bunx wrangler@4.171.0 pages deploy apps/catalog/dist" } }),
      );
      expect(scriptProblems([one]).join("\n")).toContain("deploy deploys: wrangler");
      const other = join(indirect, "package.json");
      writeFileSync(
        other,
        JSON.stringify({
          scripts: {
            deploy: "bun run deploy:pages",
            "deploy:pages": "bunx wrangler@4.171.0 pages deploy apps/site/dist",
          },
        }),
      );
      // The caller is clean; the target it runs is what closes the `bun run deploy` hole.
      expect(scriptProblems([other]).join("\n")).toContain("deploy:pages deploys");
    } finally {
      rmSync(direct, { recursive: true, force: true });
      rmSync(indirect, { recursive: true, force: true });
    }
  });

  /** Runs the check step's own script, as the runner's shell would, with the given inputs set. */
  const checkStep = (
    set: readonly string[],
  ): { readonly out: string; readonly output: string; readonly status: number | null } => {
    const dir = mkdtempSync(join(tmpdir(), "lts-pages-"));
    try {
      const output = join(dir, "output");
      writeFileSync(output, "");
      const script = read(pages).jobs["deploy"]?.steps?.[0]?.run ?? "exit 9";
      const result = spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        env: {
          PATH: process.env["PATH"] ?? "",
          GITHUB_OUTPUT: output,
          ...Object.fromEntries(set.map((name) => [name, "x"])),
        },
      });
      return { out: result.stdout, output: readFileSync(output, "utf8"), status: result.status };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("passes, deploys nothing and says what is missing when the repository holds none of the inputs", () => {
    expect(checkStep([])).toEqual({
      status: 0,
      output: "ready=false\n",
      out: `::notice::No deploy: this repository does not hold ${pagesInputs.join(" ")}\n`,
    });
  });

  it.each(pagesInputs)("deploys nothing and names %s when it alone is missing", (missing) => {
    expect(checkStep(pagesInputs.filter((name) => name !== missing))).toEqual({
      status: 0,
      output: "ready=false\n",
      out: `::notice::No deploy: this repository does not hold ${missing}\n`,
    });
  });

  it("goes on when it holds all four", () => {
    expect(checkStep(pagesInputs)).toEqual({ status: 0, output: "ready=true\n", out: "" });
  });
});
