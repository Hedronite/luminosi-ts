---
name: lumin
description: >
  Find and read LuminosiTS assets through the lumin CLI: search by name, id or tag; show one asset with its
  package and copy-ready snippets; list by kind, package or tag; package summaries; asset budgets; and which
  package may import which. Use before reading source to answer "what exists, where, and how do I use it".
  Read-only. Prefer it over grepping packages: one call, deterministic JSON.
---

# lumin

`lumin.nu` beside this file. Needs `nu` and `bun` on `PATH`, and one `bun run build` (it reads the built
manifests). Prints `{ ok, command, data }` or `{ ok: false, command, error, kind, exit }` and exits with `exit`.
An unknown id fails with `kind: "unknown_asset"` and `matches`, the closest ids.

```bash
nu lumin.nu search "crystal" [--kind object] [--limit 10]   # ranked: id, name, package, tags, score
nu lumin.nu show platonic-icosahedron                        # metadata + snippets (React, TypeScript, SVG …)
nu lumin.nu list [--kind icon] [--package @hedronite/lts-icons] [--tag geometry] [--limit 50] [--newest]
nu lumin.nu kinds                                            # counts per kind
nu lumin.nu packages                                         # exports, README summary, assets shipped
nu lumin.nu budgets                                          # pipeline output vs assets/budgets.json
nu lumin.nu boundaries [--package objects]                   # import rules from .dependency-cruiser.cjs
```


`tokens export` and `tokens import` read and write look presets through `@hedronite/lts-tokens/interchange` (DTCG or Figma Variables JSON). The input file on import is **never** modified; use `--out` only for a new path (refuses if it exists or equals the input).

```bash
nu lumin.nu tokens-export --look=neutral --format=dtcg
nu lumin.nu tokens-export --look=neutral --format=figma --no-include-scales
nu lumin.nu tokens-import ./neutral.dtcg.json --format=dtcg --id=my-look --name="My Look" --dry-run
bun tools/lumin/src/cli.ts tokens export --look neutral --format dtcg
bun tools/lumin/src/cli.ts tokens import FILE --format dtcg --id SLUG --name NAME [--dry-run] [--strict] [--out FILE]
```

Export with `--out` refuses when the file already exists. Export without `--out` includes `data.document`; with `--out`, `data` holds `lookId`, `format`, `bytes`, `written` only. Import success returns the full `data.preset`, `contrast`, `adjustments`, `format`, `source`, `written`, `dryRun`. 

`add` copies a registered asset's source, its smoke test, and merged credits into a consumer tree (`--dir`). Dry-run plans only; without `--force`, existing source or test paths fail with `kind: exists`. Credits merge idempotently.

```bash
nu lumin.nu add alert --dir=./components --dry-run
nu lumin.nu add alert --dir=./components [--force]
bun tools/lumin/src/cli.ts add alert --dir ./components [--dry-run] [--force]
```

Success `data` lists `files`, `peerDependencies`, and `creditsBytes`. Errors: `usage`, `unknown_asset`, `exists`, `failed`.

Errors use `kind`: `usage`, `unknown_look`, `invalid`, `contrast`, `exists`, `failed`.

Kinds: `icon`, `primitive`, `object`, `scene`, `material`, `shader`, `effect`. Ids are unique across packages.
Use `show` for the import line before writing code against an asset; it is the same snippet the catalog shows.
