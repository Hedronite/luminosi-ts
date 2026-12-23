// A small reader for the license expressions the packages carry. It knows only the ids below, so a new license is a
// deliberate change here and a mistyped one fails.

const knownLicenses: ReadonlySet<string> = new Set([
  "MIT",
  "Apache-2.0",
  "ISC",
  "CC-BY-4.0",
  "LicenseRef-HersheyFonts",
]);

/** The parts joined by AND, each as text (`MIT`, or `(MIT OR Apache-2.0)` as `Apache-2.0 OR MIT`), sorted and without repeats. */
export type Terms = readonly string[];

/** The AND terms of an expression, or undefined when it is not one: unknown ids, bad syntax, or an OR left outside brackets beside an AND. */
export function licenseTerms(expression: string): Terms | undefined {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const take = (token: string): boolean => {
    if (tokens[at] !== token) return false;
    at += 1;
    return true;
  };
  const id = (): string | undefined => {
    const token = tokens[at];
    if (token === undefined || !knownLicenses.has(token)) return undefined;
    at += 1;
    return token;
  };
  /** `a OR b OR …` of plain ids, as one term. */
  const choice = (): string | undefined => {
    const options: string[] = [];
    do {
      const next = id();
      if (next === undefined) return undefined;
      options.push(next);
    } while (take("OR"));
    return [...options].sort().join(" OR ");
  };
  const atom = (): string | undefined => {
    if (!take("(")) return id();
    const inner = choice();
    return inner !== undefined && take(")") ? inner : undefined;
  };
  // A whole expression is either a bare choice (`MIT OR Apache-2.0`) or atoms joined by AND.
  const bare = choice();
  if (bare !== undefined && at === tokens.length) return [bare];
  at = 0;
  const terms = new Set<string>();
  do {
    const next = atom();
    if (next === undefined) return undefined;
    terms.add(next);
  } while (take("AND"));
  return at === tokens.length && tokens.length > 0 ? [...terms].sort() : undefined;
}
