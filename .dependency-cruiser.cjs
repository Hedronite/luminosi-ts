// Package boundaries from the manifesto (README.md, "Package Boundaries").
// A package import resolves into the other package's dist/ once built, or stays an
// unresolved "@hedronite/lts-*" name before that; every rule matches both forms.
const pkg = (names) => `^(packages/(${names})/|@hedronite/lts-(${names})$)`;
const anyPackage = "^(packages/|@hedronite/lts-)";
// The icon packages are imported by subpath, so the unresolved name may go on past the package.
const iconPackage = (names) => `^(packages/(${names})/|@hedronite/lts-(${names})(/|$))`;
const react = "(^|/)(react|react-dom|@react-three/[^/]+)(/|$)";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      comment: "No circular dependencies.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "core-is-the-foundation",
      comment: "core and tokens depend on no other package.",
      severity: "error",
      from: { path: "^packages/(core|tokens)/" },
      to: { path: anyPackage, pathNot: "^(packages/$1/|@hedronite/lts-$1$)" },
    },
    {
      name: "only-core-is-shared",
      comment: "Libraries import core and tokens, not each other.",
      severity: "error",
      from: { path: "^packages/(icons|primitives|materials|shaders|postfx)/" },
      to: { path: anyPackage, pathNot: [pkg("core|tokens"), "^(packages/$1/|@hedronite/lts-$1$)"] },
    },
    {
      name: "icon-sources-use-the-icon-types",
      comment:
        "A package of one source's icons holds data: it imports the icons package (for its types) and nothing else.",
      severity: "error",
      from: { path: "^packages/(icons-[a-z]+)/" },
      to: { path: anyPackage, pathNot: [iconPackage("icons"), "^(packages/$1/|@hedronite/lts-$1(/|$))"] },
    },
    {
      name: "icon-index-lists-the-packs",
      comment: "The index of icon packs imports the icons package and the pack packages, nothing else.",
      severity: "error",
      from: { path: "^packages/icon-packs/" },
      to: {
        path: anyPackage,
        pathNot: [iconPackage("icons|icons-[a-z]+"), "^(packages/icon-packs/|@hedronite/lts-icon-packs$)"],
      },
    },
    {
      name: "objects-compose-only",
      comment: "objects may build on primitives and materials, and on shaders for a part drawn with one, nothing else.",
      severity: "error",
      from: { path: "^packages/objects/" },
      to: { path: anyPackage, pathNot: pkg("core|tokens|primitives|materials|shaders|objects") },
    },
    {
      name: "objects-reach-shaders-in-one-module",
      comment:
        "objects reaches shaders from src/shaded.ts alone (the ./shaders entry), so the shader code stays behind one lazy import.",
      severity: "error",
      from: { path: "^packages/objects/", pathNot: "^packages/objects/src/shaded\\.ts$" },
      to: { path: pkg("shaders") },
    },
    {
      name: "objects-load-shaders-lazily",
      comment:
        "Inside objects, src/shaded.ts is only ever imported on demand (a dynamic import), never statically; its tests excepted.",
      severity: "error",
      from: { path: "^packages/objects/", pathNot: "\\.test\\.ts$" },
      to: { path: "^packages/objects/src/shaded\\.ts$", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "scenes-compose-only",
      comment: "scenes may compose primitives, materials and shaders, nothing else.",
      severity: "error",
      from: { path: "^packages/scenes/" },
      to: { path: anyPackage, pathNot: pkg("core|tokens|primitives|materials|shaders|scenes") },
    },
    {
      name: "pure-typescript-core",
      comment: "No React or React Three Fiber outside icons/react, adapters and the apps.",
      severity: "error",
      from: {
        path: [
          "^packages/(core|tokens|primitives|objects|scenes|materials|shaders|postfx|registry|icon-packs|icons-[a-z]+)/",
          "^packages/icons/src/(?!react/)",
        ],
      },
      to: { path: react },
    },
    {
      name: "scene-root-is-pure-data",
      comment:
        "The scene package's root and ./emit read, check, migrate and write documents: zod and core only, so no three.js, no three/webgpu and no React. " +
        "Only src/three.ts (the ./three entry) builds, and it may use core, the registry, tokens and the ./three entries of materials, primitives, objects, shaders, postfx and scenes, never adapters or React.",
      severity: "error",
      from: {
        path: "^packages/(scene)/src/",
        pathNot: ["^packages/scene/src/three(\\.test)?\\.ts$", "^packages/scene/src/element/"],
      },
      to: {
        path: [anyPackage, "^three(/|$)", "(^|/)node_modules/three(/|$)", react],
        pathNot: [pkg("core"), "^(packages/$1/|@hedronite/lts-$1$)"],
      },
    },
    {
      name: "scene-element-no-react",
      comment:
        "The scene element (src/element, the ./element entry) draws with three and the scene builder and needs no React: no react, react-dom, React Three Fiber or adapters, in its bootstrap or in the half it loads on demand.",
      severity: "error",
      from: { path: "^packages/scene/src/element/" },
      to: { path: [react, "^(packages/adapters/|@hedronite/lts-adapters)"] },
    },
    {
      name: "scene-three-builds-from-libraries",
      comment:
        "The scene package's ./three entry composes the libraries' ./three entries; it never imports adapters, React or an app.",
      severity: "error",
      from: { path: "^packages/scene/src/three(\\.test)?\\.ts$" },
      to: {
        path: [anyPackage, react],
        pathNot: [
          pkg("core|registry|tokens|materials|primitives|objects|shaders|postfx|scenes"),
          "^(packages/scene/|@hedronite/lts-scene$)",
        ],
      },
    },
    {
      name: "no-deep-imports",
      comment: "Import other packages through their exports, never their src/.",
      severity: "error",
      from: { path: "^(packages|apps)/([^/]+)/" },
      to: { path: "^packages/([^/]+)/src/", pathNot: "^packages/$2/" },
    },
    {
      name: "products-never-import-tools",
      comment:
        "packages and apps never import tools/: code both need lives in a package. Matches the resolved path and the unresolved workspace name. " +
        "The one exception is a .glb model the asset pipeline builds, which the catalog serves as a file and does not run.",
      severity: "error",
      from: { path: "^(packages|apps)/" },
      to: {
        path: ["^tools/", "^(@hedronite/lumin|tool-[a-z]+|img-to-object)(/|$)"],
        pathNot: ["^tools/assets/dist/models/[^/]+\\.glb$", "^tool-assets/models/[^/]+\\.glb$"],
      },
    },
    {
      name: "registry-is-data-only",
      comment:
        "The registry lists assets for apps that must not load three.js to do it; it imports manifests and data, never a ./three entry.",
      severity: "error",
      from: { path: "^packages/registry/" },
      to: { path: ["^three(/|$)", "(^|/)node_modules/three(/|$)"] },
    },
    {
      name: "apps-are-leaves",
      comment: "Nothing imports an app.",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
  ],
  options: {
    doNotFollow: { path: ["node_modules", "/dist/"] },
    exclude: { path: "(^|/)(coverage|\\.turbo)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "default"],
      extensions: [".ts", ".tsx", ".js", ".d.ts"],
    },
  },
};
