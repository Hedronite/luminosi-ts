// A reader of deploy/Caddyfile for the directives it uses, and no others: a directive this does not model is an error, so
// an edit that changes how Caddy answers cannot pass unread. The real server is held to the same table in the container
// lane (e2e/hosting.spec.ts).
import { pathOf, type Answer } from "./response.js";

interface Node {
  readonly words: readonly string[];
  readonly block?: readonly Node[];
}

function tokens(line: string): readonly string[] {
  const found = line.match(/"(?:[^"\\]|\\.)*"|#.*$|[^\s"#][^\s]*/g) ?? [];
  return found
    .filter((token) => !token.startsWith("#"))
    .map((token) => (token.startsWith('"') ? token.slice(1, -1) : token));
}

function parse(text: string): readonly Node[] {
  const lines = text.split("\n").map(tokens);
  let at = 0;
  const block = (depth: number): readonly Node[] => {
    const nodes: Node[] = [];
    while (at < lines.length) {
      const words = lines[at] ?? [];
      at += 1;
      if (words.length === 0) continue;
      if (words.length === 1 && words[0] === "}") {
        if (depth === 0) throw new Error("Caddyfile: a } with no block");
        return nodes;
      }
      if (words.at(-1) === "{") nodes.push({ words: words.slice(0, -1), block: block(depth + 1) });
      else nodes.push({ words });
    }
    if (depth !== 0) throw new Error("Caddyfile: a block is not closed");
    return nodes;
  };
  return block(0);
}

const unmodelled = (node: Node): never => {
  throw new Error(
    `Caddyfile: not modelled: ${node.words.join(" ") || "{…}"}. Teach tools/release/src/deploy/caddy.ts what it does before using it.`,
  );
};

/** Caddy's `path` matcher: exact, or with `*` as a prefix, suffix or substring; a `*` elsewhere does not cross a `/`. */
export function caddyPathMatches(pattern: string, path: string): boolean {
  const [p, s] = [pattern.toLowerCase(), path.toLowerCase()];
  const stars = p.split("*").length - 1;
  if (p === "*") return true;
  if (stars === 0) return p === s;
  if (stars === 1 && p.endsWith("*")) return s.startsWith(p.slice(0, -1));
  if (stars === 1 && p.startsWith("*")) return s.endsWith(p.slice(1));
  if (stars === 2 && p.startsWith("*") && p.endsWith("*")) return s.includes(p.slice(1, -1));
  const body = p
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
  return new RegExp(`^${body}$`).test(s);
}

type Matcher = readonly string[] | undefined;
interface Header {
  readonly matcher: Matcher;
  readonly name: string;
  readonly value: string;
  /** Set with the response rather than at once, so an error response goes out without it. */
  readonly deferred: boolean;
}
interface Handle {
  readonly matcher: Matcher;
  readonly tryFiles: boolean;
}
export interface CaddySite {
  readonly root: string;
  readonly headers: readonly Header[];
  readonly handles: readonly Handle[];
  /** What `handle_errors 404 405` sets on an error response, over what was already there. */
  readonly notFound: readonly Header[];
  /** `header -Server` inside `handle_errors`: an error response carries no Server, whatever the process sends. */
  readonly stripsServer: boolean;
}

const removes = (words: readonly string[]): boolean => words.length === 1 && words[0] === "-Server";

/** `header NAME VALUE`, or `-NAME` to remove one. Only `Server` is removed here, and Server is not compared. */
function headerPair(node: Node, words: readonly string[], matcher: Matcher, deferred: boolean): readonly Header[] {
  if (removes(words)) return [];
  const [name, value] = words;
  if (words.length !== 2 || name === undefined || value === undefined || /^[-+?>]/.test(name)) return unmodelled(node);
  return [{ matcher, name: name.toLowerCase(), value, deferred }];
}

/** `file_server` alone, or `try_files {path} /index.html` then it. */
function handleBody(node: Node, children: readonly Node[]): boolean {
  const [first, second, ...rest] = children;
  const fileServer = (one: Node | undefined): boolean =>
    one?.words.join(" ") === "file_server" && one.block === undefined;
  if (rest.length === 0 && second === undefined && fileServer(first)) return false;
  if (rest.length === 0 && first?.words.join(" ") === "try_files {path} /index.html" && fileServer(second)) return true;
  return unmodelled(node);
}

/** The sites of a Caddyfile, by their address. */
export function readCaddyfile(text: string): ReadonlyMap<string, CaddySite> {
  const nodes = parse(text);
  const snippets = new Map<string, readonly Node[]>();
  const sites = new Map<string, CaddySite>();
  for (const node of nodes) {
    const [first = ""] = node.words;
    if (node.words.length === 0 && node.block !== undefined) {
      for (const option of node.block)
        if (!["admin off", "auto_https off"].includes(option.words.join(" "))) unmodelled(option);
    } else if (/^\(.+\)$/.test(first) && node.block !== undefined) {
      snippets.set(first.slice(1, -1), node.block);
    } else if (/^:\d+$/.test(first) && node.words.length === 1 && node.block !== undefined) {
      sites.set(first, readSite(node.block, snippets));
    } else unmodelled(node);
  }
  return sites;
}

