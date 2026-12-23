import { afterEach, describe, expect, it, vi } from "vitest";
import HeadroomReporter, { FAIL_AT, headroom, violations, WARN_AT, type Reported, type Seen } from "./headroom.js";

describe("headroom", () => {
  it("is ok below 70% of a test's limit, warns from 70% and fails from 85%", () => {
    expect(headroom(3495, 5000)).toEqual({ ratio: 0.699, level: "ok" });
    expect(headroom(3500, 5000)).toEqual({ ratio: WARN_AT, level: "warn" });
    expect(headroom(4245, 5000)).toEqual({ ratio: 0.849, level: "warn" });
    expect(headroom(4250, 5000)).toEqual({ ratio: FAIL_AT, level: "fail" });
  });

  it("reads the two lines in order, so nothing fails without having warned first", () => {
    expect(FAIL_AT).toBeGreaterThan(WARN_AT);
    for (const duration of [4250, 4500, 5000]) expect(headroom(duration, 5000).level).toBe("fail");
    for (const duration of [3500, 4000, 4249]) expect(headroom(duration, 5000).level).toBe("warn");
  });

  it("never fails a test on a limit it cannot trust: zero, negative, NaN and infinite limits are ok", () => {
    for (const timeout of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(headroom(9000, timeout)).toEqual({ ratio: 0, level: "ok" });
    expect(headroom(Number.NaN, 5000)).toEqual({ ratio: 0, level: "ok" });
    expect(headroom(Number.POSITIVE_INFINITY, 5000)).toEqual({ ratio: 0, level: "ok" });
    // A negative duration is a clock's mistake, not a fast test: it reads as no time used rather than as a pass at the top.
    expect(headroom(-5, 5000)).toEqual({ ratio: 0, level: "ok" });
  });

  it("scales with a test's own longer limit, so a slow test that asked for time is not failed for using it", () => {
    expect(headroom(20_000, 30_000).level).toBe("ok");
    expect(headroom(21_000, 30_000).level).toBe("warn");
    expect(headroom(25_500, 30_000).level).toBe("fail");
    expect(headroom(20_000, 300_000).level).toBe("ok");
  });
});

describe("violations", () => {
  const seen = (name: string, ratio: number): Seen => ({
    file: "x.test.ts",
    name,
    duration: ratio * 1000,
    timeout: 1000,
    ratio,
  });

  it("keeps the tests at or past the failing line, and drops the warnings below it", () => {
    expect(
      violations([seen("ok", 0.2), seen("warn", 0.7), seen("fail", 0.85), seen("past", 1.2)]).map((one) => one.name),
    ).toEqual(["fail", "past"]);
    expect(violations([])).toEqual([]);
  });
});

describe("HeadroomReporter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The shape `vitest/node` hands the reporter: state on the result, duration on the diagnostic.
  const reported = (name: string, duration: number, timeout?: number): Reported => ({
    fullName: name,
    module: { relativeModuleId: "src/example.test.ts" },
    options: { timeout },
    result: () => ({ state: "passed" }),
    diagnostic: () => ({ duration }),
  });

  it("says nothing of a test that used little of its limit", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reporter = new HeadroomReporter();
    reporter.onTestCaseResult(reported("a quick one", 120));
    reporter.onTestRunEnd();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("warns in one line, naming the file, the test and the share it used, and does not fail the run for it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const reporter = new HeadroomReporter();
    reporter.onTestCaseResult(reported("a slow one", 4000));
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      "headroom warn: src/example.test.ts § a slow one: 4000 / 5000 ms (80%)",
    ]);
    reporter.onTestRunEnd();
  });

  it("reads a test that asked for longer against its own limit, and a failed or unfinished one not at all", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const reporter = new HeadroomReporter();
    reporter.onTestCaseResult(reported("asked for a minute", 20_000, 60_000));
    expect(warn).not.toHaveBeenCalled();
    reporter.onTestCaseResult({ ...reported("a failure", 9_000), result: () => ({ state: "failed" }) });
    reporter.onTestCaseResult({ ...reported("not finished", 0), diagnostic: () => undefined });
    expect(warn).not.toHaveBeenCalled();
  });

  it("names a test at or past 85% as a failure, which is what fails the run at its end", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reporter = new HeadroomReporter();
    // The run's own exit code is proven by the planted 4.5 s run recorded in READY, never by setting it inside a test.
    reporter.onTestCaseResult(reported("a failing one", 4500));
    expect(error.mock.calls.map((call) => String(call[0]))).toEqual([
      "headroom fail: src/example.test.ts § a failing one: 4500 / 5000 ms (90%)",
    ]);
  });
});
