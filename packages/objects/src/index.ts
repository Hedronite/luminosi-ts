// prettier-ignore
export {
  crystalCluster,
  latticePoints,
  type ClusterOptions,
  type CrystalSpec,
  type LatticeOptions
} from "./cluster.js";
export { dressWatchSpec, type WatchTime } from "./specs/dressWatch.js";
export { NEON_SIGN_DRAW, NEON_SIGN_TEXT_WIDTH, neonSignSpec, type NeonSignOptions } from "./specs/neonSign.js";
export { showcase } from "./showcase.js";
export { libraryObjects, objectSpecById, type LibraryObject } from "./library.js";
export {
  migrateObjectSpec,
  objectSpecSchema,
  objectSpecV1Schema,
  parseObjectSpec,
  safeParseObjectSpec,
  shadeHex,
  type ObjectMaterial,
  type ObjectPart,
  type ObjectPath,
  type ObjectRepeat,
  type ObjectShader,
  type ObjectShape,
  type ObjectSpec,
  type ObjectSpecV1,
} from "./spec.js";
