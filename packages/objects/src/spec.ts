import { isMaterialId, type MaterialId } from "@hedronite/lts-materials";
import { isPrimitiveId, type PrimitiveId } from "@hedronite/lts-primitives";
import { parseHex, type Hex, type ScenePalette } from "@hedronite/lts-tokens";
import { z } from "zod";
import { simplexMaxima } from "./generated/glyphMaxima.js";

/**
 * An object described as data: parts (shapes with transforms and a parent), the materials they use
 * and named sockets. `createObjectFromSpec` builds it; image reconstruction emits it. Everything is
 * plain JSON, so a spec can be generated, diffed, reviewed and stored as source.
 *
 * Units are scene units (about one unit across for a hand-held object). Rotations are XYZ Euler
 * angles in radians. A part's `position` and `rotation` place its pivot relative to its parent, and
 * its children follow them. `shapePosition`, `shapeRotation` and `scale` place the part's own shape
 * inside that pivot and never reach its children, so a squashed part can't skew what hangs from it.
 *
 * Version 2 adds geometry operations (`extrude`, `sweep`, `tube` and `text` shapes), `repeat` (linear and
 * radial copies of a part's shape) and parts drawn with a surface `shader` instead of a material. Version 1 is everything else, and stays as strict as it was:
 * `parseObjectSpec` reads either and returns version 2, which a version 1 spec becomes unchanged.
 */

/** Coordinates and sizes stay within this, so a bad spec can't produce a scene a kilometre wide. */
const LIMIT = 1000;
/** The most triangles one part may draw (its shape, times its copies) when it uses an operation or `repeat`. */
export const MAX_PART_TRIANGLES = 131_072;
/** The most triangles all the parts that use an operation or `repeat` may draw together. */
export const MAX_OPERATION_TRIANGLES = 262_144;
/** The most copies `repeat` may make across a spec. */
export const MAX_COPIES = 1024;
/** No primitive draws more triangles than this (the largest, the truncated icosidodecahedron, draws 236). */
export const PRIMITIVE_TRIANGLES = 256;

const slug = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "expected a lowercase slug");
const coordinate = z.number().min(-LIMIT).max(LIMIT);
const length = z.number().positive().max(LIMIT);
const radius = z.number().min(0).max(LIMIT);
const vec2 = z.tuple([coordinate, coordinate]);
const vec3 = z.tuple([coordinate, coordinate, coordinate]);
const segments = (min: number, max: number, fallback: number) => z.int().min(min).max(max).default(fallback);
const unit = z.number().min(0).max(1);

const paletteKeys = ["base", "accent", "metal", "glass", "emissive"] as const satisfies readonly (keyof ScenePalette)[];

const primitiveId = z.custom<PrimitiveId>(
  (value) => typeof value === "string" && isPrimitiveId(value),
  "unknown primitive id",
);
const materialId = z.custom<MaterialId>(
  (value) => typeof value === "string" && isMaterialId(value),
  "unknown material preset",
);

const same = (a: readonly number[], b: readonly number[] | undefined): boolean =>
  b !== undefined && a.every((value, i) => value === b[i]);

/** Twice the signed area a closed outline encloses. */
const doubleArea = (points: readonly (readonly [number, number])[]): number =>
  points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] ?? [x, y];
    return sum + x * ny - nx * y;
  }, 0);

/** A closed 2D outline in the shape's XY plane: no point repeats the one before it (the last runs back to the first), and it encloses an area. */
const outline = (max: number) =>
  z
    .array(vec2)
    .min(3)
    .max(max)
    .refine(
      (points) => !points.some((point, i) => same(point, points[(i + 1) % points.length])),
      "an outline repeats a point",
    )
    .refine((points) => Math.abs(doubleArea(points)) > 1e-12, "an outline encloses no area");

