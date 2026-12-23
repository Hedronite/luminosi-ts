import type { AssetMeta } from "@hedronite/lts-core";

/** Repo-relative posix path to a TypeScript source file. */
export type RepoSourcePath = `${string}.ts` | `${string}.tsx`;

export interface SourceRoots {
  /** Virtual entry TypeScript (handed to the closure walker). */
  readonly bootstrap: string;
  /** Optional upstream test to copy and rewrite; otherwise the engine emits a smoke test. */
  readonly test?: RepoSourcePath;
  /** Vendor folder slugs for CREDITS.md when origin or pack credits apply. */
  readonly vendorSlugs: readonly string[];
}

const PKG_ROOT: Readonly<Record<string, string>> = {
  "@hedronite/lts-icons": "packages/icons",
  "@hedronite/lts-icon-packs": "packages/icon-packs",
  "@hedronite/lts-icons-coreui": "packages/icons-coreui",
  "@hedronite/lts-icons-famicons": "packages/icons-famicons",
  "@hedronite/lts-icons-isocons": "packages/icons-isocons",
  "@hedronite/lts-icons-lucide": "packages/icons-lucide",
  "@hedronite/lts-icons-stash": "packages/icons-stash",
  "@hedronite/lts-primitives": "packages/primitives",
  "@hedronite/lts-materials": "packages/materials",
  "@hedronite/lts-objects": "packages/objects",
  "@hedronite/lts-shaders": "packages/shaders",
  "@hedronite/lts-scenes": "packages/scenes",
  "@hedronite/lts-postfx": "packages/postfx",
  "@hedronite/lts-core": "packages/core",
  "@hedronite/lts-tokens": "packages/tokens",
  "@hedronite/lts-adapters": "packages/adapters",
  "@hedronite/lts-registry": "packages/registry",
};

export function packageRoot(scope: string): string | undefined {
  return PKG_ROOT[scope];
}

function sceneKitKey(id: string): string {
  return id.startsWith("scene-") ? id.slice("scene-".length) : id;
}

function camelExport(id: string): string {
  const parts = id.split("-").filter((part) => part !== "");
  if (parts.length === 0) return id;
  return parts
    .map((part, index) => {
      if (index === 0) return part;
      const head = part.slice(0, 1);
      return head === "" ? part : head.toUpperCase() + part.slice(1);
    })
    .join("");
}

/** Virtual bootstrap module text for `planAdd` / closure walking. */
export function sourceRootsFor(meta: AssetMeta): SourceRoots {
  const vendorSlugs = meta.origin === undefined ? [] : [meta.origin.vendor];
  const id = meta.id;
  switch (meta.kind) {
    case "icon": {
      const sym = camelExport(id);
      return {
        bootstrap: `import { iconToSvg, ${sym} } from "@hedronite/lts-icons";\nexport const svg = iconToSvg(${sym});\n`,
        test: "packages/icons/src/icons.test.ts",
        vendorSlugs,
      };
    }
    case "primitive":
      return {
        bootstrap: `import { primitive } from "@hedronite/lts-primitives";\nimport { createPolyhedronGeometry } from "@hedronite/lts-primitives/three";\nexport const geometry = createPolyhedronGeometry(primitive(${JSON.stringify(id)}));\n`,
        test: "packages/primitives/src/geometry.test.ts",
        vendorSlugs,
      };
    case "material":
      return {
        bootstrap: `import { createMaterial } from "@hedronite/lts-materials/three";\nexport const material = createMaterial(${JSON.stringify(id)});\n`,
        test: "packages/materials/src/materials.test.ts",
        vendorSlugs,
      };
    case "object": {
      return {
        bootstrap: objectBootstrap(id),
        test: "packages/objects/src/objects.test.ts",
        vendorSlugs,
      };
    }
    case "shader": {
      const fn = shaderFactory(id);
      return {
        bootstrap: `import { ${fn} } from "@hedronite/lts-shaders/three";\nexport const handle = ${fn}();\n`,
        test: "packages/shaders/src/shaders.test.ts",
        vendorSlugs,
      };
    }
    case "effect":
      return {
        bootstrap: `import { screenEffectSchemas } from "@hedronite/lts-postfx";\nimport { ScreenEffects } from "@hedronite/lts-postfx/three";\nexport { ScreenEffects };\nexport const schema = screenEffectSchemas[${JSON.stringify(id)}];\n`,
        test: "packages/postfx/src/descriptors.test.ts",
        vendorSlugs,
      };
    case "scene": {
      const kit = sceneKitKey(id);
      return {
        bootstrap: `import { sceneKit } from "@hedronite/lts-scenes";\nexport const kit = sceneKit(${JSON.stringify(kit)});\n`,
        test: "packages/scenes/src/scenes.test.ts",
        vendorSlugs,
      };
    }
    default: {
      const _exhaustive: never = meta.kind;
      return _exhaustive;
    }
  }
}

