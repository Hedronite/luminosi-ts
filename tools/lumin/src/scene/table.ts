// The scene operations of a checkout: every row, drawing included.
import { renderOperation } from "./render.js";
import { operationsWith, type Operation } from "./rows.js";

export type { Operation } from "./rows.js";

export const operations: readonly Operation[] = operationsWith(renderOperation);

/** The row of a name, or undefined. */
export const operationNamed = (name: string): Operation | undefined =>
  operations.find((operation) => operation.name === name);
