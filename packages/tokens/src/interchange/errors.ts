import type { ZodError } from "zod";
import type { ContrastReport } from "./contrastReport.js";

export class InterchangeValidationError extends Error {
  readonly format = "zod" as const;
  readonly issues: ZodError["issues"];

  constructor(cause: ZodError) {
    super("token interchange validation failed");
    this.name = "InterchangeValidationError";
    this.issues = cause.issues;
  }
}

export class InterchangeContrastError extends Error {
  readonly report: ContrastReport;

  constructor(report: ContrastReport, detail: string) {
    super(detail);
    this.name = "InterchangeContrastError";
    this.report = report;
  }
}