/** Whether `point` lies inside the closed outline `polygon` (even-odd rule). */
const inside = ([x, y]: readonly [number, number], polygon: readonly (readonly [number, number])[]): boolean =>
  polygon.reduce((odd, [ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length] ?? [ax, ay];
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);

const edgesOf = (
  polygon: readonly (readonly [number, number])[],
): (readonly [readonly [number, number], readonly [number, number]])[] =>
  polygon.map((point, i) => [point, polygon[(i + 1) % polygon.length] ?? point] as const);

const cross = (o: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Whether two segments meet, touching included. */
const meet = (
  [p, q]: readonly [readonly [number, number], readonly [number, number]],
  [r, t]: readonly [readonly [number, number], readonly [number, number]],
): boolean => {
  const [d1, d2, d3, d4] = [cross(r, t, p), cross(r, t, q), cross(p, q, r), cross(p, q, t)];
  const within = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): boolean =>
    Math.min(a[0], b[0]) <= c[0] &&
    c[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= c[1] &&
    c[1] <= Math.max(a[1], b[1]);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (
    (d1 === 0 && within(r, t, p)) ||
    (d2 === 0 && within(r, t, q)) ||
    (d3 === 0 && within(p, q, r)) ||
    (d4 === 0 && within(p, q, t))
  );
};

/** Every hole lies inside the profile, and no hole touches the profile or another hole: anything else triangulates into overlaps. */
function holesApart(
  profile: readonly (readonly [number, number])[],
  holes: readonly (readonly (readonly [number, number])[])[],
): boolean {
  const outer = edgesOf(profile);
  return holes.every((hole, i) => {
    const own = edgesOf(hole);
    if (!hole.every((point) => inside(point, profile)) || own.some((edge) => outer.some((other) => meet(edge, other))))
      return false;
    return holes
      .slice(i + 1)
      .every(
        (next) =>
          !own.some((edge) => edgesOf(next).some((other) => meet(edge, other))) &&
          !inside(next[0] ?? [0, 0], hole) &&
          !inside(hole[0] ?? [0, 0], next),
      );
  });
}

const pathPoints = z.array(vec3).min(2).max(256);

/**
 * A path through space: a `polyline` through its points, sharp at every corner, or a `catmull-rom` spline through them,
 * sampled `segments` times. A closed path runs back to its first point. No point repeats the one after it.
 */
const pathSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("polyline"), points: pathPoints, closed: z.boolean().default(false) }),
    z.object({
      kind: z.literal("catmull-rom"),
      points: pathPoints,
      closed: z.boolean().default(false),
      tension: unit.default(0.5),
      segments: segments(2, 1024, 64),
    }),
  ])
  .refine((path) => !path.closed || path.points.length >= 3, "a closed path needs three points")
  .refine(
    (path) =>
      !path.points.some((point, i) => same(point, path.points[i + 1] ?? (path.closed ? path.points[0] : undefined))),
    "a path repeats a point",
  );

export type ObjectPath = z.output<typeof pathSchema>;

/** How many pieces a shape along `path` is built from: one per edge of a polyline, `segments` of a spline. */
export const pathSteps = (path: ObjectPath): number =>
  path.kind === "catmull-rom" ? path.segments : path.points.length - (path.closed ? 0 : 1);

/** The most characters one `text` shape holds. */
export const MAX_TEXT_LENGTH = 64;

/** Triangles of the round cap or join on a stroke: a sphere of `radial` sides and half as many rings. */
export const capTriangles = (radial: number): number => 2 * radial * (Math.max(2, Math.ceil(radial / 2)) - 1);

const versionOneShapes = [
  z.object({ type: z.literal("primitive"), id: primitiveId }),
  z.object({ type: z.literal("box"), size: z.tuple([length, length, length]) }),
  z
    .object({
      type: z.literal("cylinder"),
      radiusTop: radius,
      radiusBottom: radius,
      height: length,
      segments: segments(3, 128, 32),
    })
    .refine((c) => c.radiusTop > 0 || c.radiusBottom > 0, "a cylinder needs at least one non-zero radius"),
  z.object({
    type: z.literal("sphere"),
    radius: length,
    widthSegments: segments(3, 128, 32),
    heightSegments: segments(2, 64, 16),
  }),
  z.object({
    type: z.literal("torus"),
    radius: length,
    tube: length,
    radialSegments: segments(3, 64, 12),
    tubularSegments: segments(3, 256, 48),
    arc: z
      .number()
      .positive()
      .max(2 * Math.PI)
      .default(2 * Math.PI),
  }),
  /** A profile turned about the y axis: [radius, y] points, radius >= 0. */
  z.object({
    type: z.literal("lathe"),
    points: z
      .array(z.tuple([radius, coordinate]))
      .min(2)
      .max(512),
    segments: segments(3, 256, 48),
  }),
  /** Custom indexed triangles: xyz triples, and three vertex indices per triangle. */
  z
    .object({
      type: z.literal("mesh"),
      positions: z
        .array(coordinate)
        .min(9)
        .max(3 * 65_536),
      indices: z
        .array(z.int().min(0))
        .min(3)
        .max(3 * 131_072),
    })
    .superRefine((mesh, ctx) => {
      if (mesh.positions.length % 3 !== 0)
        ctx.addIssue({ code: "custom", message: "positions must be xyz triples", path: ["positions"] });
      if (mesh.indices.length % 3 !== 0)
        ctx.addIssue({ code: "custom", message: "indices must come three per triangle", path: ["indices"] });
      const vertices = Math.floor(mesh.positions.length / 3);
      if (mesh.indices.some((i) => i >= vertices))
        ctx.addIssue({
          code: "custom",
          message: `an index is past the last vertex (${String(vertices - 1)})`,
          path: ["indices"],
        });
    }),
] as const;

