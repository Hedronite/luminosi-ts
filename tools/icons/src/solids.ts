// The repo's own solids as dimetric icons: every primitive in `packages/primitives` projected with one fixed camera,
// shaded by face opacity, and drawn as one outline plus the visible creases. No colours: the fills are `currentColor` at
// three opacities and the stroke is `currentColor`, so an icon takes the text colour wherever it is placed.
//
// Determinism is part of the contract, not a happy accident: the view uses only exact rational Pythagorean sine/cosine pairs in `rotate()` (no libm yaw/pitch), the crease cosine is a literal, every vertex is
// snapped to a 1e-9 grid before it is projected so a last-ulp difference in a platform's libm cannot survive, and every
// printed number goes through one integer step with `-0` canonicalised. Two hosts produce the same bytes (proved by
// generating in a Linux container and on macOS and comparing).
import { primitive, primitiveIds, primitiveInfo, type PrimitiveId } from "../../../packages/primitives/src/index.ts";
import type { PackIcon, PackPath } from "../../../packages/icons/src/pack.js";

type Vec = readonly [number, number, number];

const VIEW_BOX = "0 0 64 64";
const CENTRE = 32;
const RADIUS = 24;
const STROKE = "1.5";
/** Hundredths of a grid unit: the printed precision, and the integer step every coordinate goes through. */
const STEP = 100;
/** Two visible faces meeting at a shallower angle than this read as one surface, so the edge between them is not drawn. */
const CREASE = 0.9063077870366499; // cos 25°, a literal: a libm call here would be the one non-portable number left
/** A face whose normal is this close to the view plane is edge-on: it has no projected area and no side of the line of sight. */
const EDGE_ON = 1e-9;
/** A face smaller than this many grid units² is under a pixel at 16 px and would only add noise to the path. */
const MIN_FACE_AREA = 0.6;
/** Dimetric view: asymmetric rational Pythagorean yaw and pitch (zero libm trig in `rotate`). */
const VIEW_YAW_C = 4 / 5;
const VIEW_YAW_S = -3 / 5;
const VIEW_PITCH_C = 12 / 13;
const VIEW_PITCH_S = 5 / 13;
const STEP_TOP = "0.26";
const STEP_SIDE = "0.18";
const STEP_UNDER = "0.1";
/** Vertices are snapped to this many decimals before projection, so a last-ulp flip in a primitive cannot reach the output. */
const SNAP = 1e9;

const snapped = (value: number): number => {
  const scaled = Math.round(value * SNAP);
  return scaled === 0 ? 0 : scaled / SNAP;
};
/** One printed number: integer hundredths, `-0` folded to `0`, and no trailing zeros. */
const number = (value: number): string => {
  const hundredths = Math.round(value * STEP);
  return String(hundredths === 0 ? 0 : hundredths / STEP);
};
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (v: Vec): number => Math.sqrt(dot(v, v));

/** View rotation: yaw about y, then pitch about x, with rational trig constants only. */
export function viewRotate([x, y, z]: Vec): Vec {
  const x1 = x * VIEW_YAW_C + z * VIEW_YAW_S;
  const z1 = -x * VIEW_YAW_S + z * VIEW_YAW_C;
  return [x1, y * VIEW_PITCH_C - z1 * VIEW_PITCH_S, y * VIEW_PITCH_S + z1 * VIEW_PITCH_C];
}

const rotate = viewRotate;

/** A face's index loop starting at its lowest vertex: the same polygon, whichever vertex a primitive happens to start at. */
function canonicalLoop(loop: readonly number[]): readonly number[] {
  let at = 0;
  loop.forEach((vertex, i) => {
    if (vertex < (loop[at] ?? vertex)) at = i;
  });
  return [...loop.slice(at), ...loop.slice(0, at)];
}

