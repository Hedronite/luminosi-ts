# Releasing and deploying

Nothing has been published to npm and nothing has been deployed publicly. The mechanics are built and checked in CI; this file says what the repository owner supplies, in order, and what to do afterwards. Two workflows do the work, both run by hand only: `release.yml` (npm) and `pages.yml` (Cloudflare Pages).

## Blockers before the first publish

- **Three assets copy code that does not work.** `lumin add framed-solid`, `lumin add instanced-lattice` and `lumin add crystal-cluster-glb` succeed, but what they copy fails `tsc` or its own smoke test. Fix them, and widen the consumer test (`bun run consumer`) from one asset of each kind to every asset, before anything is published.

## What the owner supplies for npm

Do these in this order.

1. **The npm scope.** Who owns `@hedronite` on npm.
2. **The go-ahead change.** Every package is `private: true`, and publishing refuses a private package. One change removes it from all 19 and from the release lint that requires it (`tools/release/src/manifest.ts`).
3. **One manual first publish for each of the 19 packages.** npm accepts a trusted publisher only for a package that already exists. Build, pack with `bun tools/release/src/release-pack.ts <folder>` (always `bun pm pack`: npm would leave workspace ranges in), then `npm publish <tarball> --access public` for each, dependencies first.
4. **A trusted publisher for each package**, on npmjs.com: this repository, the workflow file `release.yml`, the environment `npm`. No npm token is stored anywhere.
5. **The `npm` environment** in the repository's settings, with required reviewers and its deployment branches limited to `main`. Create it before step 6: a job that names an environment which does not exist makes GitHub create it with no protection.
6. **The repository variable `LTS_PUBLISH_ENABLED`**, set to `true`. Without it the `publish` job does not run.
7. **The repository variables `RELEASE_GIT_NAME` and `RELEASE_GIT_EMAIL`**: the author of the release commit. The `version` step stops without them.

## What the owner supplies for Cloudflare Pages

Do these in this order too.

1. **Two Pages projects** (direct upload), one for the catalog and one for the site.
2. **The `pages` environment** in the repository's settings, with required reviewers and its deployment branches limited to `main`. Create it before you run the workflow or add a secret, for the same reason as `npm`.
3. **`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, as secrets of the `pages` environment**, not of the repository: any branch can read a repository secret through a workflow edited on that branch. The token needs the permission Account › Cloudflare Pages › Edit, and nothing else.
4. **The repository variables `CF_PAGES_PROJECT_CATALOG` and `CF_PAGES_PROJECT_SITE`**: the two project names.

Until all four are there, `pages.yml` says which are missing, does nothing else, and passes.

## Publishing a version

1. Run the **Release** workflow with `step: pack` to check what would be sent (the other two steps run it first).
2. Run it with `step: version`. It runs `changeset version`, refreshes the lockfile and the API reports, and pushes the branch `release/next`. It never pushes `main`. If a `release/next` is still there, deal with it first.
3. Open the pull request from `release/next` yourself (a pull request opened by the workflow would not start CI), and merge it when its checks pass.
4. Run the workflow with `step: publish`. It sends each tarball with `npm publish --provenance`, dependencies first, and skips a version npm already has.

## Deploying

1. Run the **Pages** workflow on `main` (from another branch its job is skipped). A reviewer of the `pages` environment approves it.
2. **Verify the live sites first, before telling anyone the address:**

   ```bash
   bun tools/release/src/deploy/verify.ts https://<catalog address> https://<site address>
   ```

   It asks both for every row of the hosting table (`tools/release/src/deploy/table.ts`) and prints each difference. The table's Pages column comes from Cloudflare's documentation, not from an emulator or an earlier deploy, so this is where it is first tested. Look in particular for:
   - `access-control-allow-origin`: the `_headers` files detach the one Pages adds by default, and the documentation does not say a detach removes a platform header;
   - the pretty-URL redirects (`/index.html` to `/`) answering 308.

The hosting table also lists where Pages and the Caddy deploy (`deploy/Caddyfile`) differ, each with its reason. Any other difference is a failing test.