const shapeSchemaV1 = z.discriminatedUnion("type", [...versionOneShapes]);

const shapeSchema = z.discriminatedUnion("type", [
  ...versionOneShapes,
  /** A closed `profile`, with up to eight `holes`, pushed `depth` along +z from z = 0, its edges rounded by an optional `bevel`. */
  z
    .object({
      type: z.literal("extrude"),
      profile: outline(256),
      holes: z.array(outline(128)).max(8).default([]),
      depth: length,
      bevel: z.object({ thickness: length, size: length, segments: segments(1, 8, 3) }).optional(),
    })
    .refine(
      (shape) => shape.holes.reduce((total, hole) => total + hole.length, shape.profile.length) <= 1024,
      "an extrude has at most 1024 outline points",
    )
    .refine(
      (shape) => holesApart(shape.profile, shape.holes),
      "every hole lies inside the profile, apart from it and from the other holes",
    ),
  /** A closed `profile` carried along an open `path`, its ends capped. The profile's x and y run across the path. */
  z
    .object({ type: z.literal("sweep"), profile: outline(128), path: pathSchema })
    .refine((shape) => !shape.path.closed, "a sweep runs along an open path (a closed loop is a tube)"),
  /** A circle of `radius` carried along a `path`: open at the ends of an open path. */
  z.object({ type: z.literal("tube"), path: pathSchema, radius: length, radialSegments: segments(3, 64, 12) }),
  /**
   * One line of `text` in stroke glyphs, drawn as round-ended tubes in the XY plane: `size` is the capital height, the baseline is y = 0
   * and `align` places the line about x = 0. `radius` is the stroke's (a twentieth of the size unless given), `spacing` adds to each
   * advance in units of the size. Every character is printable ASCII (32 to 126).
   */
  z
    .object({
      type: z.literal("text"),
      text: z
        .string()
        .min(1)
        .max(MAX_TEXT_LENGTH)
        .superRefine((text, ctx) => {
          Array.from(text).forEach((char, i) => {
            const code = char.codePointAt(0) ?? 0;
            if (code < 32 || code > 126)
              ctx.addIssue({
                code: "custom",
                message: `character ${JSON.stringify(char)} at ${String(i)} is not printable ASCII (32 to 126)`,
              });
          });
          if (text.trim() === "") ctx.addIssue({ code: "custom", message: "text of only spaces draws nothing" });
        }),
      size: length.default(0.2),
      /** The widest the line may draw, stroke centres only: a longer line is scaled down to fit it. */
      maxWidth: length.optional(),
      radius: length.optional(),
      radialSegments: segments(3, 12, 6),
      spacing: z.number().min(-0.5).max(2).default(0),
      align: z.enum(["left", "center", "right"]).default("left"),
    })
    .refine(
      (shape) => shape.radius === undefined || shape.radius <= shape.size / 4,
      "a stroke radius is at most a quarter of the size",
    ),
]);

export type ObjectShape = z.output<typeof shapeSchema>;

/** At most how many triangles a shape draws (exactly, for the operations). */
export function shapeTriangles(shape: ObjectShape): number {
  switch (shape.type) {
    case "primitive":
      return PRIMITIVE_TRIANGLES;
    case "box":
      return 12;
    case "cylinder":
      return 4 * shape.segments;
    case "sphere":
      return 2 * shape.widthSegments * shape.heightSegments;
    case "torus":
      return 2 * shape.radialSegments * shape.tubularSegments;
    case "lathe":
      return 2 * (shape.points.length - 1) * shape.segments;
    case "mesh":
      return shape.indices.length / 3;
    case "extrude": {
      const points = shape.holes.reduce((total, hole) => total + hole.length, shape.profile.length);
      // Two caps of an outline with holes, and a wall per outline edge: one band, and two per bevel segment.
      return 2 * (points - 2 + 2 * shape.holes.length) + 2 * points * (1 + 2 * (shape.bevel?.segments ?? 0));
    }
    case "sweep":
      return 2 * (shape.profile.length - 2) + 2 * shape.profile.length * pathSteps(shape.path);
    case "tube":
      return 2 * pathSteps(shape.path) * shape.radialSegments;
    case "text": {
      // Each drawn character at most: a tube along every segment, a cap at each end of every stroke and a join at every sharp turn.
      const { strokes, segments: pieces, joins } = simplexMaxima;
      const glyph = 2 * shape.radialSegments * pieces + capTriangles(shape.radialSegments) * (2 * strokes + joins);
      return glyph * shape.text.replaceAll(" ", "").length;
    }
  }
}