/** A face's outward normal, by Newell's method so that non-planar quads still give a stable answer. */
function normal(vertices: readonly Vec[], face: readonly number[]): Vec {
  let x = 0;
  let y = 0;
  let z = 0;
  face.forEach((index, i) => {
    const a = vertices[index] ?? [0, 0, 0];
    const b = vertices[face[(i + 1) % face.length] ?? 0] ?? [0, 0, 0];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const n: Vec = [x, y, z];
  const len = length(n);
  return len === 0 ? [0, 0, 0] : [n[0] / len, n[1] / len, n[2] / len];
}

/** How much of the light a face catches, by how far its normal points up: three steps, never a colour. */
function opacityOf(upward: number): string {
  if (upward > 0.55) return STEP_TOP;
  if (upward > 0.1) return STEP_SIDE;
  return STEP_UNDER;
}

interface Face {
  readonly index: number;
  readonly loop: readonly number[];
  readonly visible: boolean;
  readonly normal: Vec;
  readonly centroid: Vec;
}

/** The icon for one primitive id, built from its vertices and faces. */
export function solidIcon(id: PrimitiveId): PackIcon {
  return solidIconFrom(id, primitive(id));
}

/** The same renderer over a supplied polyhedron, so a test can hand it the same solid with its loops rotated. */
export function solidIconFrom(
  id: PrimitiveId,
  polyhedron: { readonly vertices: readonly Vec[]; readonly faces: readonly (readonly number[])[] },
): PackIcon {
  const { vertices, faces } = polyhedron;
  const source = vertices.map((v): Vec => [snapped(v[0]), snapped(v[1]), snapped(v[2])]);
  const rotated = source.map(rotate);
  const projected = rotated.map((v): readonly [number, number] => [snapped(v[0]), snapped(-v[1])]);
  const extent = Math.max(...projected.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)]), Number.EPSILON);
  const scale = RADIUS / extent;
  const point = (index: number): readonly [number, number] => {
    const [x, y] = projected[index] ?? [0, 0];
    return [CENTRE + x * scale, CENTRE + y * scale];
  };

  const built: readonly Face[] = faces.map((face, index) => {
    const loop = canonicalLoop(face);
    // The normal is a sum over the loop in its own order, so it is taken from the loop the path is drawn from: a face
    // that is edge-on under the view then reads the same whichever vertex its primitive starts at.
    const n = normal(rotated, loop);
    const centre = loop.reduce<Vec>((sum, vertex) => add(sum, rotated[vertex] ?? [0, 0, 0]), [0, 0, 0]);
    const count = Math.max(loop.length, 1);
    return {
      index,
      loop,
      // |n_z| under the epsilon is edge-on: zero projected area, and no side of the line of sight to be on.
      visible: n[2] > EDGE_ON,
      normal: n,
      centroid: [centre[0] / count, centre[1] / count, centre[2] / count],
    };
  });

  /** The projected area of a face, in grid units². */
  const area = (loop: readonly number[]): number => {
    let total = 0;
    for (let i = 0; i < loop.length; i += 1) {
      const [ax, ay] = point(loop[i] ?? 0);
      const [bx, by] = point(loop[(i + 1) % loop.length] ?? 0);
      total += ax * by - bx * ay;
    }
    return Math.abs(total) / 2;
  };

  const shaded = built
    .filter((face) => face.visible && area(face.loop) >= MIN_FACE_AREA)
    .sort((a, b) => {
      const [ax, ay] = a.centroid;
      const [bx, by] = b.centroid;
      return ax - bx || ay - by || a.index - b.index;
    });

  const facePaths: PackPath[] = shaded.map((face) => ({
    d: `${face.loop
      .map((vertex, i) => {
        const [x, y] = point(vertex);
        return `${i === 0 ? "M" : "L"}${number(x)} ${number(y)}`;
      })
      .join("")}Z`,
    fill: "currentColor",
    fillOpacity: opacityOf(face.normal[1]),
  }));

  // Every edge once, by its sorted vertex pair, with the faces that share it.
  const shared = new Map<string, { readonly a: number; readonly b: number; readonly faces: number[] }>();
  built.forEach((face) => {
    face.loop.forEach((vertex, i) => {
      const other = face.loop[(i + 1) % face.loop.length] ?? 0;
      const a = Math.min(vertex, other);
      const b = Math.max(vertex, other);
      const key = `${String(a)}-${String(b)}`;
      const found = shared.get(key);
      if (found === undefined) shared.set(key, { a, b, faces: [face.index] });
      else found.faces.push(face.index);
    });
  });

  const segments = [...shared.values()]
    .filter(({ faces: touching }) => {
      const visible = touching.filter((index) => built[index]?.visible === true);
      if (visible.length === 0) return false;
      // A silhouette edge has one visible face; an interior edge is drawn only when the two faces meet at a crease.
      if (visible.length === 1) return true;
      const one = built[visible[0] ?? 0]?.normal ?? [0, 0, 1];
      const two = built[visible[1] ?? 0]?.normal ?? [0, 0, 1];
      return dot(one, two) < CREASE;
    })
    .map(({ a, b }) => {
      const [ax, ay] = point(a);
      const [bx, by] = point(b);
      return {
        key: `${number(ax)} ${number(ay)} ${number(bx)} ${number(by)}`,
        d: `M${number(ax)} ${number(ay)}L${number(bx)} ${number(by)}`,
      };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  // One path per shading step: the same polygons, the same fills, three elements instead of one per face.
  const byStep = new Map<string, string[]>();
  for (const path of facePaths) {
    const step = path.fillOpacity ?? "";
    const list = byStep.get(step) ?? [];
    list.push(path.d);
    byStep.set(step, list);
  }
  const filled: PackPath[] = [...byStep.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([step, shapes]) => ({ d: shapes.join(""), fill: "currentColor", fillOpacity: step }));
  const paths: PackPath[] = [
    ...filled,
    ...(segments.length === 0 ? [] : [{ d: segments.map((segment) => segment.d).join("") }]),
  ];
  const { name } = primitiveInfo(id);
  return {
    id,
    name,
    importName: importName(id),
    viewBox: VIEW_BOX,
    paint: {
      fill: "none",
      stroke: "currentColor",
      strokeWidth: STROKE,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
    paths,
  };
}

/** `platonic-cube` → `PlatonicCube`: the export name a pack module gives an icon. */
function importName(id: string): string {
  return id
    .split("-")
    .map((part) => part.replace(/^./, (c) => c.toUpperCase()))
    .join("");
}

/** Every solid icon, in primitive id order: one per id, no more and no less. */
export function solidIcons(): readonly PackIcon[] {
  return primitiveIds.map(solidIcon);
}
