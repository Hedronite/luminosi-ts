// The geometry operations of ObjectSpec version 2, in a module of their own: a spec that uses none never loads them.
// `createObjectFromSpec` takes them as `{ ops: specOps }`; the descriptors load them when a spec needs them.
import { CatmullRomCurve3, Curve, ExtrudeGeometry, Path, Shape, TubeGeometry, Vector2, Vector3, type BufferGeometry } from "three";
import type { SpecOps } from "./fromSpec.js";
import { pathSteps, type ObjectPath } from "./spec.js";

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

/** `extrude`, `sweep` and `tube`, each a fresh geometry the caller owns. */
export const specOps: SpecOps = {
  extrude: ({ profile, holes, depth, bevel }) => {
    const shape = new Shape(flat(profile));
    shape.holes = holes.map((hole) => new Path(flat(hole)));
    return new ExtrudeGeometry(shape, {
      depth,
      steps: 1,
      bevelEnabled: bevel !== undefined,
      ...(bevel === undefined ? {} : { bevelThickness: bevel.thickness, bevelSize: bevel.size, bevelSegments: bevel.segments }),
    });
  },
  sweep: ({ profile, path }): BufferGeometry => new ExtrudeGeometry(new Shape(flat(profile)), { steps: pathSteps(path), extrudePath: curveOf(path), bevelEnabled: false }),
  tube: ({ path, radius, radialSegments }) => new TubeGeometry(curveOf(path), pathSteps(path), radius, radialSegments, path.closed),
};
