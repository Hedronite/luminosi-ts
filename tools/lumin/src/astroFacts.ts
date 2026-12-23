// Astro templates as the same table `ui-facts` gives for JSX: every element in the template, with the attributes, text,
// children and ancestry the element rules read.
//
// An `.astro` file is HTML in its template and TypeScript in its frontmatter, so the TypeScript parser cannot read it as
// JSX without rewriting it. This reader walks the template half with quotes and braces balanced — so the `>` of an `=>`
// inside an attribute expression does not end the tag — skips comments and `<script>`/`<style>` bodies, and takes a class
// from `class`, `class={"…"}`, a ternary of string literals, a template's static segments, a frontmatter `const`, and
// `class:list` (arrays, objects, `cond && …`), unioned when an element carries both. Line numbers are the file's own.
import { readFileSync } from "node:fs";
import type { UiElement } from "./uiElement.js";

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);
/** A child that is only an icon, by the same rule the JSX reader uses: `<svg>`, or a name ending in `Icon`. */
const isIcon = (tag: string): boolean => tag === "svg" || tag.endsWith("Icon");
/** `const cls = "p-7"` in the frontmatter: string constants a `class={cls}` can name. */
const STRING_CONST = /(?:\bconst|\blet|\bvar)\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(["'`])([^"'`]*)\2/g;

interface Attr {
  readonly name: string;
  readonly value: string | true;
}

/** The template half of an `.astro` file, its frontmatter, and the line the body starts on. */
function split(source: string): { readonly frontmatter: string; readonly body: string; readonly firstLine: number } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (match === null) return { frontmatter: "", body: source, firstLine: 1 };
  const consumed = (match[0].match(/\n/g) ?? []).length;
  return { frontmatter: match[1] ?? "", body: source.slice(match[0].length), firstLine: consumed + 1 };
}

/** Past the string or template literal that starts at `at`, escapes honoured and a template's `${…}` skipped. */
function skipQuoted(body: string, at: number): number {
  const quote = body[at];
  let i = at + 1;
  while (i < body.length) {
    const c = body[i];
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (quote === "`" && c === "$" && body[i + 1] === "{") {
      i = balanced(body, i + 1).end;
      continue;
    }
    if (c === quote) return i + 1;
    i += 1;
  }
  return body.length;
}

/** Past the `{…}` expression that starts at `at`, with strings, templates, comments and nested braces balanced. */
function balanced(body: string, at: number): { readonly text: string; readonly end: number } {
  let i = at + 1;
  let depth = 1;
  while (i < body.length) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipQuoted(body, i);
      continue;
    }
    if (c === "/" && body[i + 1] === "/") {
      const newline = body.indexOf("\n", i);
      i = newline === -1 ? body.length : newline + 1;
      continue;
    }
    if (c === "/" && body[i + 1] === "*") {
      const end = body.indexOf("*/", i + 2);
      i = end === -1 ? body.length : end + 2;
      continue;
    }
    if (c === "{") depth += 1;
    if (c === "}") {
      depth -= 1;
      if (depth === 0) return { text: body.slice(at, i + 1), end: i + 1 };
    }
    i += 1;
  }
  return { text: body.slice(at), end: body.length };
}

