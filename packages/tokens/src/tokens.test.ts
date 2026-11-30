import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseHex, relativeLuminance } from "./color.js";
import { removedDefaults, themeCss } from "./css.js";
import { presets, type Palette } from "./presets.js";
import { easing, elevation, radius, spacing, type } from "./scales.js";

const hex = fc
  .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
  .map(([r, g, b]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`);

describe("color math", () => {
  it("parses #rrggbb and rejects anything else", () => {
    expect(parseHex("#2563eb")).toEqual([37, 99, 235]);
    expect(() => parseHex("blue")).toThrow();
    expect(() => parseHex("#fff")).toThrow();
  });

  it("puts black at 0 and white at 1, with contrast 21", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
  });

  it("gives a symmetric contrast between 1 and 21 for any pair", () => {
    fc.assert(
      fc.property(hex, hex, (a, b) => {
        const ratio = contrastRatio(a, b);
        expect(ratio).toBeGreaterThanOrEqual(1);
        expect(ratio).toBeLessThanOrEqual(21);
        expect(contrastRatio(b, a)).toBeCloseTo(ratio, 12);
      }),
    );
  });
});

// WCAG 2.2: 4.5:1 for body text, 3:1 for UI components and large text.
const textPairs: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ["fg", "surface"],
  ["fg", "surfaceRaised"],
  ["fgMuted", "surface"],
  ["fgMuted", "surfaceRaised"],
  ["accentText", "surface"],
  ["accentText", "surfaceRaised"],
  ["onAccent", "accent"],
];

describe.each(presets.flatMap((preset) => [[preset.id, "light", preset.light] as const, [preset.id, "dark", preset.dark] as const]))(
  "%s preset, %s scheme",
  (_id, _scheme, palette) => {
    it.each(textPairs)("%s on %s has at least 4.5:1 contrast", (fg, bg) => {
      expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5);
    });

    it("accent on both surfaces has at least 3:1 contrast (controls and focus rings)", () => {
      expect(contrastRatio(palette.accent, palette.surface)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(palette.accent, palette.surfaceRaised)).toBeGreaterThanOrEqual(3);
    });
  },
);

describe("themeCss", () => {
  const css = themeCss(presets);

  it("maps every semantic color to a utility through @theme inline", () => {
    expect(css).toContain("@theme inline {");
    for (const name of ["surface", "surface-raised", "fg", "fg-muted", "line", "accent", "accent-text", "on-accent"]) {
      expect(css).toContain(`--color-${name}: var(--lts-${name});`);
    }
  });

  it("makes the first preset the default and scopes the others", () => {
    expect(css).toContain(':root, :root[data-preset="neutral"] {');
    expect(css).toContain(':root[data-preset="hedronite"] {');
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });
});

describe("scene lighting tokens", () => {
  it.each(presets)("%s carries lighting, toneMapping, and exposure tokens", (preset) => {
    for (const role of ["key", "fill", "rim", "ambient", "sky", "ground"] as const) {
      expect(preset.scene[role]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(["aces", "agx", "neutral"]).toContain(preset.scene.toneMapping);
    expect(preset.scene.exposure).toBeGreaterThan(0);
  });
});

describe("type scale", () => {
  const steps = Object.entries(type);

  it("carries eight steps from xs to 4xl, in order", () => {
    expect(steps.map(([name]) => name)).toEqual(["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl"]);
  });

  it("holds a 12 px floor and grows every step", () => {
    expect(Math.min(...steps.map(([, step]) => step.size))).toBeGreaterThanOrEqual(0.75);
    const sizes = steps.map(([, step]) => step.size);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(sizes.length);
  });

  it.each(steps)("%s: the leading is its line box over its size, unitless and between 1 and 2", (_name, step) => {
    expect(step.leading).toBeCloseTo(step.lineBox / step.size, 12);
    expect(step.leading).toBeGreaterThan(1);
    expect(step.leading).toBeLessThan(2);
  });
});

describe("spacing scale", () => {
  const steps = Object.entries(spacing);

  it("carries nine steps of a 4 px grid, each the multiplier it is named for", () => {
    expect(steps.map(([name]) => Number(name))).toEqual([1, 2, 3, 4, 5, 6, 8, 10, 12]);
    for (const [name, rem] of steps) {
      expect(rem).toBeCloseTo(0.25 * Number(name), 12);
      expect(Number.isInteger(rem * 16)).toBe(true);
    }
    expect(Math.max(...steps.map(([, rem]) => rem))).toBeLessThanOrEqual(3);
  });
});

describe("elevation scale", () => {
  it("carries four levels, each built from the look's own variables and never a literal color", () => {
    expect(Object.keys(elevation)).toEqual(["raised", "overlay", "popover", "sheet"]);
    for (const value of Object.values(elevation)) {
      expect(value).toContain("var(--lts-");
      expect(value).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/);
    }
  });
});

describe("easing scale", () => {
  const y = (curve: string): readonly number[] => {
    const match = /^cubic-bezier\(([^)]*)\)$/.exec(curve);
    expect(match).not.toBeNull();
    const parts = (match?.[1] ?? "").split(",").map((part) => Number(part.trim()));
    expect(parts).toHaveLength(4);
    return [parts[1] ?? Number.NaN, parts[3] ?? Number.NaN];
  };

  it("carries four named curves and no bounce: every y control point is inside [0, 1]", () => {
    expect(Object.keys(easing)).toEqual(["standard", "enter", "exit", "emphasized"]);
    for (const curve of Object.values(easing)) {
      for (const control of y(curve)) {
        expect(control).toBeGreaterThanOrEqual(0);
        expect(control).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("themeCss, the scales and the removals", () => {
  const css = themeCss(presets);

  it("states the type scale as Tailwind's own size and unitless leading pair", () => {
    expect(css).toContain("  --text-xs: 0.75rem;");
    expect(css).toContain("  --text-xs--line-height: calc(1 / 0.75);");
    expect(css).toContain("  --text-4xl: 2.25rem;");
    expect(css).toContain("  --text-4xl--line-height: calc(2.5 / 2.25);");
  });

  it("emits every spacing step beside Tailwind's multiplier", () => {
    for (const [name, rem] of Object.entries(spacing)) expect(css).toContain(`  --spacing-${name}: ${String(rem)}rem;`);
  });

  it("emits the four elevations and the four curves", () => {
    for (const name of Object.keys(elevation)) expect(css).toContain(`  --shadow-${name}: `);
    for (const name of Object.keys(easing)) expect(css).toContain(`  --ease-${name}: `);
  });

  it("removes the named defaults and keeps the ones in use", () => {
    for (const name of removedDefaults.text) expect(css).toContain(`  --text-${name}: initial;`);
    for (const name of removedDefaults.shadow) expect(css).toContain(`  --shadow-${name}: initial;`);
    for (const name of removedDefaults.ease) expect(css).toContain(`  --ease-${name}: initial;`);
    // In use in the catalog, so it stays: a namespace reset would have taken it silently.
    expect(css).not.toContain("  --shadow-lg: initial;");
    expect(css).not.toContain("--shadow-*: initial;");
    expect(css).not.toContain("--ease-*: initial;");
  });

  it("still carries the existing colors and radii", () => {
    for (const [name, rem] of Object.entries(radius)) expect(css).toContain(`  --radius-${name}: ${String(rem)}rem;`);
    expect(css).toContain("--color-surface: var(--lts-surface);");
  });
});

/**
 * The scan R14 asks for: a utility name this theme removes is gone, and a Tailwind 4 utility whose token is
 * gone renders nothing without an error. So every removed name is looked for where a class is actually
 * written — a `className`/`class` attribute, a CSS `@apply`, or a CSS selector — and a single hit fails the
 * build. Text in a comment or in a vendored Markdown table is not a class; those are counted and reported
 * instead, so a sample that grows a real use is visible rather than silent.
 */
const root = join(import.meta.dirname, "../../..");
const SKIP = new Set(["node_modules", "dist", ".turbo", ".git", "coverage", "test-results", "playwright-report"]);

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx|ts|css|astro|html)$/.test(name) ? [path] : [];
  });

const CLASS_CONTEXTS: readonly RegExp[] = [
  /className=\{?["'`]([^"'`]*)["'`]\}?/g,
  /className=\{([^}]*)\}/g,
  /\bclass=["']([^"']*)["']/g,
  /@apply\s+([^;]+);/g,
];

const classText = (file: string, text: string): string => {
  const parts = CLASS_CONTEXTS.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[1] ?? ""));
  // A CSS file may define a class of its own name; that is a use too.
  if (file.endsWith(".css")) parts.push(...[...text.matchAll(/^\.([\w-]+)/gm)].map((m) => m[1] ?? ""));
  return parts.join(" ");
};

const removedNames = [
  ...removedDefaults.text.map((name) => `text-${name}`),
  ...removedDefaults.shadow.map((name) => `shadow-${name}`),
  ...removedDefaults.ease.map((name) => `ease-${name}`),
];

describe("the removed utilities are gone from every class", () => {
  const files = [join(root, "apps"), join(root, "packages")].flatMap((dir) => sources(dir));

  it("finds the repository it is meant to scan", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it.each(removedNames)("%s is used by no class outside generated/", (name) => {
    const token = new RegExp(`(^|[\\s:"'\`]|\\])${name}(\\[|$|[\\s"'\`])`);
    const uses: string[] = [];
    const samples: Record<string, number> = {};
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const generated = relative(root, file).split(sep).includes("generated");
      if (generated) {
        const count = (text.match(new RegExp(`\\b${name}\\b`, "g")) ?? []).length;
        if (count > 0) samples[relative(root, file)] = count;
        continue;
      }
      if (token.test(classText(file, text))) uses.push(relative(root, file));
    }
    expect(uses, `removed default ${name}; doc samples only: ${JSON.stringify(samples)}`).toEqual([]);
  });
});