/** Copies of a part's shape inside its pivot (never its children): moved `offset` further each, or turned about an axis through the pivot, `arc` shared evenly. */
const repeatSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("linear"), count: z.int().min(2).max(64), offset: vec3 }),
  z.object({
    kind: z.literal("radial"),
    count: z.int().min(2).max(64),
    axis: z.enum(["x", "y", "z"]),
    arc: z
      .number()
      .positive()
      .max(2 * Math.PI)
      .default(2 * Math.PI),
  }),
]);

export type ObjectRepeat = z.output<typeof repeatSchema>;

const materialSchema = z.object({
  preset: materialId,
  /** Which palette color to take, instead of the preset's own. */
  color: z.enum(paletteKeys).optional(),
  /** 0 is black, 1 the palette color, 2 white. */
  shade: z.number().min(0).max(2).optional(),
  roughness: unit.optional(),
  metalness: unit.optional(),
});

const transform = {
  position: vec3.default([0, 0, 0]),
  rotation: vec3.default([0, 0, 0]),
};

const partFields = {
  id: slug,
  /** A part declared earlier in `parts`. Without one, the part hangs from the root. */
  parent: slug.optional(),
  ...transform,
  /** The shape's offset inside the pivot. */
  shapePosition: vec3.default([0, 0, 0]),
  /** The shape's rotation inside the pivot, applied before `scale`. */
  shapeRotation: vec3.default([0, 0, 0]),
  /** The shape's size factors. */
  scale: z.tuple([length, length, length]).default([1, 1, 1]),
};

const partSchemaV1 = z.object({
  ...partFields,
  /** A key of `materials`. */
  material: slug,
  shape: shapeSchemaV1,
  repeat: z.custom<undefined>((value) => value === undefined, "repeat needs version 2").optional(),
  shader: z.custom<undefined>((value) => value === undefined, "shader needs version 2").optional(),
});

/**
 * A surface shader of `@hedronite/lts-shaders` for one part, by id, with its parameters. The ids and parameters are checked against
 * the shader's own schema when the part is built, where the shaders load (`@hedronite/lts-objects/shaders`), not here.
 */
const shaderSchema = z.object({ id: slug, params: z.record(z.string().max(64), z.unknown()).default({}) });

export type ObjectShader = z.output<typeof shaderSchema>;

const partSchema = z
  .object({
    ...partFields,
    /** A key of `materials`; or, instead, `shader`. */
    material: slug.optional(),
    shader: shaderSchema.optional(),
    shape: shapeSchema,
    repeat: repeatSchema.optional(),
  })
  .refine(
    (part) => (part.material === undefined) !== (part.shader === undefined),
    "a part takes a material or a shader, exactly one",
  );

/** A named attachment point: where something else (a strap, a light, a label) can be mounted. */
const socketSchema = z.object({ id: slug, parent: slug.optional(), ...transform });

const specFields = {
  format: z.literal("lts-object-spec"),
  id: slug,
  name: z.string().min(1).max(80),
  materials: z.record(slug, materialSchema),
  sockets: z.array(socketSchema).max(64).default([]),
};

interface Checked {
  readonly materials: Readonly<Record<string, unknown>>;
  readonly parts: readonly {
    readonly id: string;
    readonly parent?: string | undefined;
    readonly material?: string | undefined;
  }[];
  readonly sockets: readonly { readonly id: string; readonly parent?: string | undefined }[];
}

