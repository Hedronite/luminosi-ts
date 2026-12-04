# Credits

LuminosiTS is MIT OR Apache-2.0. It also carries open-source work by others, each under its own license. This file says what, from where, and under which terms. When you add third-party material, add it here, keep its license beside it, and credit its authors. Open-source assets are welcome as long as they're credited (Evan, 2026-11-15); `assets/vendor/` holds the larger sets.

| What | Where in this repo | Source | License | Credit |
|---|---|---|---|---|
| The image-to-Three.js forge (skill, Python forge, docs) | `tools/img-to-object/upstream/` | [img2threejs/img2threejs](https://github.com/img2threejs/img2threejs) 2.0.1, `0c0c49bc168e` | Apache-2.0 (`upstream/LICENSE`; modifications in `tools/img-to-object/NOTICE`) | Copyright 2026 hoainho |
| Omarchy theme palettes (`colors.toml`, 24 themes) | `assets/src/looks/omarchy/` | [basecamp/omarchy](https://github.com/basecamp/omarchy) `d76f364b` (Osaka Jade recovered from its history) | MIT (`assets/src/looks/omarchy/LICENSE`) | Copyright David Heinemeier Hansson |
| Ported color schemes inside those themes | `assets/src/looks/omarchy/looks.json` (`credit`) | Catppuccin, Everforest, Flexoki, Gruvbox, Kanagawa, Nord, Rosé Pine, Tokyo Night | MIT, each upstream | Catppuccin; sainnhe; Steph Ango; Pavel Pertsev (morhetz); rebelot; Arctic Ice Studio and Sven Greb; Rosé Pine; enkia |
| Hedron and Hedron Light palettes | `assets/src/looks/virtualmachinist/` | [VirtualMachinist/Omahedron](https://github.com/VirtualMachinist/Omahedron) `20c5dc40` | First-party | VirtualMachinist |
| Isometric Icons: isometric SVG icons, six edge variants each, with `catalog.json` | `assets/vendor/isocons/` | https://www.isocons.app/ (v2.1) | CC BY 4.0 (`LICENSE`) | Isometric Icons by isocons.app (leyeConnect and meandchimso) |
| Lucide icons (1,808 SVGs) | `assets/vendor/lucide/` | https://github.com/lucide-icons/lucide | ISC (`LICENSE`) | Lucide Icons and contributors |
| CoreUI Icons Free (562 SVGs) | `assets/vendor/coreui-icons/` | https://github.com/coreui/coreui-icons | Icons CC BY 4.0; fonts SIL OFL 1.1; code MIT (`LICENSE`) | CoreUI (coreui.io) |
| Famicons (1,342 SVGs) | `assets/vendor/famicons/` | https://github.com/familyjs/famicons | MIT (`LICENSE`) | Family |
| Stash icons (five styles, as TSX with inline SVG) | `assets/vendor/stash-icons/` | https://github.com/stash-ui/icons | MIT (`LICENSE`) | Pingback LLC |
| ThreeUI Community: the open-source edition of the ThreeUI component catalog (app, components, shaders, scene assets) | `assets/vendor/threeui/` | https://github.com/MengTo/threeui | MIT (`LICENSE`); fonts SIL OFL 1.1 (`FONT-LICENSES.md`); see `ASSET-LICENSES.md` and `THIRD_PARTY_NOTICES.md` | Meng To / ThreeUI |
| Three Three.js demos: geometry-in-flux, bioluminescence, threejs-3d-webpage | `assets/vendor/techartist/` | https://iamtechartist.github.io/ | MIT (a `LICENSE` beside each demo) | Techartist |
| Codevember 2026: one three.js / React Three Fiber experiment per day, with source, notes and recordings | `assets/vendor/codevember-2026/` | https://github.com/ttillberg/codevember-2026 (`4df8e67a`) | MIT (`LICENSE`); day 06 uses a public-domain painting (Joseph Wright of Derby, 1766) | Theo Tillberg |
| ThreeRT: hardware ray-traced three.js (Rust + wgpu engine, TypeScript packages, showcase, docs) | `assets/vendor/threert/` | https://github.com/meshy-dev/ThreeRT (`8cb4e9b1`) | MIT (`LICENSE`); patched dependencies in `renderer/third_party/` and `tools/city` keep their own (MIT / Apache-2.0); Poly Haven models CC0 | Meshy LLC |
| The landing-page-design agent skill | `assets/vendor/ai-design-skills/` | https://github.com/elayadesign/ai-design-skills (`456d9e0d`) | MIT (`LICENSE`) | Elaya |
| Interface agent skills (better-ui, better-typography, better-colors, interface-review and more) | `assets/vendor/jakubkrehel-skills/` | https://github.com/jakubkrehel/skills | MIT (`LICENSE`) | Jakub Krehel (jakub.kr, interfaces.dev) |
| Agent skills for motion and scroll, material finishes, lighting, sky and water, and two AI-design audits — reference data, distilled into `lumin-motion` and `lumin-ui`, with a port ledger for the rest | `assets/vendor/mengto-skills/` | https://github.com/MengTo/Skills (`a7f25b25`) | MIT (`LICENSE`) | Meng To — inspired by |
| The Gemini frontend design skill — reference data, distilled into `lumin-ui` | `assets/vendor/gemini-demolab/` | https://github.com/google-gemini/demolab (`cd0c1f85`) | Apache-2.0 (`LICENSE`) | Google (Google Gemini) — inspired by |
| The Hershey Simplex stroke font (Roman Simplex, `rowmans.jhf`, ASCII 32 to 126) and the distribution's notice | `assets/vendor/hershey-fonts/` | https://github.com/kamalmostafa/hershey-fonts (`1356bf2f`) | The Hershey Fonts use notice (`COPYING`, Hershey section; see below) | Dr. A. V. Hershey (U.S. National Bureau of Standards); data format by James Hurt (Cognition, Inc.); distribution by Kamal Mostafa |
| Icon packs generated from the icon sets above (Lucide, Famicons, CoreUI, Stash, isocons) | `packages/icons-{lucide,famicons,stash,coreui,isocons}/src/packs/`, one package per source, each with its license text and `CREDITS.md` | `assets/vendor/` via `tools/icons` | Each pack keeps its source's license (ISC, MIT, CC BY 4.0); see `iconPacks` | As for each source above |
| Hedronite solids: the repo's own polyhedra, drawn isometrically as an icon pack | `packages/icons/src/packs/hedronite-solids.ts` | `packages/primitives` in this repository | MIT OR Apache-2.0 (`LICENSE`) | Hedronite |

Ported from the vendored work above into the library, each with its `origin` in its manifest and a credit header above its code:

| What | Where in this repo | Ported from | License | Credit |
|---|---|---|---|---|
| CRT screen effect (`crt`) | `packages/postfx/src/nodes.ts` (`crtNode`) | `assets/vendor/threeui/src/shaders/crt/crtShaders.ts` | MIT (`assets/vendor/threeui/LICENSE`) | Meng To / ThreeUI |
| Soap film surface shader (`soap-film`) | `packages/shaders/src/effects.ts` (`createSoapFilmMaterial`) | `assets/vendor/codevember-2026/07/src/Balloon.tsx` | MIT (`assets/vendor/codevember-2026/LICENSE`) | Theo Tillberg |
| Procedural studio-box rooms (`studio`, `gallery`, `dusk`, `noir` — six-lit-card lighting technique) | `packages/scene/src/rooms.ts` | `assets/vendor/mengto-skills/` (`3d-metal-material`) | MIT (`assets/vendor/mengto-skills/LICENSE`) | Meng To — inspired by |
| Depth of field TSL pass (`dof`) | `packages/postfx/src/nodes.ts` (`dofField`, `dofNode`) | `assets/vendor/codevember-2026/` | MIT (`assets/vendor/codevember-2026/LICENSE`) | Theo Tillberg — inspired by |
| Text glyphs (the `text` shape, Hershey Roman Simplex ASCII 32 to 126 as stroke data) | `packages/objects/src/generated/glyphs.ts` (generated by `tools/vendor`) | `assets/vendor/hershey-fonts/hershey-fonts/rowmans.jhf` | The Hershey Fonts use notice (`assets/vendor/hershey-fonts/COPYING`) | Dr. A. V. Hershey; James Hurt — converted to data, no font file |

The Hershey Fonts use notice asks that these acknowledgements be distributed with the font data, and they are, here, in `assets/vendor/hershey-fonts/CREDIT.md` and in the generated glyph module:

- The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards.
- The format of the Font data in this distribution was originally created by James Hurt, Cognition, Inc., 900 Technology Park Drive, Billerica, MA 01821 (mit-eddie!ci-dandelion!hurt).

The font data may be converted into any other format except the one distributed by the U.S. NTIS; the glyph module is a different format.

The looks converted from these palettes (`packages/tokens/src/generated/looks.ts`) carry each scheme's credit in their `credit` field. Each scheme's license text, with the repository and commit it was taken at, is in `packages/tokens/licenses/` (Gruvbox ships no license text upstream, so its file quotes what upstream states); `packages/tokens/CREDITS.md` lists them.