function shaderFactory(id: string): string {
  const map: Record<string, string> = {
    dissolve: "createDissolveEffect",
    "fresnel-glow": "createFresnelGlowEffect",
    "height-gradient": "createHeightGradientEffect",
    hologram: "createHologramEffect",
    pulse: "createPulseEffect",
    refraction: "createRefractionEffect",
    "soap-film": "createSoapFilmEffect",
    toon: "createToonEffect",
  };
  const found = map[id];
  if (found === undefined) throw new RangeError(`no shader bootstrap for ${id}`);
  return found;
}

function objectBootstrap(id: string): string {
  switch (id) {
    case "your-neon-sign":
      return `import { neonSignSpec } from "@hedronite/lts-objects";\nexport const spec = neonSignSpec();\n`;
    case "dress-watch":
      return `import { dressWatchSpec } from "@hedronite/lts-objects";\nexport const spec = dressWatchSpec();\n`;
    case "your-desk-lamp":
      return `import { objectSpecById } from "@hedronite/lts-objects";\nexport const spec = objectSpecById("your-desk-lamp");\n`;
    case "crystal-cluster-glb":
      return `import { loadGltf, type GltfOptions } from "@hedronite/lts-objects/three";\n\n/** Where tools/assets serves the built model from: the descriptor's own default. */\nexport const CRYSTAL_CLUSTER_GLB_URL = "/models/crystal-cluster-glb.glb";\n\n/** Loads the cluster: one draw call, meshopt-compressed, decoded by three's bundled decoder. Yours to free with disposeObject from @hedronite/lts-primitives/three. */\nexport const loadCrystalClusterGlb = (url: string = CRYSTAL_CLUSTER_GLB_URL, options: GltfOptions = {}) => loadGltf(url, options);\n`;
    case "framed-solid":
      return `import { createMaterial } from "@hedronite/lts-materials/three";\nimport { createFramedSolid } from "@hedronite/lts-objects/three";\nimport { platonic } from "@hedronite/lts-primitives";\nexport const solid = createFramedSolid(platonic("dodecahedron"), { faces: createMaterial("glass"), edges: createMaterial("metal") });\n`;
    case "instanced-lattice":
      return `import { createMaterial } from "@hedronite/lts-materials/three";\nimport { latticePoints } from "@hedronite/lts-objects";\nimport { createLattice } from "@hedronite/lts-objects/three";\nexport const lattice = createLattice(latticePoints({ size: 5, spacing: 0.3 }), createMaterial("metal"));\n`;
    case "crystal-cluster":
      return `import { crystalCluster } from "@hedronite/lts-objects/cluster";\nexport const shape = crystalCluster({ count: 3, spread: 0.5, seed: 1 });\n`;
    default:
      return `import { objectSpecById } from "@hedronite/lts-objects";\nexport const spec = objectSpecById(${JSON.stringify(id)});\n`;
  }
}
