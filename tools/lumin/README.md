# @hedronite/lumin

The LuminosiTS command line. Every command prints one JSON envelope and exits with its code.

```sh
lumin search crystal
lumin show platonic-icosahedron
lumin add ceramic --dir ./components      # copies the asset's source, its smoke test and its credits
lumin tokens export --look hedronite --format dtcg
lumin scene validate scene.json
lumin mcp --root . --allow-write          # the scene and asset tools over stdio, for an MCP client
```

`lumin add` copies from a snapshot of the library's source that ships in this package, so it needs no checkout and no network. The snapshot matches the library version the package was released with.

Some commands work only in a [checkout of the repository](https://github.com/Hedronite/luminosi-ts) (`bun run lumin …` there): `packages`, `budgets`, `boundaries`, `check`, `new-icon`, `new-object`, `review-object`, `study`, `adopt`, `adopt-skill`, `vendor`, `ui-facts`, `ui-render`, `scene render` and `mcp --allow-render`. Here each of them says so.

Needs Node 22.11 or later, or Bun.
