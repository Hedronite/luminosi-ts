// Astro templates as the same table `ui-facts` gives for JSX: every element that carries a `class` attribute.
//
// An `.astro` file is HTML in its template and TypeScript in its frontmatter, so the TypeScript parser cannot read it as
// JSX without rewriting it. The class attribute is what the element rules need, so this reads the template half (after
// the frontmatter) and gives one row per tag that carries `class`, `class:list` or a template-literal class. Line numbers
// are the file's own, so a finding points at the line a reader can open.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { UiElement } from "./uiElement.js";

/** The template half of an `.astro` file: everything after the closing `---` of the frontmatter. */
function templateOf(source: string): { readonly body: string; readonly firstLine: number } {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(source);
  if (match === null) return { body: source, firstLine: 1 };
  const consumed = match[0].split("\n").length - 1;
  return { body: source.slice(match[0].length), firstLine: consumed + 1 };
}

/** A `class="…"`, `class='…'`, or `class={`…`}` value, in the order the attributes appear. */
function classOf(attrs: string): string {
  const quoted = /\bclass\s*=\s*"([^"]*)"/.exec(attrs) ?? /\bclass\s*=\s*'([^']*)'/.exec(attrs);
  if (quoted !== null) return quoted[1] ?? "";
  const template = /\bclass\s*=\s*\{`([^`]*)`\}/.exec(attrs);
  if (template !== null) return template[1] ?? "";
  // class:list={["a", cond && "b"]}: every string literal in the expression is a class the element can carry
  const list = /\bclass:list\s*=\s*\{([\s\S]*?)\}/.exec(attrs);
  if (list !== null) {
    return [...(list[1] ?? "").matchAll(/["'`]([^"'`]*)["'`]/g)].map((one) => one[1] ?? "").join(" ");
  }
  return "";
}

const TAG = /<([a-zA-Z][\w.-]*)\b([^>]*)>/g;

/** The rows for one `.astro` file: elements whose class attribute this rule set can judge. */
export function astroFacts(file: string): readonly UiElement[] {
  const source = readFileSync(file, "utf8");
  const { body, firstLine } = templateOf(source);
  const rows: UiElement[] = [];
  let cursor = 0;
  for (const match of body.matchAll(TAG)) {
    const start = body.indexOf(match[0], cursor);
    cursor = start + match[0].length;
    const attrs = match[2] ?? "";
    const cls = classOf(attrs);
    if (cls === "") continue;
    const line = firstLine + (body.slice(0, start).split("\n").length - 1);
    rows.push({
      file: basename(file),
      line,
      tag: (match[1] ?? "").toLowerCase(),
      attrs: {},
      class: cls,
      text: "",
      iconOnly: false,
      children: 0,
      dynamic: 0,
      ancestors: [],
      index: rows.length,
      parent: -1,
    });
  }
  return rows;
}