/** One tag from its `<` to its `>`, with its attributes split the way the markup does. */
function scanTag(
  body: string,
  at: number,
):
  | { readonly tag: string; readonly attrs: readonly Attr[]; readonly end: number; readonly selfClosing: boolean }
  | undefined {
  const name = /^[A-Za-z][\w.:-]*/.exec(body.slice(at + 1, at + 200));
  if (name === null) return undefined;
  let i = at + 1 + name[0].length;
  const attrs: Attr[] = [];
  let selfClosing = false;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i] ?? "")) i += 1;
    const c = body[i];
    if (c === undefined) break;
    if (c === ">") {
      i += 1;
      break;
    }
    if (c === "/" && body[i + 1] === ">") {
      i += 2;
      selfClosing = true;
      break;
    }
    if (c === "{") {
      const spread = balanced(body, i);
      attrs.push({ name: "{...}", value: spread.text });
      i = spread.end;
      continue;
    }
    const start = i;
    while (i < body.length && !/[\s=/>]/.test(body[i] ?? "")) i += 1;
    const attrName = body.slice(start, i);
    if (attrName === "") {
      i += 1;
      continue;
    }
    let next = i;
    while (next < body.length && /\s/.test(body[next] ?? "")) next += 1;
    if (body[next] !== "=") {
      attrs.push({ name: attrName, value: true });
      i = next;
      continue;
    }
    next += 1;
    while (next < body.length && /\s/.test(body[next] ?? "")) next += 1;
    const quote = body[next];
    if (quote === '"' || quote === "'") {
      const end = skipQuoted(body, next);
      attrs.push({ name: attrName, value: body.slice(next + 1, end - 1) });
      i = end;
      continue;
    }
    if (quote === "{") {
      const expression = balanced(body, next);
      attrs.push({ name: attrName, value: expression.text });
      i = expression.end;
      continue;
    }
    let end = next;
    while (end < body.length && !/[\s>]/.test(body[end] ?? "")) end += 1;
    attrs.push({ name: attrName, value: body.slice(next, end) });
    i = end;
  }
  return { tag: name[0], attrs, end: i, selfClosing };
}

