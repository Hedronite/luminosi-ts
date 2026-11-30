/**
 * Four curves, named for the move each one serves. Every curve keeps its control points' y inside [0, 1]:
 * nothing here overshoots or bounces, because a bounce is a motion decision for the interface to justify,
 * not a token to reach for. `linear` is deliberately absent — a progress bar is the one place it belongs, and
 * it says so at the call site.
 */
export const easing = {
  /** The default: anything that moves and stays. */
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  /** Something appearing: decelerating in. */
  enter: "cubic-bezier(0, 0, 0.2, 1)",
  /** Something leaving: accelerating out. */
  exit: "cubic-bezier(0.4, 0, 1, 1)",
  /** A deliberate, larger move: a sheet, a view change. */
  emphasized: "cubic-bezier(0.4, 0, 0.2, 1)",
} as const satisfies Readonly<Record<string, string>>;

export type EasingName = keyof typeof easing;
