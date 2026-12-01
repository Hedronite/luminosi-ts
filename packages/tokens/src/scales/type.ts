/**
 * A step of the type scale: a size in rem, the line box it sits in (also rem), and the unitless leading that
 * line box gives it (`lineBox / size`). Leading is unitless on purpose: it is a multiple of the reader's font
 * size, so text keeps its rhythm when someone turns their browser's default up.
 */
export interface TypeStep {
  /** Type size in rem. */
  readonly size: number;
  /** Line box in rem at the default 16 px root. */
  readonly lineBox: number;
  /** Unitless leading: the line box divided by the size. Always between 1 and 2 here. */
  readonly leading: number;
}

/**
 * Eight steps, 12 px to 36 px, the same sizes and leadings Tailwind 4 renders by default (its `text-xs` …
 * `text-4xl`), stated here so the scale can be governed: 12 px is the floor, nothing between the steps, and
 * a longer prose line keeps the step's own leading.
 */
export const type = {
  xs: { size: 0.75, lineBox: 1, leading: 1 / 0.75 },
  sm: { size: 0.875, lineBox: 1.25, leading: 1.25 / 0.875 },
  base: { size: 1, lineBox: 1.5, leading: 1.5 / 1 },
  lg: { size: 1.125, lineBox: 1.75, leading: 1.75 / 1.125 },
  xl: { size: 1.25, lineBox: 1.75, leading: 1.75 / 1.25 },
  "2xl": { size: 1.5, lineBox: 2, leading: 2 / 1.5 },
  "3xl": { size: 1.875, lineBox: 2.25, leading: 2.25 / 1.875 },
  "4xl": { size: 2.25, lineBox: 2.5, leading: 2.5 / 2.25 },
} as const satisfies Readonly<Record<string, TypeStep>>;

export type TypeStepName = keyof typeof type;
