import { parseObjectSpec, type ObjectSpec } from "../spec.js";

/**
 * A neon sign on a wall bracket, as a version 2 `ObjectSpec` that uses every geometry operation: the backing plate is an
 * extruded rounded rectangle with a bevel and two hanging holes, the word is `text` and the border a closed spline `tube`, both
 * drawn with a glowing surface shader, the bracket is a square bar swept along a bent path, the chain is a linear `repeat` of
 * one link and the screws a radial one.
 *
 * The plate is about 1.2 units across and faces +z; the wall is behind it, at z = -0.42. Colors come from the palette: the look
 * picks the plate, the metal and the glow.
 */

export interface NeonSignOptions {
  /** What the sign says: 1 to 12 printable ASCII characters. Default "OPEN". */
  readonly text?: string;
  /** How bright the neon glows, 0 to 10. Default 1.6. */
  readonly glow?: number;
}

/** What the sign draws at its defaults: the object budget line and the tests that pin it read this, not a second copy. */
export const NEON_SIGN_DRAW = { draws: 15, triangles: 5_504 } as const;

/** The inner width the word may fill, inside the border and its stroke: the word is scaled to it, never past it. */
export const NEON_SIGN_TEXT_WIDTH = 1;

type V2 = readonly [number, number];

const QUARTER = Math.PI / 2;
const WIDTH = 1.2;
const HEIGHT = 0.5;
const DEPTH = 0.04;
const BEVEL = 0.01;
/** Where the neon stands, in front of the plate's bevelled face. */
const FRONT = DEPTH + BEVEL + 0.03;
/** The bracket arm's height, and the wall behind the sign. */
const ARM = 0.62;
const WALL = -0.42;
const LINKS = 6;

/** A rectangle of `width` by `height` with rounded corners of `radius`, `steps` points a corner, anticlockwise from the right. */
function roundedRectangle(width: number, height: number, radius: number, steps: number): V2[] {
  const corners: readonly V2[] = [
    [width / 2 - radius, height / 2 - radius],
    [-width / 2 + radius, height / 2 - radius],
    [-width / 2 + radius, -height / 2 + radius],
    [width / 2 - radius, -height / 2 + radius],
  ];
  return corners.flatMap(([cx, cy], corner) =>
    Array.from({ length: steps }, (_, i): V2 => {
      const angle = ((corner + i / (steps - 1)) * Math.PI) / 2;
      return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    }),
  );
}

/** A circle of `radius` about (cx, cy), `count` points. */
const circle = (cx: number, cy: number, radius: number, count: number): V2[] =>
  Array.from({ length: count }, (_, i): V2 => [
    cx + radius * Math.cos((2 * Math.PI * i) / count),
    cy + radius * Math.sin((2 * Math.PI * i) / count),
  ]);

function checkText(text: string): string {
  if (text.length < 1 || text.length > 12 || !/^[ -~]+$/.test(text) || text.trim() === "") {
    throw new RangeError(
      `the sign's text is 1 to 12 printable ASCII characters, not only spaces; got ${JSON.stringify(text)}`,
    );
  }
  return text;
}

/** The sign saying `text` (default "OPEN"), its neon at `glow` (default 1.6). Pure: the same options give the same spec. */
export function neonSignSpec({ text = "OPEN", glow = 1.6 }: NeonSignOptions = {}): ObjectSpec {
  if (!(glow >= 0 && glow <= 10)) throw new RangeError(`glow is 0 to 10, got ${String(glow)}`);
  // A steady glow in the look's emissive colour: the pulse shader held still (speed 0), so nothing animates.
  const neon = (share: number) => ({ id: "pulse", params: { speed: 0, intensity: glow * share } });
  const linkStep = (ARM - HEIGHT / 2 - 0.02) / LINKS;
  return parseObjectSpec({
    format: "lts-object-spec",
    version: 2,
    id: "your-neon-sign",
    name: "Your neon sign",
    materials: {
      plate: { preset: "satin", color: "base", shade: 0.3 },
      metal: { preset: "metal" },
    },
    parts: [
      // The plate: a rounded rectangle pushed back from the wall, with a bevel and the two holes it hangs by.
      {
        id: "plate",
        shape: {
          type: "extrude",
          profile: roundedRectangle(WIDTH, HEIGHT, 0.08, 8),
          holes: [circle(-0.5, 0.17, 0.025, 12), circle(0.5, 0.17, 0.025, 12)],
          depth: DEPTH,
          bevel: { thickness: BEVEL, size: BEVEL, segments: 3 },
        },
        material: "plate",
      },
      // The word, in glowing strokes, centred on the plate.
      {
        id: "word",
        parent: "plate",
        shape: {
          type: "text",
          text: checkText(text),
          size: 0.2,
          maxWidth: NEON_SIGN_TEXT_WIDTH,
          radius: 0.016,
          align: "center",
        },
        shader: neon(1),
        position: [0, -0.1, FRONT],
      },
      // The border: a closed spline round the plate's edge, glowing too.
      {
        id: "border",
        parent: "plate",
        shape: {
          type: "tube",
          path: {
            kind: "catmull-rom",
            points: roundedRectangle(WIDTH - 0.1, HEIGHT - 0.09, 0.06, 3).map(([x, y]) => [x, y, FRONT]),
            closed: true,
            segments: 96,
          },
          radius: 0.011,
          radialSegments: 8,
        },
        shader: neon(0.6),
      },
      // The bracket: a square bar down the wall and out over the sign, sharp at its bend.
      {
        id: "wall-plate",
        shape: { type: "box", size: [0.12, 0.34, 0.02] },
        material: "metal",
        position: [0, ARM + 0.13, WALL],
      },
      {
        id: "bracket",
        shape: {
          type: "sweep",
          profile: [
            [-0.014, -0.014],
            [0.014, -0.014],
            [0.014, 0.014],
            [-0.014, 0.014],
          ],
          path: {
            kind: "polyline",
            points: [
              [0, ARM + 0.27, WALL + 0.02],
              [0, ARM, WALL + 0.02],
              [0, ARM, 0.02],
            ],
          },
        },
        material: "metal",
      },
      // Four screws round the wall plate.
      {
        id: "screw",
        parent: "wall-plate",
        shape: { type: "cylinder", radiusTop: 0.012, radiusBottom: 0.012, height: 0.012, segments: 12 },
        material: "metal",
        shapePosition: [0, 0.1, 0.012],
        shapeRotation: [QUARTER, 0, 0],
        repeat: { kind: "radial", count: 4, axis: "z" },
      },
      // The chain from the arm's tip down to the plate: one link, repeated, each turned a quarter to the one above it in pairs.
      {
        id: "chain",
        shape: { type: "torus", radius: linkStep * 0.55, tube: 0.006, radialSegments: 8, tubularSegments: 20 },
        material: "metal",
        position: [0, ARM - linkStep / 2, 0.02],
        shapeRotation: [0, QUARTER, 0],
        repeat: { kind: "linear", count: LINKS, offset: [0, -linkStep, 0] },
      },
    ],
    sockets: [{ id: "wall", position: [0, ARM + 0.13, WALL - 0.01] }],
  });
}
