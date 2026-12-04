# Changesets

A change to a package under `packages/` comes with a changeset: a file here that names the packages and says what changed. Write one with `bunx changeset`, or by hand like the others.

- Every `@hedronite/*` package shares one version (a `fixed` group).
- While the version is 0.x, a breaking change is `minor` and anything else is `patch`. `major` is refused.
- `bun run release:status` fails a branch that changes a package and carries no changeset. `tools/release` checks the rest.
- A change to a package's public types also updates its `api-report.txt`: `bun run api:update`.

Nothing is published from this repository yet: every package is `private`.
