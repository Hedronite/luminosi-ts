// The adapters expose no class chrome of their own: the canvas and the programmatic components are their visual surface.
// R25(3) is the bar, not "no class at all": a class may appear, and then every token of a scale family it uses has to be a
// step of the token scales. This test reads the package's own sources for every shape a class can take — a JSX
// `className`, a `className` in `createElement`'s props, `.className = …`, `classList.add(…)` and
// `setAttribute("class", …)` — and fails naming the file and the token.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { easing, elevation, spacing, type } from "@hedronite/lts-tokens";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, ".");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx|ts)$/.test(name) && !/\.test\.(tsx|ts)$/.test(name) ? [path] : [];
  });

/** A step of a scale, or one of the values that carry no scale: a reset, a hairline, a size to the content. */
const FREE = new Set(["0", "px", "auto", "full", "none", "inner", "reverse", "screen", "svh", "dvh"]);
const SPACE =
  /^(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|size)$/;
/** Tailwind's own names in these families: a name here is a step, so it is judged rather than read as a colour or a mood. */
const TYPE_SIZES = new Set(["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"]);
const SHADOW_SIZES = new Set(["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "inner"]);

/** The scale a class token belongs to and the step it names, or undefined when the family carries no scale. */
function scaleOf(token: string): { readonly scale: string; readonly step: string } | undefined {
  const bare = token.replace(/^(?:[a-z-]+:)+/, "").replace(/^!/, "");
  const [family = "", ...rest] = bare.split("-");
  const step = rest.join("-");
  if (step === "") return undefined;
  if (SPACE.test(family)) return { scale: "spacing", step };
  if (family === "text" && TYPE_SIZES.has(step)) return { scale: "type", step };
  if (family === "shadow" && SHADOW_SIZES.has(step)) return { scale: "elevation", step };
  if (family === "ease") return { scale: "easing", step };
  return undefined;
}

const STEPS: Readonly<Record<string, ReadonlySet<string>>> = {
  spacing: new Set(Object.keys(spacing)),
  type: new Set(Object.keys(type)),
  elevation: new Set(Object.keys(elevation)),
  easing: new Set(Object.keys(easing)),
};

/** The tokens of a class string that are off their scale. */
export function offScale(classes: string): readonly string[] {
  return classes
    .split(/\s+/)
    .filter((token) => token !== "")
    .flatMap((token) => {
      const scale = scaleOf(token);
      if (scale === undefined) return [];
      if (token.includes("[") || token.includes("(")) return [token];
      if (FREE.has(scale.step)) return [];
      return STEPS[scale.scale]?.has(scale.step) === true ? [] : [token];
    });
}

/** Every class string a source can put on an element, from the shapes the package may use. */
export function classStrings(source: string): readonly string[] {
  const found: string[] = [];
  const patterns: readonly RegExp[] = [
    // a JSX prop, quoted or templated
    /\bclassName\s*=\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g,
    /\bclassName\s*=\s*\{\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1\s*\}/g,
    /\bclassName\s*=\s*\{\s*`([^`$]*)`\s*\}/g,
    // createElement's props object, and any { className: … }
    /\bclassName\s*:\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g,
    /\bclassName\s*:\s*`([^`$]*)`/g,
    // el.className = "…"
    /\.className\s*=\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g,
    // el.classList.add("…") / toggle("…", …)
    /\.classList\s*\.\s*(?:add|toggle|replace)\(\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g,
    // el.setAttribute("class", "…")
    /\.setAttribute\(\s*(["'])class\1\s*,\s*(["'])((?:(?!\2)[^\\]|\\.)*)\2/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const classes = match[3] ?? match[2] ?? "";
      if (classes !== "") found.push(classes);
    }
  }
  // className={cn("p-7", cond && "gap-16")}: every string literal in the expression is a class the element can carry
  for (const match of source.matchAll(/\bclassName\s*=\s*\{([\s\S]*?)\}\s*(?:\/>|>)/g)) {
    const body = match[1] ?? "";
    if (!body.includes('"')) continue;
    for (const literal of body.matchAll(/(["'])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      const classes: string = literal[2] ?? "";
      if (classes.trim() !== "") found.push(classes);
    }
  }
  return [...new Set(found)];
}

describe("the adapters' chrome", () => {
  it("keeps every class token on the token scales", () => {
    const files = sources(root);
    expect(files.length).toBeGreaterThan(10);
    const off = files.flatMap((file) =>
      classStrings(readFileSync(file, "utf8")).flatMap((classes) =>
        offScale(classes).map((token) => `${file.slice(root.length + 1)}: ${token}`),
      ),
    );
    expect(off).toEqual([]);
  });

  // The judge's own plants: the four shapes QA names, each read and judged, and an on-scale class passing.
  it("reads every shape a class can take", () => {
    expect(classStrings('const el = <div className="p-7" />;')).toEqual(["p-7"]);
    expect(classStrings('createElement("div", { className: "p-7" });')).toEqual(["p-7"]);
    expect(classStrings('el.className = "p-7";')).toEqual(["p-7"]);
    expect(classStrings('el.classList.add("p-7");')).toEqual(["p-7"]);
    expect(classStrings('el.setAttribute("class", "p-7");')).toEqual(["p-7"]);
    expect(classStrings('const el = <div className={cn("p-7", ok && "gap-16")} />;')).toEqual(["p-7", "gap-16"]);
  });

  it("passes an on-scale class and fails an off-scale one", () => {
    expect(offScale("p-4 text-sm gap-2")).toEqual([]);
    expect(offScale("p-7")).toEqual(["p-7"]);
    expect(offScale("mt-14 sm:gap-16 hover:p-1.5")).toEqual(["mt-14", "sm:gap-16", "hover:p-1.5"]);
    expect(offScale("flex block w-full items-center")).toEqual([]);
    expect(offScale("p-[13px]")).toEqual(["p-[13px]"]);
  });
});
