// The publishable packages' versions, here and at a git ref.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { cli, identityOf, publishableFolders, root } from "./packages.js";

/** Versions by package folder. */
export type Versions = ReadonlyMap<string, string>;

export const versionsNow = (): Versions =>
  new Map(publishableFolders().map((folder) => [folder, identityOf(folder).version]));

const git = (args: readonly string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8" });

const versioned = z.looseObject({ version: z.string() });

/** The versions at a ref, for the packages that exist there. Throws if the ref does not. */
export function versionsAt(ref: string): Versions {
  const files = git(["ls-tree", "-r", "--name-only", ref, "--", "packages", `tools/${cli}/package.json`]).split("\n");
  return new Map(
    files.flatMap((file) => {
      const folder = /^(?:packages|tools)\/([^/]+)\/package\.json$/.exec(file)?.[1];
      return folder === undefined
        ? []
        : [[folder, versioned.parse(JSON.parse(git(["show", `${ref}:${file}`]))).version] as const];
    }),
  );
}

/** The branch the release workflow's `version` job pushes. */
export const releaseRef = "release/next";

/**
 * The branch being checked: a pull request's head branch or the pushed branch, as GitHub names them (its checkout is
 * detached), and otherwise the branch git is on.
 */
export const headRef = (
  env: Readonly<Record<string, string | undefined>>,
  branch: () => string = () => git(["rev-parse", "--abbrev-ref", "HEAD"]).trim(),
): string => {
  const named = [env["GITHUB_HEAD_REF"], env["GITHUB_REF_NAME"]].find((name) => name !== undefined && name !== "");
  return named ?? branch();
};

/** The release branch: that ref, with nothing pending and a package that was there before at another version now. */
export const isReleaseBranch = (head: string, pending: number, before: Versions, now: Versions): boolean =>
  head === releaseRef &&
  pending === 0 &&
  [...now].some(([folder, version]) => before.has(folder) && before.get(folder) !== version);

/** The payload GitHub leaves at `GITHUB_EVENT_PATH`: the repository and, on a pull request, the head's own. */
const event = z.looseObject({
  repository: z.looseObject({ full_name: z.string() }),
  pull_request: z.looseObject({ head: z.looseObject({ repo: z.looseObject({ full_name: z.string() }) }) }).optional(),
});

/** The event payload, read from the path GitHub sets: absent on a local run, and one that cannot be read is no exemption. */
export function eventAt(path: string | undefined): unknown {
  if (path === undefined || path === "") return undefined;
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
    return raw;
  } catch {
    return {};
  }
}

/**
 * Whether the event is this repository's own pull request — or there is no event at all, when the branch rule alone
 * decides as it always has. A fork may carry the same branch name, so the head repository is compared with the base.
 */
export const ownRepo = (payload: unknown): boolean => {
  if (payload === undefined) return true;
  const parsed = event.safeParse(payload);
  if (!parsed.success) return false;
  const head = parsed.data.pull_request?.head.repo.full_name;
  return head === undefined || head === parsed.data.repository.full_name;
};

/** The release branch, exempted: `release/next`, nothing pending, a version moved, and our own pull request. */
export const releaseExemption = (input: {
  readonly head: string;
  readonly pending: number;
  readonly before: Versions;
  readonly now: Versions;
  readonly payload: unknown;
}): boolean => ownRepo(input.payload) && isReleaseBranch(input.head, input.pending, input.before, input.now);
