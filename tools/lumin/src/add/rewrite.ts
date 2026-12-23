import { posix, relative } from "node:path";

export function rewriteFileImports(
  source: string,
  fromOut: string,
  mapping: ReadonlyMap<string, string>,
  resolveSpec: (spec: string, fromRepo: string) => string | undefined,
  fromRepo: string,
): string {
  const replaceIn = (text: string) =>
    text.replace(
      /((?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+["'])([^"']+)(["'])/g,
      (_, pre: string, spec: string, post: string) =>
        pre + rewriteSpec(spec, fromOut, mapping, resolveSpec, fromRepo) + post,
    );
  let out = replaceIn(source);
  out = out.replace(
    /(export\s+(?:type\s+)?(?:\{[^}]*\}|\*)\s+from\s+["'])([^"']+)(["'])/g,
    (_, pre: string, spec: string, post: string) =>
      pre + rewriteSpec(spec, fromOut, mapping, resolveSpec, fromRepo) + post,
  );
  out = out.replace(
    /(import\s*\(\s*["'])([^"']+)(["']\s*\))/g,
    (_, pre: string, spec: string, post: string) =>
      pre + rewriteSpec(spec, fromOut, mapping, resolveSpec, fromRepo) + post,
  );
  return out;
}

function rewriteSpec(
  spec: string,
  fromOut: string,
  mapping: ReadonlyMap<string, string>,
  resolveSpec: (spec: string, fromRepo: string) => string | undefined,
  fromRepo: string,
): string {
  if (spec.startsWith("@hedronite/")) {
    const targetRepo = resolveSpec(spec, fromRepo);
    if (targetRepo === undefined) throw new Error(`unresolved workspace import ${spec}`);
    const targetOut = mapping.get(targetRepo);
    if (targetOut === undefined) throw new Error(`missing output mapping for ${targetRepo}`);
    return toRelative(fromOut, targetOut);
  }
  if (spec.startsWith(".")) {
    const targetRepo = resolveSpec(spec, fromRepo);
    if (targetRepo === undefined) throw new Error(`unresolved relative import ${spec} in ${fromRepo}`);
    const targetOut = mapping.get(targetRepo);
    if (targetOut === undefined) throw new Error(`missing output mapping for ${targetRepo}`);
    return toRelative(fromOut, targetOut);
  }
  if (spec.includes("workspace:")) throw new Error(`workspace import in consumer code: ${spec}`);
  return spec;
}

function toRelative(fromOut: string, toOut: string): string {
  const rel = relative(posix.dirname(fromOut), toOut).replace(/\\/g, "/");
  if (rel === "") return "./" + posix.basename(toOut).replace(/\.tsx?$/, ".js");
  const withDot = rel.startsWith(".") ? rel : `./${rel}`;
  return withDot.replace(/\.tsx?$/, ".js");
}
