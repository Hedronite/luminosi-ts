<p align="center">
  <a href="https://github.com/Hedronite/luminosi-ts">
    <img src="assets/luminosi-brand.jpg" alt="LuminosiTS brand mark" width="480">
  </a>
</p>

<h1 align="center">LuminosiTS</h1>

<p align="center">
  <strong>Modular visual building blocks in TypeScript.</strong><br>
  Icons, Three.js primitives, procedural objects, scenes, materials, TSL shaders, and versioned scene documents — for humans and agents.
</p>

<p align="center">
  <a href="https://github.com/Hedronite/luminosi-ts/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Hedronite/luminosi-ts/ci.yml?branch=main&style=flat&colorA=0D0E12&colorB=C9A66B&label=ci" alt="CI"></a>
  <a href="#status"><img src="https://img.shields.io/badge/Status-pre--release-C9A66B?style=flat&colorA=0D0E12" alt="pre-release"></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat&colorA=0D0E12&logo=typescript&logoColor=white" alt="TypeScript 6.0"></a>
  <a href="https://bun.sh"><img src="https://img.shields.io/badge/Bun-1.4-C9A66B?style=flat&colorA=0D0E12&logo=bun&logoColor=FBF0DF" alt="Bun 1.4"></a>
  <a href="#license"><img src="https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-C9A66B?style=flat&colorA=0D0E12" alt="MIT or Apache-2.0"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#package-boundaries">Packages</a> ·
  <a href="#agent-use">Agent use</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quality">Quality</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#status">Status</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  Built by <a href="https://hedronite.com">Hedronite</a>.
</p>

---

> **Status:** pre-release, version `0.0.0`. Packages are private and not yet published to npm: clone and run from source with Bun. Stages 0–9 of [ROADMAP.md](ROADMAP.md) are built and gated in CI.

LuminosiTS (`LTS`) is a typed, style-agnostic visual library and scene system built so a single engineer or small team can design, iterate, and ship visual work for any aesthetic and any medium — web pages, interactive tools, or games — without locking into a house style or a proprietary runtime.

The core packages are pure TypeScript with no React or JSX dependency. React and React Three Fiber live only at the edges (`@hedronite/lts-icons/react`, `@hedronite/lts-adapters`, and the catalog app) as optional peers. Compositions live in a versioned `lts-scene` JSON document that people edit in the playground, agents edit through `lumin`, and the emitter compiles to plain Three.js or React Three Fiber code with attribution attached. Every 3D viewport renders through Three.js's `WebGPURenderer` (WebGPU where available, WebGL 2 everywhere else).

How the languages, renderers, and build pipelines fit together: [STACK.md](STACK.md).

|                   |                                                               |
| ----------------- | ------------------------------------------------------------- |
| Scope             | `@hedronite/lts-*` (12 workspace packages)                    |
| Runtime / Build   | Bun `1.4.4`, Turborepo, Nix flake (`flake.nix`)               |
| Language          | TypeScript `6.0` (strict, erasable syntax, Zod boundaries)    |
| Renderer          | Three.js `0.187` `WebGPURenderer` (WebGPU + WebGL 2 fallback) |
| Registered assets | 112 core assets across 7 kinds + 15 icon packs (11,013 icons) |
| Looks             | 31 contrast-tested presets (plus seed-based look generator)   |
| Version           | **0.0.0** (pre-release) · [roadmap](ROADMAP.md)               |
| License           | [MIT](LICENSE-MIT) OR [Apache-2.0](LICENSE-APACHE)            |

## Quick start

