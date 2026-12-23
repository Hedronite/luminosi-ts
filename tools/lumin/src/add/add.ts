import type { AssetMeta } from "@hedronite/lts-core";
import { fail, ok, type Envelope } from "../envelope.js";
import { applyPlan } from "./write.js";
import { resolveConsumerDir } from "./guard.js";
import { planAdd, type AddPlan } from "./plan.js";

export type LuminAddInput = {
  readonly id: string;
  readonly dir: string;
  readonly dryRun: boolean;
  readonly force: boolean;
};

export type LuminAddContext = {
  readonly repoRoot: string;
};

export type LuminAddData = {
  readonly id: string;
  readonly kind: AssetMeta["kind"];
  readonly dir: string;
  readonly dryRun: boolean;
  readonly files: readonly { readonly path: string; readonly bytes: number; readonly kind: string }[];
  readonly peerDependencies: Readonly<Record<string, string>>;
  readonly creditsBytes: number;
};

const command = "lumin add";

export function luminAdd(input: LuminAddInput, ctx: LuminAddContext): Envelope {
  let plan: AddPlan;
  try {
    plan = planAdd(input.id, ctx.repoRoot);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("unknown asset")) return fail(command, "unknown_asset", message);
    return fail(command, "failed", message);
  }

  const root = resolveConsumerDir(input.dir, input.dryRun);
  plan = { ...plan, dir: root };

  try {
    applyPlan(plan.files, root, input.dryRun, input.force);
  } catch (error: unknown) {
    if (isExistsError(error)) {
      return fail(command, "exists", error instanceof Error ? error.message : "file exists");
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("escapes consumer") || message.includes("path traversal")) {
      return fail(command, "failed", message);
    }
    return fail(command, "failed", message);
  }

  const credits = plan.files.find((file) => file.kind === "credits");
  return ok(command, {
    id: plan.asset.id,
    kind: plan.asset.kind,
    dir: root,
    dryRun: input.dryRun,
    files: plan.files.map((file) => ({ path: file.rel, bytes: file.bytes, kind: file.kind })),
    peerDependencies: plan.peerDependencies,
    creditsBytes: credits?.bytes ?? 0,
  });
}

function isExistsError(error: unknown): error is { kind: "exists" } {
  if (typeof error !== "object" || error === null || !("kind" in error)) return false;
  const kind = Reflect.get(error, "kind");
  return kind === "exists";
}

export { planAdd };
