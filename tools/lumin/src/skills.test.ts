import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseScene } from "@hedronite/lts-scene";
import { neutral } from "@hedronite/lts-tokens";
import { canonicalJson, toDtcg } from "@hedronite/lts-tokens/interchange";
import { root } from "./commands.js";

const canon = join(root, ".agents/skills");
const harnesses = [".claude/skills", ".cursor/skills", ".grok/skills"];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

describe("skill copies", () => {
  it.each(harnesses)("%s matches .agents/skills byte for byte (run scripts/sync-skills)", (harness) => {
    const expected = files(canon)
      .map((f) => relative(canon, f))
      .sort();
    const actual = files(join(root, harness))
      .map((f) => relative(join(root, harness), f))
      .sort();
    expect(actual).toEqual(expected);
    for (const file of expected)
      expect(readFileSync(join(root, harness, file), "utf8")).toBe(readFileSync(join(canon, file), "utf8"));
  });
});

/** A rule row's id, as `rules` lists it. */
const ruleIds = (data: unknown): readonly string[] =>
  Array.isArray(data)
    ? data
        .map((row: unknown) =>
          typeof row === "object" && row !== null && "id" in row && typeof row.id === "string" ? row.id : "",
        )
        .filter((id) => id !== "")
    : [];

interface Eval {
  readonly id: string;
  readonly prompt: string;
  readonly answer: string;
  readonly must: readonly string[];
}

const isEval = (value: unknown): value is Eval =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof value.id === "string" &&
  "prompt" in value &&
  typeof value.prompt === "string" &&
  "answer" in value &&
  typeof value.answer === "string" &&
  "must" in value &&
  Array.isArray(value.must) &&
  value.must.every((fact: unknown) => typeof fact === "string");