You need [Bun](https://bun.sh) `1.4.4` (or `nix develop` from the included `flake.nix`). Vendored open-source folders ship their pins and credits rather than raw upstream files, so fetch them into `.vendor/` before running the full check or browsing the catalog's Open source view:

```sh
git clone https://github.com/Hedronite/luminosi-ts
cd luminosi-ts
bun install --frozen-lockfile
bun run vendor:fetch
```

Run the interactive catalog (gallery, 3D detail viewports, look switcher, shader/effect posters, and scene playground) or the Astro dogfood site:

```sh
bun run dev                  # catalog at http://localhost:5173
bun run --filter site dev    # Astro site
```

Run the full verification gate (generators, typecheck, build, budgets, unit tests, lint, package boundaries, unused-code check, forge tests, and Playwright e2e + axe accessibility):

```sh
bun run check
```

Or build and serve both apps from the static Caddy container (unprivileged, read-only root, strict CSP):

```sh
docker compose up -d --build # catalog on :4180, site on :4181
bun run e2e:container
```

### Embedding a scene without React

A validated `lts-scene` document can be dropped into plain HTML or Astro with the `<lts-scene>` custom element (`@hedronite/lts-scene/element`). It paints a static poster first, loads Three.js lazily when scrolled into view, respects `prefers-reduced-motion`, and disposes every geometry, material, texture, and render target on disconnect:

```html
<lts-scene poster="/solids-poster.png" alt="Three polyhedra, rendered in 3D.">
  <script type="application/json">
    { "version": 1, "nodes": [ ... ] }
  </script>
</lts-scene>
```

## What you get

| Surface / Arsenal             | What ships today                                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Icons**                     | 37 core stroke icons (pure TS data + optional `/react` components) plus 15 icon packs totalling **11,013 icons** — Lucide, Famicons, CoreUI, Stash, Isocons (credited), and `hedronite-solids` (35 isometric icons generated directly from `packages/primitives`).          |
| **Primitives**                | 35 properly scaled, centered, typed geometric primitives (Platonic, Archimedean, and utility solids) with explicit poly budgets.                                                                                                                                            |
| **Objects**                   | 7 composable 3D objects built from typed glTF/GLB wrappers (meshopt-compressed from JSON source data) and `ObjectSpec` v2 procedural specs supporting `repeat`, `extrude`, `sweep`, `tube`, Hershey stroke text, and per-part TSL shaders.                                  |
| **Materials & Finishes**      | 13 PBR material presets (neutral, metallic, glass, clearcoat, fabric sheen, frosted glass, thin-film iridescent, anodized metal, rubber, and more) plus 5 procedural TSL surface finishes (`brushed`, `weave`, `grain`, `orange-peel`, `frost`) with zero texture files.    |
| **Shaders & PostFX**          | 8 TSL shaders (refraction, dissolve, hologram, toon outline, soap film, and more) and 8 post-processing screen effects (dither, ASCII, grain, scan, CRT, lens, smoke, and more) with live uniform updates and no rebuilds on look changes.                                  |
| **Scene Kits & Environments** | 4 prebuilt scene kits, procedural room environments, optional credited CC0 HDRIs, shadows, TSL bloom, depth of field, per-look tone mapping, and a lite quality tier.                                                                                                       |
| **Looks & Interface Tokens**  | 31 WCAG AA contrast-tested looks (Core, VirtualMachinist, Omarchy converted themes, and 4 seed-generated looks via `generateLook`), scene lighting tokens, and full interface scales (type, spacing, radius, elevation, duration, easing) emitted into Tailwind 4 `@theme`. |
| **Scene Documents & Motion**  | Versioned `lts-scene` JSON schema with migrations, reference validation, motion tracks with reduced-motion rest poses, `<lts-scene>` custom element, and code emission to standalone TSX, vanilla Three.js, canonical JSON, or share links with credits attached.           |
| **Catalog & Playground**      | Interactive Vite + React browser for every asset, icon pack, look, shader, effect, growth timeline, open-source provenance view, and a document-backed 3D playground with undo/redo, transforms, lighting, finishes, and export.                                            |
| **Astro Site**                | Static dogfood page (`apps/site`) running `<lts-scene>` and workspace tokens under strict hashed CSP.                                                                                                                                                                       |

## Package Boundaries

Monorepo managed with Bun workspaces and Turborepo, with a Nix flake for the reproducible shell. Package boundaries are enforced in CI by [`.dependency-cruiser.cjs`](.dependency-cruiser.cjs).

<!-- prettier-ignore -->
| Package | Scope | Responsibility | Notes |
|---------|-------|----------------|-------|
| `core` | `@hedronite/lts-core` | Asset registry, typed metadata (Zod), manifests, versioning, shared types | Zero runtime deps beyond Zod. Pure TS. |
| `tokens` | `@hedronite/lts-tokens` | Design tokens: interface scales, scene lighting, colors, looks, and seed-based look generation with CSS output | Pure TS. Every text pair in every look is contrast-tested. |
| `icons` | `@hedronite/lts-icons` | Tree-shakeable SVG data, optional React components, pack types, and the repo's own `hedronite-solids` pack | Dual export: pure TS + `/react` TSX. React optional peer. |
| `icon-packs` | `@hedronite/lts-icon-packs` | Every icon pack listed with its license, credit and module, and a lazy loader for each | Holds no icon data. |
| `icons-lucide` | `@hedronite/lts-icons-lucide` | Lucide icons as data | Generated. ISC and MIT. |
| `icons-famicons` | `@hedronite/lts-icons-famicons` | Famicons as data | Generated. MIT. |
| `icons-stash` | `@hedronite/lts-icons-stash` | Stash icons, five styles | Generated. MIT. |
| `icons-coreui` | `@hedronite/lts-icons-coreui` | CoreUI Icons Free as data | Generated. CC BY 4.0. |
| `icons-isocons` | `@hedronite/lts-icons-isocons` | Isocons, six edge variants | Generated. CC BY 4.0. |
| `primitives` | `@hedronite/lts-primitives` | Three.js geometric primitives, polyhedra, helpers | Pure TS. Style-agnostic. Data root + `./three` builders. |
| `objects` | `@hedronite/lts-objects` | Composable 3D objects, typed GLTF/GLB wrappers, `ObjectSpec` v2 procedural generators | Pure TS. Lazy `./ops` builders and per-part shaders. |
| `scenes` | `@hedronite/lts-scenes` | Prebuilt scene kits, environments, lighting setups, camera presets | Pure TS. Kits recolor in place on look changes. |
| `materials` | `@hedronite/lts-materials` | PBR material presets and procedural TSL surface finishes (`./finished`) | Pure TS. Presets are examples, not constraints. |
| `shaders` | `@hedronite/lts-shaders` | Custom TSL shaders with live uniform handles | Pure TS. Effects are tools, not a fixed look. |
| `postfx` | `@hedronite/lts-postfx` | Screen effects: passes over the rendered frame (dither, ASCII, grain, scan, CRT, lens, smoke) | Pure TS. Three.js WebGPU (peer). |
| `registry` | `@hedronite/lts-registry` | Every package's assets registered together, with search and copy-ready snippets | Data only: manifests and root entries, never a `./three` entry. |
| `scene` | `@hedronite/lts-scene` | One composition as one versioned document: schema, migration, motion tracks, `<lts-scene>` element, and code emission | Root and `./emit` are data only: Zod and core, no Three.js, no React. |
| `adapters` | `@hedronite/lts-adapters` | R3F components, `WebGPUCanvas` (`./webgpu`), motion/reduced-motion hooks, vanilla helpers | TSX. React + R3F optional peers. Every viewport uses `WebGPURenderer` and publishes its backend readout. |

**Apps (not published):**

- `catalog` — interactive visual browser and progressive showcase, with a scene playground, open-source provenance view, and growth timeline
- `site` — an Astro page that dogfoods the library from a built island and `<lts-scene>`

**Tools (not published):**

- `tools/` — CLIs and pipelines for `lumin`, asset/model building and budget validation (`tool-assets`), icon and solid generation (`tool-icons`, `tool-solids`), object/look/vendor generators, `scene-emit` verification, deterministic stills, and the vendored Python `img-to-object` reconstruction forge.

**Boundary rules:**

- No circular dependencies.
- `core` and `tokens` are the only shared foundation.
- `objects` may build on `primitives`, `materials`, and on-demand `shaders`; `scenes` may compose `primitives`, `materials`, and `shaders`. Other libraries import only `core` and `tokens`.
- Packages split pure data roots from `./three` builders so non-3D routes (such as the catalog gallery) load zero Three.js.
- Adapters are optional; raw packages work without React.
- Consumers import packages only through their published `exports`, never `src/` or `dist/`.

## Agent use

**Skills + CLI first; MCP still shipped.**

Agents reach LuminosiTS through `lumin`, a CLI that prints one JSON envelope (`{ ok, command, data }` or `{ ok: false, command, error, kind, exit }`) with fixed exit codes, wrapped by seven thin Nushell skills in [`.agents/skills/`](.agents/skills/). Canonical skill files are synced as regular files to `.claude/skills/`, `.cursor/skills/`, and `.grok/skills/` via `bun run skills:sync` (checked in CI).

Why skills come first: a skill keeps context cost to a few dozen tokens until invoked and runs fixed Nushell over a versioned JSON contract, rather than pushing every tool schema into context on every turn.

| Skill          | Purpose                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `lumin`        | Read-only library lookup: `search`, `show` (with snippets), `list`, `kinds`, `packages`, `icon-packs`, `budgets`, `boundaries`.           |
| `lumin-scene`  | Primary path for `lts-scene` documents: `validate`, `diff`, `patch`, `export` (TSX, vanilla JS, canonical JSON, or share link).           |
| `lumin-check`  | Runs the repo verification gate with one summary per step.                                                                                |
| `lumin-new`    | Scaffolds source icons or reconstructs an `ObjectSpec` from a reference photo and scores it side by side.                                 |
| `lumin-ui`     | Scripted UI quality review: JSX/Astro rules, WCAG contrast across all looks, and rendered reflow/focus/target-size/reduced-motion checks. |
| `lumin-motion` | Motion-as-data reference: tracks, clips, drivers, triggers, rest poses, and reduced-motion rules.                                         |
| `lumin-adopt`  | Studies vendored open-source work, enforces the license gate, and plans provenance-tracked ports or skill adoptions.                      |

**Scene documents (primary path):**

```sh
nu .agents/skills/lumin-scene/lumin-scene.nu validate path/to/scene.json
nu .agents/skills/lumin-scene/lumin-scene.nu diff a.json b.json
nu .agents/skills/lumin-scene/lumin-scene.nu patch scene.json --ops ops.json --out next.json
nu .agents/skills/lumin-scene/lumin-scene.nu export scene.json --format tsx --out Scene.tsx
```

Without Nushell, `bun run lumin scene validate|diff|patch|export` prints the exact same JSON envelope.

**MCP server:** for clients that speak MCP and have no shell (or defer tool schemas on demand), `lumin mcp` exposes the same operations over stdio (`scene_validate`, `scene_diff`, `scene_patch`, `scene_export`, `asset_search`, `asset_show`), returning the CLI's exact envelope in `structuredContent`:

```json
{
  "mcpServers": {
    "lumin": {
      "command": "bun",
      "args": ["/path/to/luminosi-ts/tools/lumin/src/cli.ts", "mcp", "--root", "/path/to/your/documents"]
    }
  }
}
```

The server reads files only under a configured `--root`, writes output files only with `--allow-write`, and exposes `scene_render` only with both `--allow-render` and `--allow-write`. See [STACK.md](STACK.md#scene-document) and [AGENTS.md](AGENTS.md).

## How it works

1. **General-purpose, style-agnostic assets.** Primitives, objects, materials, shaders, and screen effects carry no baked-in house aesthetic. Visual language lives in `@hedronite/lts-tokens` looks or in the consuming project.
2. **Data separated from Three.js.** Every 3D package separates pure metadata/descriptors at its root from Three.js builders under `./three` (and `./ops` / `./finished`). The gallery route, registry search, and scene validation load no Three.js.
3. **One renderer.** Every viewport draws through Three.js's `WebGPURenderer` (WebGPU when supported, WebGL 2 fallback otherwise) and stamps `data-renderer="webgpu"` or `"webgl2"` on its canvas. A tripwire test (`oneRenderer.test.ts`) rejects any direct `WebGLRenderer` or bare `<Canvas>` usage.
4. **Live uniforms, no gratuitous rebuilds.** Parameter edits, material finishes, and look switches write uniforms and colors in place. Every 3D stage publishes `data-builds`, `data-geometries`, `data-textures`, and `data-targets` counters tested by the Playwright suite to catch leaks and remounts.
5. **Versioned scene documents.** Compositions are validated JSON documents (`@hedronite/lts-scene`) that build directly to pixels, render via `<lts-scene>`, or emit standalone Three.js / R3F source with third-party credits carried along automatically.
6. **Provenance and license hygiene.** Vendored open-source trees stay pinned in `assets/vendor/*/vendor.json` and fetched on demand into gitignored `.vendor/`. A policy table gates what can be ported versus kept showcase-only, and every ported asset records its upstream origin and license in [`CREDITS.md`](CREDITS.md).

## Quality

LuminosiTS treats bundle size, frame discipline, accessibility, contrast, and visual parity as CI-enforced contracts rather than guidelines:

| Bar                                    | Measured on `main`                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Budgets (`assets/budgets.json`)**    | 34/34 lines enforced on every build — including `catalog-gallery` (126.8 KB gzip), `scene-element` (3.0 KB gzip), `catalog-css` (9.6 KB gzip), `site-css` (4.0 KB gzip), 3D chunks, draw calls & triangle counts per object, 75 posters, goldens, and the 35-icon `hedronite-solids` pack. |
| **End-to-end & Accessibility**         | 280 Playwright browser tests (smoke, keyboard orbit, reduced motion, pause-draws-nothing, memory/disposal cycles, CSP, and axe-core accessibility) run against both Vite preview and the Caddy container in balanced CI shards.                                                            |
| **WebGPU lane**                        | 59 Playwright tests run on a real GPU backend asserting `data-renderer="webgpu"` across catalog stages, finishes, effects, playground, and `<lts-scene>`.                                                                                                                                  |
| **Visual goldens & Round-trip scenes** | 76 golden image checks and 4 scene-document emit-and-render round-trip checks (`e2e:golden`, `e2e:scenes`).                                                                                                                                                                                |
| **Contrast & UI gate**                 | Every text token pair in all 31 looks is WCAG AA verified; `generateLook` passed 10,000,000+ fuzzed seeds with zero contrast failures; `lumin-ui review` approves both catalog and site with 0 findings.                                                                                   |
| **Static analysis**                    | Strict TypeScript 6.0, type-aware ESLint, `dependency-cruiser`, `knip`, generator freshness checks (`icons`, `solids`, `objects`, `looks`, `vendor`), and skill sync checks.                                                                                                               |

## Limits

|                                      | Today                                                                                                                                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **npm publishing**                   | Not published yet. All `@hedronite/lts-*` packages and `@hedronite/lumin` are `"private": true` at `0.0.0`. The release mechanics are ready and wait for a go-ahead ([RELEASING.md](RELEASING.md)). Consume from a local clone or workspace. |
| **Public hosted catalog**            | Not deployed publicly yet (`F2`). The Cloudflare Pages files and workflow are ready and wait for a go-ahead ([RELEASING.md](RELEASING.md)). Run locally with `bun run dev` or `docker compose up -d --build`.                                |
| **Component copy CLI (`lumin add`)** | Not built yet (`F3`). Copy snippets from the catalog or `lumin show <id>` today.                                                                                                                                                             |
| **Token interchange**                | W3C Design Tokens and Figma variable import/export are not built yet (`F5`). Omarchy `colors.toml` conversion (`bun run looks:convert`) works today.                                                                                         |
| **Stills & video export CLI**        | Deterministic scene frame/video export for end users is not built yet (`F6`; internal poster/golden tooling lives in `tools/stills`).                                                                                                        |
| **WebGPU testing in CI**             | GitHub Actions runners use software WebGL 2 (`data-renderer="webgl2"`). Real WebGPU verification (`bun run e2e:webgpu`) requires a host with a GPU.                                                                                          |
| **Vendored raw trees**               | Raw upstream sources are not committed. Run `bun run vendor:fetch` once per clone before vendor checks or browsing the catalog's Open source view.                                                                                           |

## Status

Pre-release, version **0.0.0**.

- **Completed:** Stages 0–9 of [ROADMAP.md](ROADMAP.md) — monorepo & boundaries, core registry & icons, primitives & materials, objects/shaders/adapters, scenes & catalog growth, true ground (`A1`–`A10`), live parameters & goldens (`B1`–`B8`), scene documents & `<lts-scene>` + MCP (`C1`–`C6`), and full fidelity (`D1`–`D9`: one WebGPU renderer, scene lighting tokens, stage quality, procedural TSL finishes, `ObjectSpec` v2, environments, motion tracks, interface token scales & design pass, and isometric icon + look generators), plus provenance & license gating (`E1`, `E2`, `E8`).
- **Up next:** Stages 10–12 — hand-off (`lumin add`, W3C/Figma token interchange), adoption tooling (equivalence rig, parameter lifting, scaffolding), npm publishing & public catalog deployment, graduated studio & stills/video export, and real-world proof pages. See [ROADMAP.md](ROADMAP.md) for the full checklist.

## Contributing

Issues and pull requests are welcome. Work on a branch and open a pull request; never push directly to `main`. Read [AGENTS.md](AGENTS.md) and [STACK.md](STACK.md) before changing package boundaries or build tooling, and match CI before marking a PR ready:

```sh
bun run vendor:fetch
bun run check
```

## License

Licensed under either of

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or <http://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or <http://opensource.org/licenses/MIT>)

at your option. SPDX: `MIT OR Apache-2.0`.

Vendored folders ship their pins and credits, not their raw files: run `bun run vendor:fetch` to fetch each folder at its pin into `.vendor/` before building the catalog's Open source view or running its checks. Third-party material is listed, with its license and credit, in [`CREDITS.md`](CREDITS.md). The main exception is `tools/img-to-object/upstream/`, a vendored copy of an Apache-2.0 project: it is under the Apache License 2.0 only. See its [`NOTICE`](tools/img-to-object/NOTICE).

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in this work, as defined in the Apache-2.0 license, shall be dual licensed as above, without any additional terms or conditions.