/** The classes a `class` or `class:list` value can put on an element: literals, ternaries, static template parts, consts. */
function classesOf(value: string | true, consts: ReadonlyMap<string, string>): string {
  if (value === true) return "";
  if (!value.startsWith("{")) return value;
  const expr = value.slice(1, -1);
  const out: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'") {
      const end = skipQuoted(expr, i);
      out.push(expr.slice(i + 1, end - 1));
      i = end;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      let start = j;
      while (j < expr.length) {
        if (expr[j] === "\\") {
          j += 2;
          continue;
        }
        if (expr[j] === "$" && expr[j + 1] === "{") {
          out.push(expr.slice(start, j));
          j = balanced(expr, j + 1).end;
          start = j;
          continue;
        }
        if (expr[j] === "`") {
          out.push(expr.slice(start, j));
          j += 1;
          break;
        }
        j += 1;
      }
      i = j;
      continue;
    }
    const identifier = /^[A-Za-z_$][\w$]*/.exec(expr.slice(i, i + 200));
    if (identifier !== null) {
      const known = consts.get(identifier[0]);
      if (known !== undefined) out.push(known);
      i += identifier[0].length;
      continue;
    }
    i += 1;
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** What a run of text between tags holds: its words, the string literals in its expressions, and its other expressions. */
function textOf(run: string): {
  readonly words: readonly string[];
  readonly literal: readonly string[];
  readonly dynamic: number;
} {
  const words: string[] = [];
  const literal: string[] = [];
  let dynamic = 0;
  let i = 0;
  let start = 0;
  const push = (value: string): void => {
    const text = value.replace(/\s+/g, " ").trim();
    if (text !== "") words.push(text);
  };
  while (i < run.length) {
    if (run[i] === "{") {
      push(run.slice(start, i));
      const expression = balanced(run, i);
      const inner = expression.text.slice(1, -1).trim();
      const quoted = /^(["'])([\s\S]*)\1$/.exec(inner);
      if (quoted !== null) {
        const text = quoted[2] ?? "";
        if (text.trim() !== "") literal.push(text.trim());
      } else {
        dynamic += 1;
      }
      i = expression.end;
      start = i;
      continue;
    }
    i += 1;
  }
  push(run.slice(start));
  return { words, literal, dynamic };
}

interface Open {
  readonly row: number;
  readonly tag: string;
  readonly words: readonly string[];
  readonly literal: readonly string[];
  readonly dynamic: number;
  readonly childTags: readonly string[];
}

/** The rows for one `.astro` file: every element in its template, as the rules read it. */
export function astroFacts(file: string): readonly UiElement[] {
  const source = readFileSync(file, "utf8");
  const { frontmatter, body, firstLine } = split(source);
  const consts = new Map<string, string>();
  for (const match of frontmatter.matchAll(STRING_CONST)) {
    const [, name = "", , value = ""] = match;
    if (name !== "" && !value.includes("${")) consts.set(name, value);
  }

  const rows: UiElement[] = [];
  const stack: Open[] = [];
  const lineAt = (offset: number): number => firstLine + body.slice(0, offset).split("\n").length - 1;

  const close = (open: Open): void => {
    const row = rows[open.row];
    if (row === undefined) return;
    rows[open.row] = {
      ...row,
      text: [...open.words, ...open.literal].join(" ").trim(),
      children: open.childTags.length,
      dynamic: open.dynamic,
      iconOnly:
        open.childTags.length > 0 &&
        open.words.length === 0 &&
        open.literal.length === 0 &&
        open.dynamic === 0 &&
        open.childTags.every(isIcon),
    };
  };

  let i = 0;
  while (i < body.length) {
    if (body[i] === "<" && (body[i + 1] === "!" || body[i + 1] === "?")) {
      // a doctype or a processing instruction: markup, not an element
      const end = body.indexOf(">", i);
      i = end === -1 ? body.length : end + 1;
      continue;
    }
    if (body[i] === "<" && body[i + 1] === ">") {
      // a fragment: `<>` and `</>`
      if (body[i + 2] === "/") {
        const open = stack.pop();
        if (open !== undefined) close(open);
        i += 3;
      } else {
        i += 2;
      }
      continue;
    }
    if (body.startsWith("<!--", i)) {
      const end = body.indexOf("-->", i + 4);
      i = end === -1 ? body.length : end + 3;
      continue;
    }
    if (body[i] === "<" && /[A-Za-z]/.test(body[i + 1] ?? "")) {
      const scan = scanTag(body, i);
      if (scan === undefined) {
        i += 1;
        continue;
      }
      const tag = scan.tag.toLowerCase();
      if (tag === "script" || tag === "style") {
        const closing = body.indexOf(`</${tag}`, scan.end);
        i = closing === -1 ? body.length : body.indexOf(">", closing) + 1 || body.length;
        continue;
      }
      const parent = stack[stack.length - 1];
      const attrs: Record<string, string | true> = {};
      let cls = "";
      for (const attr of scan.attrs) {
        if (attr.name === "{...}") {
          attrs["{...}"] = attr.value;
          continue;
        }
        if (attr.name === "class" || attr.name === "class:list") {
          const found = classesOf(attr.value, consts);
          if (found !== "") cls = cls === "" ? found : `${cls} ${found}`;
        }
        attrs[attr.name] = attr.value;
      }
      const original = scan.tag;
      const index = rows.length;
      rows.push({
        file,
        line: lineAt(i),
        tag,
        attrs,
        class: cls,
        text: "",
        iconOnly: false,
        children: 0,
        dynamic: 0,
        ancestors: stack.map((open) => open.tag.toLowerCase()).reverse(),
        index,
        parent: parent === undefined ? -1 : parent.row,
      });
      const grand = stack[stack.length - 1];
      if (grand !== undefined) stack[stack.length - 1] = { ...grand, childTags: [...grand.childTags, original] };
      if (!scan.selfClosing && !VOID.has(tag))
        stack.push({ row: index, tag, words: [], literal: [], dynamic: 0, childTags: [] });
      i = scan.end;
      continue;
    }
    if (body[i] === "<" && body[i + 1] === "/") {
      const end = body.indexOf(">", i);
      const open = stack.pop();
      if (open !== undefined) close(open);
      i = end === -1 ? body.length : end + 1;
      continue;
    }
    const next = body.indexOf("<", i);
    const run = body.slice(i, next === -1 ? body.length : next);
    const open = stack[stack.length - 1];
    if (open !== undefined && run.trim() !== "") {
      const text = textOf(run);
      stack[stack.length - 1] = {
        ...open,
        words: [...open.words, ...text.words],
        literal: [...open.literal, ...text.literal],
        dynamic: open.dynamic + text.dynamic,
      };
    }
    // A `<` that opened neither an element nor a close is text; advancing is what stops the walk from stalling on it.
    i = next === -1 ? body.length : next === i ? i + 1 : next;
  }
  for (const open of stack.reverse()) close(open);
  return rows;
}
