/** Corner radii in rem, smallest to largest. */
export const radius = { sm: 0.25, md: 0.5, lg: 0.75, xl: 1 } as const;

/** Motion durations in milliseconds. Pair every animation with prefers-reduced-motion. */
export const duration = { fast: 120, base: 200, slow: 320 } as const;

// Each scale lives in a module of its own so a page that reads one does not pay for the others: the package's
// JS is side-effect free, so an import of `radius` alone still costs only `radius`.
export { type, type TypeStep, type TypeStepName } from "./scales/type.js";
export { spacing, type SpacingStepName } from "./scales/spacing.js";
export { elevation, type ElevationName } from "./scales/elevation.js";
export { easing, type EasingName } from "./scales/easing.js";
