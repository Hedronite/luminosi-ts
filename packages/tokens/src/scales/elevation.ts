/**
 * Four levels of lift, named for the surface each one raises, and built from the look's own colors: every
 * value is a `color-mix` of `var(--lts-fg)` or `var(--lts-line)`, so a shadow follows every preset and both
 * schemes with no per-look copy. Never a literal color — a shadow that hard-codes a gray is a palette that
 * leaks.
 *
 * `overlay` and `popover` carry a 1 px ring in `--lts-line` instead of a border: a lifted surface keeps an
 * edge against any backdrop, and the edge costs no layout.
 */
export const elevation = {
  /** A card: the smallest lift that separates a surface from the page. */
  raised: "0 1px 2px color-mix(in oklab, var(--lts-fg) 12%, transparent)",
  /** A dialog above the page, with a hairline so its edge survives a busy backdrop. */
  overlay:
    "0 8px 24px color-mix(in oklab, var(--lts-fg) 16%, transparent), 0 0 0 1px color-mix(in oklab, var(--lts-line) 100%, transparent)",
  /** A menu: above the page and above a dialog's content. */
  popover:
    "0 16px 40px color-mix(in oklab, var(--lts-fg) 20%, transparent), 0 0 0 1px color-mix(in oklab, var(--lts-line) 100%, transparent)",
  /** A panel that slides over the page. */
  sheet: "0 24px 64px color-mix(in oklab, var(--lts-fg) 24%, transparent)",
} as const satisfies Readonly<Record<string, string>>;

export type ElevationName = keyof typeof elevation;
