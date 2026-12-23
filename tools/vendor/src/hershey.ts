// Hershey Roman Simplex (assets/vendor/hershey-fonts, `rowmans.jhf`) → the glyph data the objects package builds text from.
// `bun run vendor` writes the two modules below and `bun run vendor:check` fails when either is stale against the pinned file.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A turn sharper than this between two segments of a stroke gets a round join. */
const SHARP_TURN_DEGREES = 60;

/** The first and last ASCII codes the font covers, in its records' order. */
const FIRST = 32;
const LAST = 126;

/** One `.jhf` record: its Hershey number and its pairs, bearings first, as the file holds them. */
export interface JhfRecord {
  readonly number: number;
  readonly body: string;
}

/**
 * The records of a `.jhf` file, in order. A record is its number (columns 0 to 4), its pair count (5 to 7) and the pairs; a record
 * longer than a line runs on into the next lines until all its pairs are read.
 */
export function parseJhf(text: string): JhfRecord[] {
  const lines = text.split("\n");
  const records: JhfRecord[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at] ?? "";
    if (line.trim() === "") continue;
    const number = Number(line.slice(0, 5));
    const pairs = Number(line.slice(5, 8));
    if (!Number.isInteger(number) || !Number.isInteger(pairs) || pairs < 1)
      throw new Error(`rowmans.jhf line ${String(at + 1)}: not a glyph record`);
    let body = line.slice(8);
    while (body.length < 2 * pairs) {
      at += 1;
      const next = lines[at];
      if (next === undefined)
        throw new Error(`rowmans.jhf: record ${String(number)} ends before its ${String(pairs)} pairs`);
      body += next;
    }
    if (body.length !== 2 * pairs)
      throw new Error(
        `rowmans.jhf: record ${String(number)} holds ${String(body.length)} characters for ${String(pairs)} pairs`,
      );
    records.push({ number, body });
  }
  return records;
}

type Point = readonly [number, number];

/** A record's strokes: its points after the bearings, as offsets from "R", split where " R" lifts the pen. */
export function strokesOf(body: string): Point[][] {
  const strokes: Point[][] = [];
  let current: Point[] = [];
  for (let at = 2; at < body.length; at += 2) {
    const pair = body.slice(at, at + 2);
    if (pair === " R") {
      if (current.length > 0) strokes.push(current);
      current = [];
    } else current.push([pair.charCodeAt(0) - 82, pair.charCodeAt(1) - 82]);
  }
  if (current.length > 0) strokes.push(current);
  return strokes;
}

const turn = (a: Point, b: Point, c: Point): number => {
  const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
  const [vx, vy] = [c[0] - b[0], c[1] - b[1]];
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
};

/** The 95 glyphs of ASCII 32 to 126, from the file's first 95 records; the 96th (Hershey 718, a ring) stands at DEL and is left out. */
export function simplexGlyphs(text: string): readonly JhfRecord[] {
  const records = parseJhf(text);
  const count = LAST - FIRST + 1;
  if (records.length !== count + 1 || records[count]?.number !== 718)
    throw new Error(
      `rowmans.jhf: expected ${String(count)} glyphs and Hershey 718 at DEL, found ${String(records.length)} records`,
    );
  const glyphs = records.slice(0, count);
  for (const { number, body } of glyphs) {
    for (const stroke of strokesOf(body)) {
      if (stroke.length < 2) throw new Error(`rowmans.jhf: Hershey ${String(number)} has a stroke of one point`);
      if (stroke.some((point, i) => i > 0 && point[0] === stroke[i - 1]?.[0] && point[1] === stroke[i - 1]?.[1]))
        throw new Error(`rowmans.jhf: Hershey ${String(number)} repeats a point`);
    }
  }
  return glyphs;
}

/** What text's triangle bound is built from: the most strokes, segments and sharp turns any one glyph has. */
export function maximaOf(glyphs: readonly JhfRecord[]): {
  readonly strokes: number;
  readonly segments: number;
  readonly joins: number;
} {
  const per = glyphs.map(({ body }) => {
    const strokes = strokesOf(body);
    const joins = strokes.reduce(
      (total, stroke) =>
        total +
        stroke
          .slice(1, -1)
          .filter((point, i) => turn(stroke[i] ?? point, point, stroke[i + 2] ?? point) > SHARP_TURN_DEGREES).length,
      0,
    );
    return {
      strokes: strokes.length,
      segments: strokes.reduce((total, stroke) => total + stroke.length - 1, 0),
      joins,
    };
  });
  return {
    strokes: Math.max(...per.map((g) => g.strokes)),
    segments: Math.max(...per.map((g) => g.segments)),
    joins: Math.max(...per.map((g) => g.joins)),
  };
}

/** The acknowledgements the Hershey Fonts use notice asks to travel with the font data, verbatim. */
const ACKNOWLEDGEMENTS = [
  "// - The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards.",
  "// - The format of the Font data in this distribution was originally created by James Hurt, Cognition, Inc.,",
  "//   900 Technology Park Drive, Billerica, MA 01821 (mit-eddie!ci-dandelion!hurt).",
];

const header = (what: string): string[] => [
  `// Generated by tools/vendor from assets/vendor/hershey-fonts (rowmans.jhf, Hershey Roman Simplex). Do not edit; run \`bun run vendor\`.`,
  `// ${what}`,
  "//",
  "// The Hershey Fonts use notice (assets/vendor/hershey-fonts/CREDIT.md) asks that these acknowledgements travel with the font data:",
  ...ACKNOWLEDGEMENTS,
  "",
];

/** The two generated modules, by path under the repository root: the glyphs (loaded with the geometry operations) and the maxima (read by the schema). */
export function hersheyModules(rawDir: string, root: string): ReadonlyMap<string, string> {
  const glyphs = simplexGlyphs(readFileSync(join(rawDir, "hershey-fonts/rowmans.jhf"), "utf8"));
  const { strokes, segments, joins } = maximaOf(glyphs);
  const data = [
    ...header("The glyph data the text shape is drawn from."),
    "/**",
    ` * Hershey Roman Simplex, ASCII ${String(FIRST)} to ${String(LAST)} in order: the glyph for a character is at its code minus ${String(FIRST)}. Each is`,
    ' * character pairs, each pair an x and a y as offsets from "R" (82), y down: first the left and right bearing, then the points,',
    ' * with " R" where the pen lifts between strokes.',
    " */",
    "export const simplexGlyphs: readonly string[] = [",
    ...glyphs.map(
      ({ number, body }, i) =>
        `  ${JSON.stringify(body)}, // ${JSON.stringify(String.fromCharCode(FIRST + i))} Hershey ${String(number)}`,
    ),
    "];",
    "",
  ].join("\n");
  const maxima = [
    ...header("What the schema bounds text by, without loading the glyphs."),
    `/** The most any one glyph has of strokes, segments and turns sharper than ${String(SHARP_TURN_DEGREES)} degrees (each of those gets a round join). */`,
    `export const simplexMaxima = { strokes: ${String(strokes)}, segments: ${String(segments)}, joins: ${String(joins)}, sharpTurnDegrees: ${String(SHARP_TURN_DEGREES)} } as const;`,
    "",
  ].join("\n");
  return new Map([
    [join(root, "packages/objects/src/generated/glyphs.ts"), data],
    [join(root, "packages/objects/src/generated/glyphMaxima.ts"), maxima],
  ]);
}
