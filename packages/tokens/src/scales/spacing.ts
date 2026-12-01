/**
 * Nine steps of a 4 px grid, named by their multiplier so a step and Tailwind's own numeric utility are the
 * same length: `spacing["4"]` is `p-4`, 1 rem, 16 px. Tailwind's `--spacing: 0.25rem` multiplier stays —
 * the named steps are the ones a review can ask for, and the grid is what makes "off the scale" sayable.
 *
 * The steps stop at 48 px: a 64 px gap is a layout decision, and the review should hear about it.
 */
export const spacing = {
  "1": 0.25,
  "2": 0.5,
  "3": 0.75,
  "4": 1,
  "5": 1.25,
  "6": 1.5,
  "8": 2,
  "10": 2.5,
  "12": 3,
} as const satisfies Readonly<Record<string, number>>;

export type SpacingStepName = keyof typeof spacing;
