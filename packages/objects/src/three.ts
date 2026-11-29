// The objects' three.js entry: builders for the catalog, the review page and any app. Each lives in a module of its
// own so a program that uses one (the embed page builds from a spec) does not carry the glTF loader along.
export { createCrystalCluster, createLattice, type LatticeMeshOptions } from "./meshes.js";
export { loadGltf, type GltfOptions } from "./gltf.js";
export { createFramedSolid, type FramedSolidOptions } from "./framed.js";
export { createObjectFromSpec, usesOps, usesShaders, type ObjectFromSpecOptions, type SpecOps } from "./fromSpec.js";
export { recolorObject, setPartShader, type ShadedPart, type SpecShaders } from "./recolor.js";
