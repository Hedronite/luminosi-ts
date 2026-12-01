// The repo's own solids as isometric icons: every primitive in `packages/primitives` projected with one fixed camera,
// shaded by face opacity, and drawn as one outline plus the visible creases. No colours: the fills are `currentColor` at
// three opacities and the stroke is `currentColor`, so an icon takes the text colour wherever it is placed.
//
// The camera is a true isometric: the model yaws 45°, then pitches by atan(1/√2) ≈ 35.264°, and is projected
// orthographically onto a 64-unit grid centred at (32, 32) with a 24-unit circumradius. Everything below is a pure
// function of a primitive id, so two runs of the generator produce identical bytes.
import { primitive, primitiveIds, primitiveInfo, type PrimitiveId } from "@hedronite/lts-primitives/source";
import type { PackIcon, PackPath } from "../../packages/icons/src/pack.js";

type Vec = readonly [number, number, number];

const VIEW_BOX = "0 0 64 64";
const CENTRE = 32;
const RADIUS = 24;
const STROKE = "1.5";
/** Decimal places on the 64-unit grid: enough for a true circle, few enough that every icon stays inside its ceiling. */
const PLACES = 2;
/** Two visible faces meeting at a shallower angle than this read as one surface, so the edge between them is not drawn. */
const CREASE_DEGREES = 25;
/** A face smaller than this many grid units² is under a pixel at 16 px and would only add noise to the path. */
const MIN_FACE_AREA = 0.6;
const YAW = Math.PI / 4;
const PITCH = Math.atan(1 / Math.SQRT2);
const STEP_TOP = 0.26;
const STEP_SIDE = 0.18;
const STEP_UNDER = 0.1;

const number = (value: number): string => String(Number(value.toFixed(PLACES)));
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (v: Vec): number => Math.sqrt(dot(v, v));

/** The isometric camera: yaw about y, then pitch about x. Returns model space as the camera sees it. */
function rotate([x, y, z]: Vec): Vec {
  const cy = Math.cos(YAW);
  const sy = Math.sin(YAW);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(PITCH);
  const sp = Math.sin(PITCH);
  return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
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
  if (upward > 0.55) return String(STEP_TOP);
  if (upward > 0.1) return String(STEP_SIDE);
  return String(STEP_UNDER);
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
  const { vertices, faces } = primitive(id);
  const rotated = vertices.map(rotate);
  const rotatedNormals = faces.map((face) => normal(vertices.map(rotate), face));
  const projected = rotated.map((v): readonly [number, number] => [v[0], -v[1]]);
  const extent = Math.max(...projected.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)]), Number.EPSILON);
  const scale = RADIUS / extent;
  const point = (index: number): readonly [number, number] => {
    const [x, y] = projected[index] ?? [0, 0];
    return [CENTRE + x * scale, CENTRE + y * scale];
  };

  const built: readonly Face[] = faces.map((loop, index) => {
    const n = rotatedNormals[index] ?? [0, 0, 1];
    const centre = loop.reduce((sum, vertex) => add(sum, rotated[vertex] ?? [0, 0, 0]), [0, 0, 0] as Vec);
    const count = Math.max(loop.length, 1);
    return {
      index,
      loop,
      visible: n[2] > 0,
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

  const crease = Math.cos((CREASE_DEGREES * Math.PI) / 180);
  const segments = [...shared.values()]
    .filter(({ faces: touching }) => {
      const visible = touching.filter((index) => built[index]?.visible === true);
      if (visible.length === 0) return false;
      // A silhouette edge has one visible face; an interior edge is drawn only when the two faces meet at a crease.
      if (visible.length === 1) return true;
      const one = built[visible[0] ?? 0]?.normal ?? [0, 0, 1];
      const two = built[visible[1] ?? 0]?.normal ?? [0, 0, 1];
      return dot(one, two) < crease;
    })
    .map(({ a, b }) => {
      const [ax, ay] = point(a);
      const [bx, by] = point(b);
      return { key: `${number(ax)} ${number(ay)} ${number(bx)} ${number(by)}`, d: `M${number(ax)} ${number(ay)}L${number(bx)} ${number(by)}` };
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
    paint: { fill: "none", stroke: "currentColor", strokeWidth: STROKE, strokeLinecap: "round", strokeLinejoin: "round" },
    paths,
  };
}

/** `platonic-cube` → `PlatonicCube`: the export name a pack module gives an icon. */
export function importName(id: string): string {
  return id
    .split("-")
    .map((part) => part.replace(/^./, (c) => c.toUpperCase()))
    .join("");
}

/** Every solid icon, in primitive id order: one per id, no more and no less. */
export function solidIcons(): readonly PackIcon[] {
  return primitiveIds.map(solidIcon);
}
