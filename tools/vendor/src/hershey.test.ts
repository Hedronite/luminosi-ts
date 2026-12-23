// The Hershey glyph data: the pinned rowmans.jhf read through the resolver, its records mapped to ASCII 32 to 126, and the
// generated modules exactly what the generator makes of it. The oracle for the mapping is the Hershey numbers of known glyphs.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { simplexGlyphs as generated } from "../../../packages/objects/src/generated/glyphs.js";
import { simplexMaxima } from "../../../packages/objects/src/generated/glyphMaxima.js";
import { hersheyModules, maximaOf, parseJhf, simplexGlyphs, strokesOf } from "./hershey.js";
import { resolveVendor } from "./resolve.js";

const root = resolve(import.meta.dirname, "../../..");
const found = resolveVendor("hershey-fonts", { vendorDir: join(root, "assets/vendor"), env: process.env });
if (!found.ok) throw new Error(found.error);
const raw = readFileSync(join(found.dir, "hershey-fonts/rowmans.jhf"), "utf8");
const glyphs = simplexGlyphs(raw);
const at = (char: string) => glyphs[char.charCodeAt(0) - 32];

describe("Hershey Roman Simplex", () => {
  it("has 96 records, the first 95 for ASCII 32 to 126 and Hershey 718 at DEL", () => {
    const records = parseJhf(raw);
    expect(records).toHaveLength(96);
    expect(records[95]?.number).toBe(718);
    expect(glyphs).toHaveLength(95);
  });

  it("maps known glyphs to their characters: space, digits, capitals, small letters and the tilde", () => {
    expect(at(" ")).toEqual({ number: 699, body: "JZ" });
    expect(at("0")?.number).toBe(700);
    expect(at("9")?.number).toBe(709);
    expect(at("A")).toEqual({ number: 501, body: "I[RFJ[ RRFZ[ RMTWT" });
    expect(at("Z")?.number).toBe(526);
    expect(at("a")?.number).toBe(601);
    expect(at("z")?.number).toBe(626);
    expect(at("~")).toEqual({ number: 2246, body: "F^IUISJPLONOPPTSVTXTZS[Q RISJQLPNPPQTTVUXUZT[Q[O" });
    expect(strokesOf(at("A")?.body ?? "")).toEqual([
      [
        [0, -12],
        [-8, 9],
      ],
      [
        [0, -12],
        [8, 9],
      ],
      [
        [-5, 2],
        [5, 2],
      ],
    ]);
  });

  it("is what the generated modules hold, glyph for glyph, with the maxima of those glyphs", () => {
    expect(generated).toEqual(glyphs.map(({ body }) => body));
    expect(simplexMaxima).toEqual({ ...maximaOf(glyphs), sharpTurnDegrees: 60 });
  });

  it("carries the notice's two acknowledgements in both generated modules", () => {
    for (const content of hersheyModules(found.dir, root).values()) {
      expect(content).toContain(
        "The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards.",
      );
      expect(content).toContain(
        "The format of the Font data in this distribution was originally created by James Hurt, Cognition, Inc.,",
      );
    }
  });

  it("refuses a file that is not the one pinned: a record short of its pairs, or a glyph missing", () => {
    const lines = raw.split("\n");
    expect(() => parseJhf(lines.map((line, i) => (i === 33 ? line.slice(0, -2) : line)).join("\n"))).toThrow(
      /holds|ends before/,
    );
    expect(() => simplexGlyphs(lines.filter((_, i) => i !== 40).join("\n"))).toThrow(/expected 95 glyphs/);
  });
});