describe("lumin-motion", () => {
  const dir = join(canon, "lumin-motion");
  const read = (name: string): string => readFileSync(join(dir, name), "utf8");
  // What the skill says, without its credit: the answers must stand on the skill's own terms, and the credit is the one place a source may be named.
  const body = files(dir)
    .filter((file) => file.endsWith(".md") && !file.endsWith("CREDIT.md"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")
    .toLowerCase();
  const parsed: unknown = JSON.parse(read("evals.json"));
  const cases: readonly Eval[] =
    typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases)
      ? parsed.cases.filter(isEval)
      : [];
  // The negative half of the eval set: names that must not appear, kept in the data beside the facts that must.
  const never: readonly string[] =
    typeof parsed === "object" && parsed !== null && "never" in parsed && Array.isArray(parsed.never)
      ? parsed.never.filter((word: unknown): word is string => typeof word === "string")
      : [];

  it("carries ten fixed prompts, each with an answer and the facts it needs", () => {
    expect(cases).toHaveLength(10);
    for (const one of cases) {
      expect(one.prompt.length).toBeGreaterThan(20);
      expect(one.answer.length).toBeGreaterThan(40);
      expect(one.must.length).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(cases.map((one) => [one.id, one] as const))("%s: the skill holds every fact its answer needs", (_id, one) => {
    expect(one.must.filter((fact) => !body.includes(fact.toLowerCase()))).toEqual([]);
  });

  it("names nothing on the eval set's never list in its own text", () => {
    // The document is the source of truth: a skill that sent an agent to a library would contradict it, and a brand would be someone else's.
    expect(never.length).toBeGreaterThanOrEqual(4);
    expect(never.filter((word) => body.includes(word.toLowerCase()))).toEqual([]);
  });

  it("credits the work it is inspired by, with the pin and its license", () => {
    const credit = read("CREDIT.md");
    expect(credit).toContain("inspired by");
    expect(credit).toContain("https://github.com/MengTo/Skills");
    expect(credit).toContain("a7f25b25e9e15e1944f9fe6d69d943f77a155ef7");
    expect(credit).toContain("assets/vendor/mengto-skills");
    expect(credit).toContain("MIT");
  });

  it("parses every JSON example in the skill and its references with the v2 parser", () => {
    // R4: the skill shows documents, and a document it shows is one the package reads. Every fenced JSON block in SKILL.md and in the
    // references is handed to `parseScene` exactly as written.
    const references = join(dir, "references");
    const blocks = [
      read("SKILL.md"),
      ...files(references)
        .filter((file) => file.endsWith(".md"))
        .map((file) => readFileSync(file, "utf8")),
    ].flatMap((text) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => match[1] ?? ""));
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const parsed = parseScene(block);
      expect(parsed.ok ? [] : parsed.issues).toEqual([]);
      expect(parsed.ok ? parsed.scene.version : 0).toBe(2);
    }
  });

  it("says which pieces have landed and which have not", () => {
    // The document is shipped; the runtime, the triggers and the emission are not, and an answer must not read as if they were.
    expect(body).toContain("shipped");
    expect(body).toContain("g5");
    expect(body).toContain("g6");
  });
});

const nu = spawnSync("nu", ["--version"], { encoding: "utf8" });
const hasNu = nu.status === 0;
if (!hasNu && process.env["LUMIN_REQUIRE_NU"] === "1") throw new Error("LUMIN_REQUIRE_NU=1 but `nu` is not on PATH");

interface Run {
  readonly code: number | null;
  readonly envelope: {
    ok: boolean;
    command: string;
    kind?: string;
    exit?: number;
    matches?: string[];
    data?: unknown;
    /** What a run measured, when it can prove it: the contrast verb lists one entry per look and scheme (R38). */
    measured?: readonly { readonly look: string; readonly scheme: string }[];
  };
}

const isEnvelope = (value: unknown): value is Run["envelope"] =>
  typeof value === "object" && value !== null && "ok" in value && "command" in value;

const runSkill = (skill: string, args: readonly string[]): Run => {
  const result = spawnSync("nu", [join(canon, skill, `${skill}.nu`), ...args], { cwd: root, encoding: "utf8" });
  const line =
    result.stdout
      .trim()
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .at(-1) ?? "{}";
  const parsed: unknown = JSON.parse(line);
  const envelope = isEnvelope(parsed) ? parsed : { ok: false, command: "" };
  return { code: result.status, envelope };
};

const runNuFile = (nuPath: string, args: readonly string[]): Run => {
  const result = spawnSync("nu", [nuPath, ...args], { cwd: root, encoding: "utf8" });
  const line =
    result.stdout
      .trim()
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .at(-1) ?? "{}";
  const parsed: unknown = JSON.parse(line);
  const envelope = isEnvelope(parsed) ? parsed : { ok: false, command: "" };
  return { code: result.status, envelope };
};

describe.runIf(hasNu)("skills through Nushell", () => {
  it("lumin search returns ranked rows and exits 0", () => {
    const { code, envelope } = runSkill("lumin", ["search", "cube", "--limit", "3"]);
    expect(code).toBe(0);
    expect(envelope.ok).toBe(true);
    expect(JSON.stringify(envelope.data)).toContain('"score"');
  });

  it("lumin show of an unknown id exits 1 with matches", () => {
    const { code, envelope } = runSkill("lumin", ["show", "platonic-cub"]);
    expect(code).toBe(1);
    expect(envelope.kind).toBe("unknown_asset");
    expect(envelope.matches).toContain("platonic-cube");
  });

  it("lumin list with an unknown kind exits 2", () => {
    const { code, envelope } = runSkill("lumin", ["list", "--kind", "sound"]);
    expect(code).toBe(2);
    expect(envelope.kind).toBe("usage");
  });

  it("lumin-new icon --dry-run returns the plan", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-"));
    const svg = join(dir, "dash.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 12h14"/></svg>');
    const { code, envelope } = runSkill("lumin-new", [
      "icon",
      "lumin-test-dash",
      "--name",
      "Dash",
      "--tags",
      "action",
      "--svg",
      svg,
      "--dry-run",
    ]);
    expect(code).toBe(0);
    expect(JSON.stringify(envelope.data)).toContain('"dryRun":true');
  });

  // One process each: a test that starts two Nushell processes takes twice as long as one that starts one, and these are two separate facts.
  it("lumin-new object plans a forge workspace on a dry run", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-"));
    const image = join(dir, "lamp.png");
    writeFileSync(image, "not really a png");
    const planned = runSkill("lumin-new", ["object", "lumin-test-lamp", "--from-image", image, "--dry-run"]);
    expect(planned.code).toBe(0);
    expect(JSON.stringify(planned.envelope.data)).toContain('"dryRun":true');
  });

  it("lumin-new object refuses a missing source", () => {
    const refused = runSkill("lumin-new", ["object", "lumin-test-lamp"]);
    expect(refused.code).toBe(2);
    expect(refused.envelope.kind).toBe("usage");
  });

  it("lumin tokens export matches the CLI", () => {
    const argv = ["tokens", "export", "--look=neutral", "--format=dtcg", "--no-include-scales"];
    const direct = spawnSync("bun", [join(root, "tools/lumin/src/cli.ts"), ...argv], { cwd: root, encoding: "utf8" });
    const wrapped = runSkill("lumin", [
      "tokens-export",
      "--look",
      "neutral",
      "--format",
      "dtcg",
      "--no-include-scales",
    ]);
    expect(wrapped.code).toBe(direct.status);
    const cliLine = direct.stdout.trim();
    const cliParsed: unknown = JSON.parse(cliLine);
    const cliEnvelope = isEnvelope(cliParsed) ? cliParsed : { ok: false, command: "" };
    expect(JSON.stringify(wrapped.envelope.data)).toBe(JSON.stringify(cliEnvelope.ok ? cliEnvelope.data : undefined));
    expect(wrapped.envelope.command).toBe("tokens export");
    expect(wrapped.envelope.exit).toBe(0);
  }, 20_000);

  it("lumin tokens import dry-run matches the CLI", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-tokens-skill-"));
    const file = join(dir, "neutral.dtcg.json");
    writeFileSync(
      file,
      `${canonicalJson(toDtcg(neutral))}
`,
      "utf8",
    );
    const argv = ["tokens", "import", file, "--format=dtcg", "--id=skill-neutral", "--name=Skill Neutral", "--dry-run"];
    const direct = spawnSync("bun", [join(root, "tools/lumin/src/cli.ts"), ...argv], { cwd: root, encoding: "utf8" });
    const wrapped = runSkill("lumin", [
      "tokens-import",
      file,
      "--format",
      "dtcg",
      "--id",
      "skill-neutral",
      "--name",
      "Skill Neutral",
      "--dry-run",
    ]);
    expect(wrapped.code).toBe(direct.status);
    const cliLine = direct.stdout.trim();
    const cliParsed: unknown = JSON.parse(cliLine);
    const cliEnvelope = isEnvelope(cliParsed) ? cliParsed : { ok: false, command: "" };
    expect(JSON.stringify(wrapped.envelope.data)).toBe(JSON.stringify(cliEnvelope.ok ? cliEnvelope.data : undefined));
    expect(wrapped.envelope.command).toBe("tokens import");
    rmSync(dir, { recursive: true, force: true });
  }, 30_000);

  it("lumin add dry-run matches the CLI", () => {
    const dir = join(tmpdir(), `lumin-add-skill-${String(Date.now())}`);
    const argv = ["add", "alert", `--dir=${dir}`, "--dry-run"];
    const direct = spawnSync("bun", [join(root, "tools/lumin/src/cli.ts"), ...argv], { cwd: root, encoding: "utf8" });
    const wrapped = runSkill("lumin", ["add", "alert", "--dir", dir, "--dry-run"]);
    expect(wrapped.code).toBe(direct.status);
    const cliLine =
      direct.stdout
        .trim()
        .split("\n")
        .filter((l) => l.startsWith("{"))
        .at(-1) ?? "";
    const cliParsed: unknown = JSON.parse(cliLine);
    const cliEnvelope = isEnvelope(cliParsed) ? cliParsed : { ok: false, command: "" };
    expect(JSON.stringify(wrapped.envelope.data)).toBe(JSON.stringify(cliEnvelope.ok ? cliEnvelope.data : undefined));
    expect(wrapped.envelope.command).toBe("lumin add");
  }, 30_000);

  describe("lumin-ui", () => {
    const fixture = (name: string, body: string): string => {
      const dir = mkdtempSync(join(tmpdir(), "lumin-ui-"));
      const file = join(dir, name);
      writeFileSync(file, body);
      return file;
    };
    const rulesOf = (data: unknown): string[] => {
      const findings: unknown = typeof data === "object" && data !== null && "findings" in data ? data.findings : [];
      return Array.isArray(findings)
        ? findings.map((f: unknown) => (typeof f === "object" && f !== null && "rule" in f ? String(f.rule) : ""))
        : [];
    };

    it("rules lists the rule table", () => {
      const { code, envelope } = runSkill("lumin-ui", ["rules", "--area", "a11y"]);
      expect(code).toBe(0);
      expect(JSON.stringify(envelope.data)).toContain('"id":"a11y.pointer-only"');
      expect(JSON.stringify(envelope.data)).not.toContain('"area":"copy"');
    });

    describe("slop", () => {
      const SLOP = [
        "slop.decorative-chip",
        "slop.fake-cue",
        "slop.decorative-numbering",
        "slop.shouted-heading",
        "slop.gradient-text",
        "slop.glow-shadow",
      ];
      // One fixture per direction: the pattern, and the same content said without it.
      const fired = fixture(
        "SlopFires.tsx",
        `export const Slop = () => (
  <section>
    <h2 className="uppercase">What we do</h2>
    <h3>01 — Approach</h3>
    <span className="rounded-full border px-2 py-0.5 text-xs">New in beta</span>
    <span>LIVE</span>
  </section>
);`,
      );
      const firedCss = fixture(
        "slop-fires.css",
        `.headline { background-clip: text; }\n.card { box-shadow: 0 0 24px rgb(0 0 0 / 0.4); }\n`,
      );
      const clean = fixture(
        "SlopClean.tsx",
        `export const Clean = ({ label }: { label: string }) => (
  <section>
    <h2>What we do</h2>
    <p>We build tools that stay out of the way.</p>
    <button type="button" className="rounded-full bg-accent px-3 py-1.5 text-on-accent">{label}</button>
    <span role="status" className="rounded-full bg-surface-raised px-2">3 new</span>
    <a href="/live">Watch the stream</a>
  </section>
);`,
      );
      const cleanCss = fixture(
        "slop-clean.css",
        `.line { color: var(--lts-fg); }\n.card { box-shadow: var(--lts-shadow); }\n`,
      );
      const scans = (paths: readonly string[]): readonly string[] =>
        rulesOf(runSkill("lumin-ui", ["scan", ...paths]).envelope.data);
      const firedIds = scans([fired, firedCss]);
      const cleanIds = scans([clean, cleanCss]);
      it.each(SLOP)("%s fires on the pattern it names", (id) => {
        expect(firedIds).toContain(id);
      });
      it.each(SLOP)("%s stays quiet on the same content without the pattern", (id) => {
        expect(cleanIds).not.toContain(id);
      });
      // A glow is a shadow with no offset and a blur worth the name: a focus ring, an inset border (leading or trailing) and a hairline are none of those.
      const glowFires = fixture(
        "slop-glow-fires.css",
        [
          `.glow { box-shadow: 0 0 24px var(--lts-shadow); }`,
          `.glow-soft { box-shadow: 0 0 8px rgb(0 0 0 / 0.4); }`,
          `.glow-layered { box-shadow: 0 2px 4px var(--lts-shadow), 0 0 24px var(--lts-accent); }`,
          `.glow-upper-all { box-shadow: 0PX 0PX 12PX var(--lts-accent); }`,
          `.glow-upper-blur { box-shadow: 0 0 8PX rgb(0 0 0 / 0.4); }`,
          `.glow-tabs { box-shadow:\t0\t0\t12px\tvar(--lts-shadow); }`,
          `.glow-multiline {\n  box-shadow:\n    0 4px 12px var(--lts-shadow),\n    0 0 16px var(--lts-accent);\n}`,
          `.glow-inset-then-glow { box-shadow: 0 0 12px rgba(0, 0, 0, 0.2) inset, 0 0 18px var(--lts-accent); }`,
          `.glow-var-name { box-shadow: 0 0 12px var(--lts-inset); }`,
          `.glow-webkit { -webkit-box-shadow: 0 0 12px var(--lts-shadow); }`,
          `<div style="box-shadow: 0 0 12px var(--lts-shadow)"></div>`,
          `<div style='box-shadow:0 0 12px var(--lts-shadow)'></div>`,
        ].join("\n"),
      );
      const glowQuiet = fixture(
        "slop-glow-quiet.css",
        [
          `.ring { box-shadow: 0 0 0 2px var(--lts-accent); }`,
          `.inset-line { box-shadow: inset 0 0 1px var(--lts-line); }`,
          `.inset-soft { box-shadow: inset 0 0 12px var(--lts-shadow); }`,
          `.inset-trailing { box-shadow: 0 0 12px rgba(0, 0, 0, 0.2) inset; }`,
          `.inset-trailing-upper { box-shadow: 0PX 0PX 12PX rgba(0, 0, 0, 0.2) INSET; }`,
          `.inset-trailing-layered {\n  box-shadow:\n    0 4px 12px rgba(0, 0, 0, 0.1),\n    0 0 12px rgba(0, 0, 0, 0.2) inset;\n}`,
          `.elevation { box-shadow: 0 4px 12px var(--lts-shadow); }`,
          `.hairline { box-shadow: 0 4px 12px var(--lts-shadow), 0 0 1px var(--lts-line); }`,
          `.measured { box-shadow: 0 0 calc(24px) var(--lts-shadow); }`,
          `.token { box-shadow: 0 0 var(--glow); }`,
        ].join("\n"),
      );
      it("slop.glow-shadow fires on a real glow in any layer, case, or layout, and stays quiet on inset, focus rings, and hairlines", () => {
        const fired = rulesOf(runSkill("lumin-ui", ["scan", glowFires]).envelope.data).filter(
          (rule) => rule === "slop.glow-shadow",
        );
        expect(fired).toHaveLength(12);
        const quiet = rulesOf(runSkill("lumin-ui", ["scan", glowQuiet]).envelope.data);
        expect(quiet).not.toContain("slop.glow-shadow");
      });

      it("lists the whole area in the rule table, and only the area", () => {
        const listed = ruleIds(runSkill("lumin-ui", ["rules", "--area", "slop"]).envelope.data);
        expect([...listed].sort()).toEqual([...SLOP].sort());
      });
    });

    describe("astro templates", () => {
      // An .astro template's markup is read into the same table the rules read (R25(1), R31 D1): attributes, text and
      // ancestry come from the template, so a rule judges the element rather than an empty row.
      const fired = fixture(
        "PageFired.astro",
        `---
const title = "Docs";
---
<main class="mx-auto px-4 py-16 sm:px-8">
  <h1 class="text-4xl font-semibold">{title}</h1>
  <section class="mt-14">one</section>
  <section class="mt-14">two</section>
  <section class="mt-14">three</section>
</main>
`,
      );
      const quiet = fixture(
        "PageQuiet.astro",
        `---
const title = "Docs";
---
<main class="mx-auto px-4 py-12 sm:px-8">
  <h1 class="text-4xl font-semibold">{title}</h1>
  <section class="mt-12">one</section>
  <section class="mt-12">two</section>
  <section class="mt-12">three</section>
</main>
`,
      );
      it("fires on the off-scale steps in a template", () => {
        const ids = rulesOf(runSkill("lumin-ui", ["scan", fired]).envelope.data);
        expect(ids.filter((id) => id === "space.off-scale")).toHaveLength(4);
      });
      it("stays quiet on the same template on the grid", () => {
        expect(rulesOf(runSkill("lumin-ui", ["scan", quiet]).envelope.data)).toEqual([]);
      });

      // R31 D1: the a11y element rules read attributes and text, so a correct element must stay quiet and the same
      // element broken must fire.
      const good = fixture(
        "A11yGood.astro",
        `---
---
<main class="mx-auto px-4 py-12">
  <button type="button" class="px-3 py-2">Copy snippet</button>
  <a href="/x" class="underline">Read the docs</a>
  <img src="/a.png" alt="An octahedron" class="h-12 w-12" />
  <label>Name <input type="text" class="px-3 py-2" /></label>
</main>
`,
      );
      const broken = fixture(
        "A11yBroken.astro",
        `---
---
<main class="mx-auto px-4 py-12">
  <button type="button" class="px-3 py-2"><svg viewBox="0 0 10 10"></svg></button>
  <a href="/x" class="underline"><Icon name="arrow" /></a>
  <img src="/b.png" class="h-12 w-12" />
  <input type="text" class="px-3 py-2" />
</main>
`,
      );
      it("stays quiet on correct markup, with its attributes, text and label", () => {
        expect(rulesOf(runSkill("lumin-ui", ["scan", good]).envelope.data)).toEqual([]);
      });
      it("fires on the four broken shapes the same rules catch in TSX", () => {
        const ids = rulesOf(runSkill("lumin-ui", ["scan", broken]).envelope.data);
        expect(ids.filter((id) => id === "a11y.unnamed-control")).toHaveLength(2);
        expect(ids).toContain("a11y.img-alt");
        expect(ids).toContain("a11y.unlabelled-field");
      });

      // R31 D2: every class shape the template can write, and the two that are not markup at all.
      const shapes = fixture(
        "Shapes.astro",
        `---
const cls = "p-7";
const on = true;
---
<main class="px-4 py-12">
  <div class={"p-7"}></div>
  <div class={on ? "p-7" : "p-4"}></div>
  <div class={\`mt-14 \${on ? "p-7" : ""}\`}></div>
  <div class={cls}></div>
  <button type="button" onclick={() => on} class="p-7">Copy snippet</button>
  <div class="p-4" class:list={["gap-16"]}></div>
  <div class:list={[{ "p-7": on }]}></div>
  <div
    class="p-7"
    id="multi"
  ></div>
  <div data-class="p-7"></div>
  <!-- <div class="p-7">old</div> -->
</main>
`,
      );
      it("reads every class shape and ignores data-class and comments", () => {
        const ids = rulesOf(runSkill("lumin-ui", ["scan", shapes]).envelope.data);
        expect(ids.filter((id) => id === "space.off-scale")).toHaveLength(8);
      });
      it("names the file a template finding comes from by its path, not its basename", () => {
        const data: unknown = runSkill("lumin-ui", ["scan", shapes]).envelope.data;
        const findings: readonly unknown[] =
          typeof data === "object" && data !== null && "findings" in data && Array.isArray(data.findings)
            ? data.findings
            : [];
        const files = findings.map((f) => (typeof f === "object" && f !== null && "file" in f ? String(f.file) : ""));
        expect(files[0]).toContain("/");
        expect(files[0]?.endsWith("Shapes.astro")).toBe(true);
      });

      // R31 D1: contrast reads an .astro element's class pairs, as it reads a TSX one's.
      const pairs = fixture(
        "Pairs.astro",
        `---
---
<main class="bg-surface">
  <button type="button" class="text-on-accent bg-surface">Copy snippet</button>
  <p class="bg-surface-raised"><a href="/x" class="text-accent-text underline">Away</a></p>
</main>
`,
      );
      it("measures a template's token pairs in every look and scheme", () => {
        const data: unknown = runSkill("lumin-ui", ["contrast", pairs]).envelope.data;
        const rows: readonly unknown[] = Array.isArray(data) ? data : [];
        const row = (fg: string, bg: string): Record<string, unknown> | undefined =>
          rows.find(
            (each): each is Record<string, unknown> =>
              typeof each === "object" &&
              each !== null &&
              "fg" in each &&
              each.fg === fg &&
              "bg" in each &&
              each.bg === bg,
          );
        expect(row("on-accent", "surface")).toMatchObject({ min: 4.5, uses: 1 });
        expect(row("on-accent", "surface")?.failing).toBeGreaterThan(0);
        expect(row("accent-text", "surface-raised")).toMatchObject({ failing: 0 });
      });
    });

    describe("scales", () => {
      // The three scales the token package states, each with the pattern and the same content said with a step.
      const SCALES = ["space.off-scale", "elevation.off-scale", "easing.off-scale"] as const;
      const fired = fixture(
        "ScaleFires.tsx",
        `export const Fires = ({ label }: { label: string }) => (
  <section className="p-[13px] gap-[0.7rem] p-1.5 p-7 gap-16 mt-0.5 m-9 top-[13px] inset-1.5 inset-x-2.5 top-2.5 shadow-[0_2px_3px_rgba(0,0,0,0.2)] drop-shadow-[0_1px_2px_#000] shadow-sm shadow-2xl text-5xl text-7xl">
    <div className="space-y-2.5">{label}</div>
    <button className="ease-[cubic-bezier(0.1,0.9,0.2,1)] transition-colors">Copy snippet</button>
    <a className="ease-out transition-colors" href="/a">Away</a>
  </section>
);`,
      );
      const clean = fixture(
        "ScaleClean.tsx",
        `export const Clean = ({ label }: { label: string }) => (
  <section className="p-4 gap-2 py-6 mt-12 inset-y-3 m-auto p-0 m-0 gap-0 pl-0 inset-0 inset-x-0 top-0 left-0 end-0 top-1/2 left-1/2 top-full space-x-reverse shadow-black/20 shadow-accent/30 left-7/8 top-11/12 left-9/10 inset-x-7/12 inset-shadow-sm inset-ring-2 inset-shadow-[0_1px_2px_#000] inset-shadow-none inset-shadow-raised inset-ring inset-ring-line">
    <div className="space-y-3 shadow-raised shadow-overlay shadow-none">{label}</div>
    <p className="text-xs text-lg text-4xl">A line at a step.</p>
    <button className="ease-standard transition-colors">Copy snippet</button>
  </section>
);`,
      );
      const scans = (path: string): readonly string[] => rulesOf(runSkill("lumin-ui", ["scan", path]).envelope.data);
      const firedIds = scans(fired);
      const cleanIds = scans(clean);
      it.each(SCALES)("%s fires on a value that is not a step of its scale", (id) => {
        expect(firedIds).toContain(id);
      });
      it.each(SCALES)("%s stays quiet on a step, a level and a named curve", (id) => {
        expect(cleanIds).not.toContain(id);
      });
      it("lists each rule in its own area", () => {
        expect(ruleIds(runSkill("lumin-ui", ["rules", "--area", "layout"]).envelope.data)).toContain("space.off-scale");
        expect(ruleIds(runSkill("lumin-ui", ["rules", "--area", "ui"]).envelope.data)).toContain("elevation.off-scale");
        expect(ruleIds(runSkill("lumin-ui", ["rules", "--area", "motion"]).envelope.data)).toContain(
          "easing.off-scale",
        );
      });
    });

    it("carries eight fixed prompts, each with the facts its answer needs and a never list", () => {
      const dir = join(canon, "lumin-ui");
      const body = [readFileSync(join(dir, "SKILL.md"), "utf8"), readFileSync(join(dir, "judgment.md"), "utf8")]
        .join("\n")
        .toLowerCase();
      const parsed: unknown = JSON.parse(readFileSync(join(dir, "evals.json"), "utf8"));
      const cases: readonly Eval[] =
        typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases)
          ? parsed.cases.filter(isEval)
          : [];
      const never: readonly string[] =
        typeof parsed === "object" && parsed !== null && "never" in parsed && Array.isArray(parsed.never)
          ? parsed.never.filter((word: unknown): word is string => typeof word === "string")
          : [];
      expect(cases).toHaveLength(11);
      expect(never.length).toBeGreaterThanOrEqual(4);
      for (const one of cases) {
        expect(one.must.length).toBeGreaterThanOrEqual(3);
        expect(one.must.filter((fact) => !body.includes(fact.toLowerCase()))).toEqual([]);
      }
      // The never list is checked the same way: a font service, a content host, an image generator, or a name this skill may not carry.
      expect(never.filter((word) => body.includes(word.toLowerCase()))).toEqual([]);
    });

    it("credits both sets it is inspired by, with their links and pins", () => {
      const credit = readFileSync(join(canon, "lumin-ui", "CREDIT.md"), "utf8");
      expect(credit).toContain("inspired by");
      expect(credit).toContain("https://github.com/MengTo/Skills");
      expect(credit).toContain("a7f25b25e9e15e1944f9fe6d69d943f77a155ef7");
      expect(credit).toContain("https://github.com/google-gemini/demolab");
      expect(credit).toContain("cd0c1f8540c0186ec9592af972a0700fa20909d4");
      expect(credit).toContain("Apache-2.0");
    });

    it("scan finds what a broken component breaks, and nothing in a clean one", () => {
      const broken = fixture(
        "Broken.tsx",
        `import { Close } from "@hedronite/lts-icons/react";
export const Broken = () => (
  <section>
    <div onClick={() => {}} className="outline-none animate-spin">Open</div>
    <button className="bg-blue-500 transition-all"><Close /></button>
    <img src="a.png" />
    <span className="text-[10px] truncate">Long name</span>
    <button>OK</button>
  </section>
);`,
      );
      const { code, envelope } = runSkill("lumin-ui", ["scan", broken]);
      expect(code).toBe(0);
      expect([...new Set(rulesOf(envelope.data))].sort()).toEqual(
        [
          "a11y.focus-hidden",
          "a11y.img-alt",
          "a11y.pointer-only",
          "a11y.unnamed-control",
          "color.primitive",
          "copy.vague-action",
          "motion.no-reduce",
          "type.off-scale",
          "type.tiny-text",
          "type.truncated-unreachable",
          "ui.transition-all",
        ].sort(),
      );
      const clean = fixture(
        "Clean.tsx",
        `export const Clean = ({ label }: { label: string }) => (
  <label className="flex gap-2">
    <input type="checkbox" />
    <button type="button" className="bg-accent text-on-accent focus-visible:outline-2 focus-visible:outline-accent">{label}</button>
  </label>
);`,
      );
      expect(rulesOf(runSkill("lumin-ui", ["scan", clean]).envelope.data)).toEqual([]);
    });

    it("scan reads CSS: a removed outline and an animation with no reduced-motion rule", () => {
      const css = fixture("bad.css", "button:focus { outline: none; }\n@keyframes spin { to { rotate: 1turn; } }\n");
      expect(rulesOf(runSkill("lumin-ui", ["scan", css]).envelope.data).sort()).toEqual([
        "a11y.focus-hidden",
        "motion.no-reduce",
      ]);
    });

    it("contrast measures every token pair the UI uses, in every look and scheme", () => {
      const { code, envelope } = runSkill("lumin-ui", ["contrast"]);
      expect(code).toBe(0);
      const rows: unknown = envelope.data;
      expect(Array.isArray(rows) && rows.length).toBeGreaterThan(3);
      expect(JSON.stringify(rows)).toContain('"fg":"fg-muted","bg":"surface"');
      expect(JSON.stringify(rows)).toMatch(/"of":[1-9]\d/);
      // One run that starts `bun` twice and reads every UI file. It reads 8.0 s under parallel CI contention
      // (concurrent Vitest workers sharing a runner); 30_000 ms keeps 3x headroom over that single-run reading.
    }, 30_000);

    it("contrast derives measured from full pair coverage, not the palette list alone (R39)", () => {
      const { code, envelope } = runSkill("lumin-ui", ["contrast"]);
      expect(code).toBe(0);
      const data: unknown = envelope.data;
      expect(Array.isArray(data)).toBe(true);
      if (!Array.isArray(data)) throw new Error("expected contrast rows");
      const contrastRows = data.filter(
        (row): row is { readonly of?: number } => typeof row === "object" && row !== null && "of" in row,
      );
      const measured = envelope.measured ?? [];
      expect(contrastRows.length).toBeGreaterThan(3);
      const ofs = [...new Set(contrastRows.map((row) => row.of))];
      expect(ofs.length).toBe(1);
      expect(measured.length).toBe(ofs[0]);
      // The same single contrast pass, read at 8.0 s under parallel CI contention (concurrent Vitest workers
      // sharing a runner); 30_000 ms keeps 3x headroom over that single-run reading.
    }, 30_000);

    it("scan accepts a directory path", () => {
      const parent = mkdtempSync(join(tmpdir(), "lumin-ui-scan-"));
      try {
        const folder = join(parent, "widgets");
        mkdirSync(folder, { recursive: true });
        writeFileSync(
          join(folder, "Widget.tsx"),
          'export const Widget = () => <button type="button" className="transition-all">Save changes</button>;',
        );
        writeFileSync(join(folder, "NOTES.md"), "# keep out\n\nMarkdown must not be scanned.\n");
        const { code, envelope } = runSkill("lumin-ui", ["scan", folder]);
        expect(code).toBe(0);
        expect(envelope.ok).toBe(true);
        expect(rulesOf(envelope.data)).toContain("ui.transition-all");
      } finally {
        rmSync(parent, { recursive: true, force: true });
      }
    });

    it("contrast measured drops looks skipped inside contrast-of (R39 derivation plant)", () => {
      const skillPath = join(canon, "lumin-ui", "lumin-ui.nu");
      let skillSrc = readFileSync(skillPath, "utf8");
      const looksLine = 'let looks = ($every | where {|p| $look == "" or $p.look == $look })';
      const checkLine =
        "if $a == null or $b == null { null } else { { look: $l.look, scheme: $l.scheme, ratio: (ratio $a $b) } }";
      skillSrc = skillSrc.replace(
        looksLine,
        'let looks = ($every | where {|p| ($look == "" or $p.look == $look) and $p.look != "generated-1337" })',
      );
      skillSrc = skillSrc.replace(
        checkLine,
        'if $l.look == "generated-42" and $p.fg == "fg-muted" { null } else if $a == null or $b == null { null } else { { look: $l.look, scheme: $l.scheme, ratio: (ratio $a $b) } }',
      );
      const planted = join(canon, "lumin-ui", `contrast-plant-${String(process.pid)}.nu`);
      try {
        writeFileSync(planted, skillSrc);
        const baseline = runSkill("lumin-ui", ["contrast"]);
        const { code, envelope } = runNuFile(planted, ["contrast"]);
        expect(code).toBe(0);
        const baseMeasured = baseline.envelope.measured ?? [];
        const plantedMeasured = envelope.measured ?? [];
        expect(baseMeasured.some((m) => m.look === "generated-1337")).toBe(true);
        expect(plantedMeasured.some((m) => m.look === "generated-1337")).toBe(false);
        expect(baseMeasured.some((m) => m.look === "generated-42")).toBe(true);
        expect(plantedMeasured.some((m) => m.look === "generated-42")).toBe(false);
        expect(plantedMeasured.length).toBeLessThan(baseMeasured.length);
      } finally {
        rmSync(planted, { force: true });
      }
      // Two full contrast passes in one test (baseline plus the planted skill): 14.1 s under parallel CI
      // contention (concurrent Vitest workers sharing a runner); 45_000 ms keeps 3x headroom over that reading.
    }, 45_000);

    it("contrast measures every generated look and scheme, then names none as failing", () => {
      // R30.4's by-name bar, R37's one run, and R38's proof of presence: a look that is not measured at all must fail the
      // test, or a typo — or a filter that drops a look below AA — would pass by absence.
      const { code, envelope } = runSkill("lumin-ui", ["contrast"]);
      expect(code).toBe(0);
      const rows: readonly unknown[] = Array.isArray(envelope.data) ? envelope.data : [];
      expect(rows.length).toBeGreaterThan(3);

      const seen = new Set((envelope.measured ?? []).map((entry) => `${entry.look} ${entry.scheme}`));
      for (const pair of [
        "generated-42 light",
        "generated-42 dark",
        "generated-1337 light",
        "generated-1337 dark",
        "generated-2027-light light",
        "generated-8080-dark dark",
      ] as const) {
        expect(seen.has(pair)).toBe(true);
      }

      const named = (row: unknown): readonly string[] =>
        typeof row === "object" && row !== null && "failing_looks" in row && Array.isArray(row.failing_looks)
          ? row.failing_looks.map(String)
          : [];
      const failingLooks = rows.flatMap(named);
      // Each entry names a look AND its scheme ("generated-1337 dark"), so the match is on the look's own name.
      const fails = (look: string): readonly string[] =>
        failingLooks.filter((each) => each === look || each.startsWith(`${look} `));
      for (const look of ["generated-42", "generated-1337", "generated-2027-light", "generated-8080-dark"] as const) {
        expect(fails(look)).toEqual([]);
      }
      // One run that starts `bun` twice and reads every UI file, the same work the test above does: 8.0 s under
      // parallel CI contention (concurrent Vitest workers sharing a runner); 30_000 ms keeps 3x headroom.
    }, 30_000);

    it("contrast measures accent-colored text on both surfaces, in every look and scheme", () => {
      const linked = fixture(
        "AccentText.tsx",
        `export const Linked = () => (
  <main>
    <a href="/a" className="text-accent-text underline">on the page</a>
    <p className="bg-surface-raised">
      <a href="/b" className="text-accent-text underline">on a raised surface</a>
    </p>
    <a href="/c" className="text-accent underline">in the accent itself</a>
  </main>
);`,
      );
      const { code, envelope } = runSkill("lumin-ui", ["contrast", linked]);
      expect(code).toBe(0);
      const rows: readonly unknown[] = Array.isArray(envelope.data) ? envelope.data : [];
      const row = (fg: string, bg: string): unknown =>
        rows.find(
          (each) =>
            typeof each === "object" &&
            each !== null &&
            "fg" in each &&
            each.fg === fg &&
            "bg" in each &&
            each.bg === bg,
        );
      // `accentText` passes text contrast on both surfaces in every look; the accent itself does not, which is why links never used it.
      expect(row("accent-text", "surface")).toMatchObject({ min: 4.5, failing: 0 });
      expect(row("accent-text", "surface-raised")).toMatchObject({ min: 4.5, failing: 0 });
      expect(row("accent", "surface")).toMatchObject({ min: 4.5 });
      expect(row("accent", "surface")).not.toMatchObject({ failing: 0 });
    }, 10_000);

    it("scope works against HEAD", () => {
      expect(runSkill("lumin-ui", ["scope", "--against", "HEAD"]).envelope.ok).toBe(true);
    });

    it("a diff review works against HEAD", () => {
      const review = runSkill("lumin-ui", ["review", "--against", "HEAD"]);
      expect(review.code).toBe(0);
      expect(JSON.stringify(review.envelope.data)).toContain('"mode":"diff"');
    });

    it("render without a server says so", () => {
      const offline = runSkill("lumin-ui", ["render", "--url", "http://127.0.0.1:9"]);
      expect(offline.code).toBe(1);
      expect(offline.envelope.kind).toBe("no_server");
    });
  });

  describe("lumin-scene", () => {
    const cli = (args: readonly string[], input?: string) => {
      const argv = [join(root, "tools/lumin/src/cli.ts"), "scene", ...args];
      return spawnSync("bun", argv, { cwd: root, encoding: "utf8", ...(input === undefined ? {} : { input }) });
    };
    const viaSkill = (args: readonly string[], input?: string) =>
      spawnSync("nu", [join(canon, "lumin-scene/lumin-scene.nu"), ...args], {
        cwd: root,
        encoding: "utf8",
        ...(input === undefined ? {} : { input }),
      });
    const fixture = (name: string): string => join(root, "packages/scene/fixtures", `${name}.json`);
    // Each document a case writes goes in a directory of its own, and they are all removed after.
    const made: string[] = [];
    afterAll(() => {
      for (const dir of made) rmSync(dir, { recursive: true, force: true });
    });
    const planted = (): string => {
      const dir = mkdtempSync(join(tmpdir(), "lumin-scene-"));
      made.push(dir);
      const file = join(dir, "planted.json");
      writeFileSync(
        file,
        readFileSync(fixture("primitives-in-materials"), "utf8").replace('"platonic-cube"', '"platonic-cub"'),
      );
      return file;
    };
    // A document that uses three credited things: the tokyo-night look, the soap-film shader and the crt screen effect.
    const credited = (): string => {
      const dir = mkdtempSync(join(tmpdir(), "lumin-scene-"));
      made.push(dir);
      const file = join(dir, "credited.json");
      const text = readFileSync(fixture("framed-solid-shader"), "utf8")
        .replace('"look": "neutral"', '"look": "tokyo-night"')
        .replace('"shader": "toon",', '"shader": "soap-film",')
        .replace(/"params": \{\s*"bands": 4\s*\}/, '"params": {}')
        .replace('"effects": []', '"effects": [{ "id": "crt" }]');
      writeFileSync(file, text);
      return file;
    };
    const stdinText = readFileSync(join(root, "packages/scene/fixtures/v1.json"), "utf8");

    // The skill prints the CLI's own line, the same bytes, and exits with the same code. Each case starts `bun` twice and `nu` once.
    const cases: readonly (readonly [string, () => readonly string[], number, string | undefined])[] = [
      ["validate a document", () => ["validate", fixture("v1")], 0, undefined],
      ["validate a version 0 document, migrated", () => ["validate", fixture("v0")], 0, undefined],
      ["validate a document with an unknown id", () => ["validate", planted()], 1, undefined],
      ["validate from stdin", () => ["validate", "-"], 0, stdinText],
      ["diff two documents", () => ["diff", fixture("v1"), fixture("transform-hierarchy")], 0, undefined],
      ["patch", () => ["patch", fixture("v1"), "--ops", '[{"op":"setInk","ink":"accent"}]'], 0, undefined],
      [
        "patch with a failing step",
        () => ["patch", fixture("v1"), "--ops", '[{"op":"setInk","ink":"accent"},{"op":"removeNode","id":"ghost"}]'],
        1,
        undefined,
      ],
      ["export as tsx", () => ["export", fixture("v1"), "--as", "tsx"], 0, undefined],
      ["export as a link", () => ["export", fixture("v1"), "--as=link"], 0, undefined],
      ["export with no --as", () => ["export", fixture("v1")], 2, undefined],
      ["diff with one document", () => ["diff", fixture("v1")], 2, undefined],
      ["credits of a document that uses credited work", () => ["credits", credited()], 0, undefined],
      ["credits of a document that uses none", () => ["credits", fixture("v1")], 0, undefined],
      ["credits from stdin", () => ["credits", "-"], 0, stdinText],
      ["credits of a document with an unknown id", () => ["credits", planted()], 1, undefined],
      ["credits with no document", () => ["credits"], 2, undefined],
      ["export as tsx, with the credits", () => ["export", credited(), "--as", "tsx"], 0, undefined],
      ["export as a vanilla module, with the credits", () => ["export", credited(), "--as=vanilla"], 0, undefined],
      // A render that is refused before a browser starts: the same bytes and the same exit through the skill, with no build or browser needed.
      ["render with no --out", () => ["render", fixture("v1")], 2, undefined],
      [
        "render of a document with an unknown id",
        () => ["render", planted(), "--out", join(tmpdir(), "lumin-scene-never.png")],
        1,
        undefined,
      ],
      [
        "render with a side over the cap",
        () => ["render", fixture("v1"), "--out", join(tmpdir(), "lumin-scene-never.png"), "--width", "99999"],
        2,
        undefined,
      ],
      [
        "render with a side that is not a number",
        () => ["render", fixture("v1"), "--out", join(tmpdir(), "lumin-scene-never.png"), "--height=tall"],
        2,
        undefined,
      ],
      ["render to a path that is there", () => ["render", fixture("v1"), "--out", fixture("v1")], 1, undefined],
      ["render with no document", () => ["render", "--out", join(tmpdir(), "lumin-scene-never.png")], 2, undefined],
    ];
    it.each(cases)(
      "%s: the skill prints the CLI's envelope exactly",
      (_name, args, code, input) => {
        const words = args();
        const direct = cli(words, input);
        const wrapped = viaSkill(words, input);
        expect(direct.status).toBe(code);
        expect(wrapped.status).toBe(code);
        expect(wrapped.stdout).toBe(direct.stdout);
        const envelope: unknown = JSON.parse(direct.stdout);
        expect(isEnvelope(envelope) && envelope.command.startsWith("scene ")).toBe(true);
      },
      30_000,
    );

    it("with no subcommand says which there are, as an envelope with exit 2", () => {
      const result = viaSkill([]);
      expect(result.status).toBe(2);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, kind: "usage", exit: 2 });
    }, 20_000);
  });

  describe("lumin-adopt: the vendor commands, offline", () => {
    // A cache of its own and an empty one: nothing is fetched, and the calls below touch no network (a refused ask, and a verify of nothing).
    const empty = mkdtempSync(join(tmpdir(), "lumin-vendor-cache-"));
    afterAll(() => {
      rmSync(empty, { recursive: true, force: true });
    });
    const env = { ...process.env, LTS_VENDOR_CACHE: empty };
    const cli = (args: readonly string[]) =>
      spawnSync("bun", [join(root, "tools/lumin/src/cli.ts"), ...args], { cwd: root, encoding: "utf8", env });
    const viaSkill = (args: readonly string[]) =>
      spawnSync("nu", [join(canon, "lumin-adopt/lumin-adopt.nu"), ...args], { cwd: root, encoding: "utf8", env });

    it.each([
      [
        "fetch of a folder that is not pinned",
        ["vendor", "fetch", "no-such-folder"],
        ["fetch", "no-such-folder"],
        1,
        "unknown_vendor",
        "no-such-folder",
      ],
      [
        "verify of a folder that is not fetched",
        ["vendor", "verify", "lucide"],
        ["verify", "lucide"],
        1,
        "not_fetched",
        "bun run vendor:fetch lucide",
      ],
    ] as const)(
      "%s: the same bytes and the same exit through the skill and the command line",
      (_name, cliArgs, skillArgs, code, kind, hint) => {
        const direct = cli(cliArgs);
        expect(direct.status).toBe(code);
        expect(JSON.parse(direct.stdout)).toMatchObject({ ok: false, kind, exit: code });
        expect(direct.stdout).toContain(hint);
        const wrapped = viaSkill(skillArgs);
        expect(wrapped.status).toBe(code);
        expect(wrapped.stdout).toBe(direct.stdout);
      },
      30_000,
    );

    it.each([
      ["an unknown vendor action", ["vendor", "sync"]],
      ["no vendor action", ["vendor"]],
    ] as const)(
      "%s is a usage error with exit 2",
      (_name, cliArgs) => {
        const direct = cli(cliArgs);
        expect(direct.status).toBe(2);
        expect(JSON.parse(direct.stdout)).toMatchObject({ ok: false, kind: "usage", exit: 2 });
      },
      30_000,
    );

    it("the skill with no subcommand says there are fetch and verify among them", () => {
      const result = viaSkill([]);
      expect(result.status).toBe(2);
      expect(result.stdout).toContain("fetch | verify");
    }, 30_000);
  });

  it("lumin-check runs one step and reports it", () => {
    const { code, envelope } = runSkill("lumin-check", ["--only", "icons:check"]);
    expect(code).toBe(0);
    expect(JSON.stringify(envelope.data)).toContain('"step":"icons:check"');
  });
});

describe("the lumin-scene skill", () => {
  const skillText = readFileSync(join(canon, "lumin-scene/SKILL.md"), "utf8");

  it("is thin: a short SKILL.md beside lumin-scene.nu, named for its folder", () => {
    expect(skillText.split("\n").length).toBeLessThanOrEqual(60);
    expect(skillText).toMatch(/^name: lumin-scene$/m);
    expect(readdirSync(join(canon, "lumin-scene")).sort()).toEqual(["SKILL.md", "lumin-scene.nu"]);
  });

  it.each(["README.md", "STACK.md"])(
    "is the primary path in %s: the skill is named before the command line",
    (file) => {
      const text = readFileSync(join(root, file), "utf8");
      expect(text.indexOf("lumin-scene.nu")).toBeGreaterThan(-1);
      expect(text.indexOf("lumin-scene.nu")).toBeLessThan(text.indexOf("bun run lumin scene"));
    },
  );

  it("is listed in AGENTS.md", () => {
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toContain("- `lumin-scene`:");
  });
});