/** Ids, parents and materials refer to what is there: the same checks for every version. */
function references(spec: Checked, ctx: z.RefinementCtx): void {
  const declared = new Set<string>();
  const used = new Set<string>();
  spec.parts.forEach((part, i) => {
    if (declared.has(part.id))
      ctx.addIssue({ code: "custom", message: `duplicate part id "${part.id}"`, path: ["parts", i, "id"] });
    if (part.parent !== undefined && !declared.has(part.parent)) {
      ctx.addIssue({
        code: "custom",
        message: `parent "${part.parent}" must be a part declared before "${part.id}"`,
        path: ["parts", i, "parent"],
      });
    }
    if (part.material !== undefined) {
      if (!Object.hasOwn(spec.materials, part.material))
        ctx.addIssue({
          code: "custom",
          message: `unknown material "${part.material}"`,
          path: ["parts", i, "material"],
        });
      used.add(part.material);
    }
    declared.add(part.id);
  });
  for (const key of Object.keys(spec.materials)) {
    if (!used.has(key))
      ctx.addIssue({ code: "custom", message: `material "${key}" is not used by any part`, path: ["materials", key] });
  }
  const sockets = new Set<string>();
  spec.sockets.forEach((socket, i) => {
    if (declared.has(socket.id) || sockets.has(socket.id))
      ctx.addIssue({
        code: "custom",
        message: `socket id "${socket.id}" is already taken`,
        path: ["sockets", i, "id"],
      });
    if (socket.parent !== undefined && !declared.has(socket.parent))
      ctx.addIssue({
        code: "custom",
        message: `unknown parent part "${socket.parent}"`,
        path: ["sockets", i, "parent"],
      });
    sockets.add(socket.id);
  });
}

const isOperation = (shape: ObjectShape): boolean =>
  shape.type === "extrude" || shape.type === "sweep" || shape.type === "tube" || shape.type === "text";

/** The version 1 spec, as strict as it always was: no operations and no `repeat`. */
export const objectSpecV1Schema = z
  .object({ ...specFields, version: z.literal(1), parts: z.array(partSchemaV1).min(1).max(512) })
  .superRefine((spec, ctx) => {
    references(spec, ctx);
  });

const objectSpecV2Schema = z
  .object({ ...specFields, version: z.literal(2), parts: z.array(partSchema).min(1).max(512) })
  .superRefine((spec, ctx) => {
    references(spec, ctx);
    // The parts that use an operation or `repeat` are bounded in what they draw; version 1 parts are bounded by their shapes alone.
    let copies = 0;
    let triangles = 0;
    spec.parts.forEach((part, i) => {
      if (part.repeat === undefined && !isOperation(part.shape)) return;
      const count = part.repeat?.count ?? 1;
      const drawn = count * shapeTriangles(part.shape);
      if (part.repeat !== undefined) copies += count;
      triangles += drawn;
      if (drawn > MAX_PART_TRIANGLES)
        ctx.addIssue({
          code: "custom",
          message: `part "${part.id}" draws ${String(drawn)} triangles, over ${String(MAX_PART_TRIANGLES)}`,
          path: ["parts", i, "shape"],
        });
    });
    if (copies > MAX_COPIES)
      ctx.addIssue({
        code: "custom",
        message: `repeat makes ${String(copies)} copies, over ${String(MAX_COPIES)}`,
        path: ["parts"],
      });
    if (triangles > MAX_OPERATION_TRIANGLES)
      ctx.addIssue({
        code: "custom",
        message: `the parts with operations or repeats draw ${String(triangles)} triangles, over ${String(MAX_OPERATION_TRIANGLES)}`,
        path: ["parts"],
      });
  });

export type ObjectSpecV1 = z.output<typeof objectSpecV1Schema>;
export type ObjectSpec = z.output<typeof objectSpecV2Schema>;
export type ObjectMaterial = z.output<typeof materialSchema>;
export type ObjectPart = z.output<typeof partSchema>;

/** A version 1 spec as version 2: nothing else moves, since version 2 only adds to it. */
export function migrateObjectSpec(spec: ObjectSpecV1): ObjectSpec {
  return { ...spec, version: 2 };
}

/** Either version, checked by its own rules; a version 1 spec comes out migrated. */
export const objectSpecSchema = z
  .discriminatedUnion("version", [objectSpecV1Schema, objectSpecV2Schema])
  .transform((spec): ObjectSpec => (spec.version === 1 ? migrateObjectSpec(spec) : spec));

/** Parses and checks a spec of either version from untrusted input (JSON, a generator), as version 2. Throws a `ZodError` naming every problem. */
export function parseObjectSpec(input: unknown): ObjectSpec {
  return objectSpecSchema.parse(input);
}

/** As `parseObjectSpec`, but returns the result instead of throwing. */
export function safeParseObjectSpec(input: unknown): z.ZodSafeParseResult<ObjectSpec> {
  return objectSpecSchema.safeParse(input);
}

const hexByte = (value: number): string =>
  Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, "0");

/** Darkens toward black (shade < 1) or lightens toward white (shade > 1), in sRGB. */
export function shadeHex(hex: string, shade: number): Hex {
  const channels = parseHex(hex).map((c) => (shade <= 1 ? c * shade : c + (255 - c) * (shade - 1)));
  return `#${channels.map(hexByte).join("")}`;
}
