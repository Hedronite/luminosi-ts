// A Vitest reporter that reads how much of its own limit each passing test used: a warning at 70%, and a failed run at 85%.
// R21 sat at 65-95% of 5 s for six runs before it failed (CLOSE §7), so the guard watches the headroom, not the pass.
//
// Loaded by path from the root `test` script (`--reporter=$(pwd)/tools/vitest/headroom.ts`), so it is outside every package
// that reports to it: it imports nothing and reads only what Vitest hands it.

/** Warn at 70% of a test's own limit and fail at 85%: the band the failing run was in for six runs before it broke. */
export const WARN_AT = 0.7;
export const FAIL_AT = 0.85;

/** What a test gets when neither the file nor the config says otherwise (Vitest's own default). */
const DEFAULT_TIMEOUT = 5000;

export interface Verdict {
  readonly ratio: number;
  readonly level: "ok" | "warn" | "fail";
}

/** A test that used more of its limit than the policy allows. */
export interface Seen {
  readonly file: string;
  readonly name: string;
  readonly duration: number;
  readonly timeout: number;
  readonly ratio: number;
}

/** The policy, pure: an unknown or non-positive limit never fails a test. */
export function headroom(duration: number, timeout: number): Verdict {
  if (!Number.isFinite(duration) || !Number.isFinite(timeout) || timeout <= 0) return { ratio: 0, level: "ok" };
  const ratio = Math.max(0, duration) / timeout;
  return { ratio, level: ratio >= FAIL_AT ? "fail" : ratio >= WARN_AT ? "warn" : "ok" };
}

/** What fails the run, separated from the act of failing it, so a test can ask without touching this process. */
export const violations = (seen: readonly Seen[]): readonly Seen[] => seen.filter((one) => one.ratio >= FAIL_AT);

/** What the reporter reads of a reported test: a `TestCase` from `vitest/node` satisfies it, and a literal does too. */
export interface Reported {
  readonly fullName: string;
  readonly module: { readonly relativeModuleId: string };
  readonly options: { readonly timeout: number | undefined };
  /** The state the test ended in; the duration is not here, and `diagnostic()` is where Vitest puts it. */
  result(): { readonly state: string };
  /** What the test took, in ms: undefined until it has finished. */
  diagnostic(): { readonly duration: number } | undefined;
}

/** Vitest's `onTestCaseResult` per passing test, and `onTestRunEnd` for the one thing a reporter may do about it: fail the run. */
export default class HeadroomReporter {
  #seen: Seen[] = [];

  onTestCaseResult(test: Reported): void {
    if (test.result().state !== "passed") return;
    const duration = test.diagnostic()?.duration;
    if (duration === undefined) return;
    const timeout = test.options.timeout ?? DEFAULT_TIMEOUT;
    const verdict = headroom(duration, timeout);
    if (verdict.level === "ok") return;
    const seen = { file: test.module.relativeModuleId, name: test.fullName, duration, timeout, ratio: verdict.ratio };
    this.#seen.push(seen);
    const line = `headroom ${verdict.level}: ${seen.file} § ${seen.name}: ${String(Math.round(seen.duration))} / ${String(timeout)} ms (${String(Math.round(seen.ratio * 100))}%)`;
    if (verdict.level === "fail") console.error(line);
    else console.warn(line);
  }

  onTestRunEnd(): void {
    const failed = violations(this.#seen);
    if (failed.length === 0) return;
    console.error(
      `headroom: ${String(failed.length)} test(s) at or past ${String(FAIL_AT * 100)}% of their own limit; raise the timeout or make the test faster.`,
    );
    process.exitCode = 1;
  }
}