function readSite(directives: readonly Node[], snippets: ReadonlyMap<string, readonly Node[]>): CaddySite {
  let root = "";
  const headers: Header[] = [];
  const handles: Handle[] = [];
  const notFound: Header[] = [];
  let stripsServer = false;
  const matchers = new Map<string, readonly string[]>();
  let fallback: Handle | undefined;
  const matcherOf = (node: Node, word: string): Matcher => {
    if (word.startsWith("/")) return [word];
    const named = matchers.get(word);
    return named ?? unmodelled(node);
  };
  const read = (node: Node): void => {
    const [name = "", ...args] = node.words;
    if (name === "root" && args.length === 2 && args[0] === "*" && node.block === undefined) root = args[1] ?? "";
    else if (name === "import" && args.length === 1 && node.block === undefined) {
      const snippet = snippets.get(args[0] ?? "");
      if (snippet === undefined) unmodelled(node);
      else for (const one of snippet) read(one);
    } else if (name === "encode" && node.block === undefined && args.every((one) => one === "gzip" || one === "zstd")) {
      return;
    } else if (name.startsWith("@") && args[0] === "path" && args.length > 1 && node.block === undefined) {
      matchers.set(name, args.slice(1));
    } else if (name === "header" && node.block !== undefined && args.length === 0) {
      // Caddy applies a `header` directive that removes something late, the whole of it, and an error response never
      // gets it: the headers it sets are missing from every 404.
      const deferred = node.block.some((line) => removes(line.words));
      for (const line of node.block) headers.push(...headerPair(line, line.words, undefined, deferred));
    } else if (name === "header" && node.block === undefined) {
      const [first = ""] = args;
      const matched = first.startsWith("@") || first.startsWith("/");
      const pair = matched ? args.slice(1) : args;
      headers.push(...headerPair(node, pair, matched ? matcherOf(node, first) : undefined, removes(pair)));
    } else if (
      name === "handle_errors" &&
      node.block !== undefined &&
      args.length > 0 &&
      args.every((one) => one === "404" || one === "405")
    ) {
      // A 404 and a 405, which is what the two hosts answer an absent file and a method other than GET with. Any other
      // status is not modelled; nor is a line that answers instead of setting a header.
      for (const line of node.block) {
        const [directive, ...pair] = line.words;
        if (directive !== "header" || line.block !== undefined) unmodelled(line);
        if (removes(pair)) {
          stripsServer = true;
          continue;
        }
        if (pair.length !== 2) unmodelled(line);
        notFound.push(...headerPair(line, pair, undefined, false));
      }
    } else if (name === "handle" && node.block !== undefined && args.length <= 1) {
      const [first] = args;
      const handle = {
        matcher: first === undefined ? undefined : matcherOf(node, first),
        tryFiles: handleBody(node, node.block),
      };
      // Caddy tries the handles that name a path before the one that names none; one bare handle, written last.
      if (fallback !== undefined) unmodelled(node);
      if (handle.matcher === undefined) fallback = handle;
      handles.push(handle);
    } else if (name === "file_server" && args.length === 0 && node.block === undefined) {
      handles.push({ matcher: undefined, tryFiles: false });
    } else unmodelled(node);
  };
  for (const node of directives) read(node);
  return { root, headers, handles, notFound, stripsServer };
}

/** What a site answers for a request, given the files under its root (each with a leading `/`). */
export function caddyAnswer(site: CaddySite, request: string, files: ReadonlySet<string>, method = "GET"): Answer {
  const path = pathOf(request);
  const matches = (matcher: Matcher): boolean =>
    matcher === undefined || matcher.some((pattern) => caddyPathMatches(pattern, path));
  // Headers are set on the request as it came, before a rewrite; an error response keeps only those not deferred.
  const headersAt = (status: number): Readonly<Record<string, string>> => {
    const sent = site.headers.filter((header) => matches(header.matcher) && (status < 400 || !header.deferred));
    // The error routes run after, so what they set replaces it, and a 405 is held to the same as the 404.
    const error = status === 404 || status === 405 ? site.notFound : [];
    return Object.fromEntries([...sent, ...error].map((header) => [header.name, header.value]));
  };
  // file_server serves GET and HEAD; any other method is a 405, and the error routes run for it too.
  if (method !== "GET" && method !== "HEAD") return { status: 405, body: "empty", headers: headersAt(405) };
  const handle = site.handles.find((one) => matches(one.matcher));
  if (handle === undefined) throw new Error(`Caddyfile: nothing handles ${path}`);
  const rewritten = handle.tryFiles && !files.has(path) && files.has("/index.html") ? "/index.html" : path;
  const target = rewritten.endsWith("/") ? `${rewritten}index.html` : rewritten;
  if (files.has(target))
    return { status: 200, body: target === "/index.html" ? "index" : "file", file: target, headers: headersAt(200) };
  if ([...files].some((file) => file.startsWith(`${target}/`)))
    throw new Error(`Caddyfile: the redirect Caddy makes for the folder ${path} is not modelled`);
  return { status: 404, body: "empty", headers: headersAt(404) };
}
