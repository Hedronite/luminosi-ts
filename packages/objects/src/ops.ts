// The geometry operations of ObjectSpec version 2, in a module of their own: a spec that uses none never loads them.
// `createObjectFromSpec` takes them as `{ ops: specOps }`; the descriptors load them when a spec needs them.
import {
  BufferGeometry,
  CatmullRomCurve3,
  Curve,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { SpecOps } from "./fromSpec.js";
import { simplexGlyphs } from "./generated/glyphs.js";
import { simplexMaxima } from "./generated/glyphMaxima.js";
import { pathSteps, type ObjectPath, type ObjectShape } from "./spec.js";

/**
 * A polyline, sampled by edge rather than by length: `n` samples per edge land on every vertex, so its corners stay sharp. A
 * tangent taken at a corner is the bisector of the two edges, so a profile carried round it is mitred.
 */
class Polyline extends Curve<Vector3> {
  readonly #points: readonly Vector3[];

  constructor(points: readonly Vector3[]) {
    super();
    this.#points = points;
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    const edges = this.#points.length - 1;
    const at = Math.min(Math.max(t, 0), 1) * edges;
    const edge = Math.min(Math.floor(at), edges - 1);
    const from = this.#points[edge];
    const to = this.#points[edge + 1];
    if (from === undefined || to === undefined) throw new RangeError("a polyline needs two points");
    return target.lerpVectors(from, to, at - edge);
  }

  /** Parameter and arc length agree by definition here: `getPointAt` samples by edge too. */
  override getUtoTmapping(u: number): number {
    return u;
  }
}

/** The curve a path names; a closed polyline runs back to its first point. */
function curveOf(path: ObjectPath): Curve<Vector3> {
  const points = path.points.map(([x, y, z]) => new Vector3(x, y, z));
  if (path.kind === "catmull-rom") return new CatmullRomCurve3(points, path.closed, "catmullrom", path.tension);
  const [first] = points;
  return new Polyline(path.closed && first !== undefined ? [...points, first] : points);
}

const flat = (points: readonly (readonly [number, number])[]): Vector2[] => points.map(([x, y]) => new Vector2(x, y));

/** Glyph units from the top of a capital to the baseline: what `size` is. The baseline is at y = 9, y running down. */
const CAP_HEIGHT = 21;
const BASELINE = 9;

/** A glyph's left and right bearing and its strokes, in glyph units, from its pairs (offsets from "R"; " R" lifts the pen). */
export function decodeGlyph(body: string): {
  readonly left: number;
  readonly right: number;
  readonly strokes: readonly (readonly (readonly [number, number])[])[];
} {
  const strokes: [number, number][][] = [];
  let current: [number, number][] = [];
  for (let at = 2; at < body.length; at += 2) {
    if (body.slice(at, at + 2) === " R") {
      if (current.length > 0) strokes.push(current);
      current = [];
    } else current.push([body.charCodeAt(at) - 82, body.charCodeAt(at + 1) - 82]);
  }
  if (current.length > 0) strokes.push(current);
  return { left: body.charCodeAt(0) - 82, right: body.charCodeAt(1) - 82, strokes };
}

/** Whether the stroke turns at `b`, coming from `a` and going to `c`, by more than the sharp-turn angle: a round join goes there. */
const sharp = (a: Vector3, b: Vector3, c: Vector3): boolean =>
  new Vector3().subVectors(b, a).angleTo(new Vector3().subVectors(c, b)) >
  (simplexMaxima.sharpTurnDegrees * Math.PI) / 180;

/** Geometries end to end as one, non-indexed, position and normal only; the pieces are freed. */
function concat(pieces: readonly BufferGeometry[]): BufferGeometry {
  const flat = pieces.map((piece) => (piece.index === null ? piece : piece.toNonIndexed()));
  const merged = new BufferGeometry();
  for (const name of ["position", "normal"] as const) {
    const arrays = flat.map((piece) => piece.getAttribute(name).array);
    const data = new Float32Array(arrays.reduce((total, array) => total + array.length, 0));
    let offset = 0;
    for (const array of arrays) {
      data.set(array, offset);
      offset += array.length;
    }
    merged.setAttribute(name, new Float32BufferAttribute(data, 3));
  }
  for (const piece of new Set([...pieces, ...flat])) piece.dispose();
  return merged;
}

/** A line of text in the stroke font: a tube along each stroke, round at its ends and at its sharp turns. */
function text(shape: Extract<ObjectShape, { readonly type: "text" }>): BufferGeometry {
  const spacing = shape.spacing * CAP_HEIGHT;
  // The schema lets through printable ASCII only, so each UTF-16 unit is one character with a glyph.
  const glyphs = Array.from({ length: shape.text.length }, (_, i) => {
    const body = simplexGlyphs[shape.text.charCodeAt(i) - 32];
    if (body === undefined) throw new RangeError(`no glyph for ${JSON.stringify(shape.text[i])}`);
    return decodeGlyph(body);
  });
  const width = glyphs.reduce((total, glyph) => total + glyph.right - glyph.left, 0) + spacing * (glyphs.length - 1);
  // A `maxWidth` scales the whole line down until its stroke centres fit it, never up: a short word keeps its size.
  const drawn = shape.maxWidth === undefined ? shape.size : Math.min(shape.size, (shape.maxWidth * CAP_HEIGHT) / width);
  const scale = drawn / CAP_HEIGHT;
  const radius = shape.radius ?? drawn / 20;
  const radial = shape.radialSegments;
  const cap = new SphereGeometry(radius, radial, Math.max(2, Math.ceil(radial / 2)));
  let pen = shape.align === "left" ? 0 : shape.align === "center" ? -width / 2 : -width;
  const pieces: BufferGeometry[] = [];
  for (const { left, right, strokes } of glyphs) {
    for (const stroke of strokes) {
      const points = stroke.map(([x, y]) => new Vector3((pen + x - left) * scale, (BASELINE - y) * scale, 0));
      const first = points[0];
      const last = points[points.length - 1];
      if (first === undefined || last === undefined) continue;
      pieces.push(new TubeGeometry(new Polyline(points), points.length - 1, radius, radial, false));
      const rounds = [
        first,
        last,
        ...points.filter(
          (point, i) => i > 0 && i < points.length - 1 && sharp(points[i - 1] ?? point, point, points[i + 1] ?? point),
        ),
      ];
      for (const at of rounds) pieces.push(cap.clone().translate(at.x, at.y, at.z));
    }
    pen += right - left + spacing;
  }
  cap.dispose();
  return concat(pieces);
}

/** `extrude`, `sweep`, `tube` and `text`, each a fresh geometry the caller owns. */
export const specOps: SpecOps = {
  extrude: ({ profile, holes, depth, bevel }) => {
    const shape = new Shape(flat(profile));
    shape.holes = holes.map((hole) => new Path(flat(hole)));
    return new ExtrudeGeometry(shape, {
      depth,
      steps: 1,
      bevelEnabled: bevel !== undefined,
      ...(bevel === undefined
        ? {}
        : { bevelThickness: bevel.thickness, bevelSize: bevel.size, bevelSegments: bevel.segments }),
    });
  },
  sweep: ({ profile, path }): BufferGeometry =>
    new ExtrudeGeometry(new Shape(flat(profile)), {
      steps: pathSteps(path),
      extrudePath: curveOf(path),
      bevelEnabled: false,
    }),
  tube: ({ path, radius, radialSegments }) =>
    new TubeGeometry(curveOf(path), pathSteps(path), radius, radialSegments, path.closed),
  text,
};
