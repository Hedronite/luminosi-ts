// The row shape both extractors produce: TSX elements by the TypeScript parser, astro templates by their own reader.
// It lives in its own module so neither extractor has to import the other.
export interface UiElement {
  readonly file: string;
  readonly line: number;
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string | true>>;
  /** The className, when it is a string literal or a template with literal parts (the parts joined by spaces). */
  readonly class: string;
  /** The element's own text children, trimmed and joined. */
  readonly text: string;
  /** Its children are only icons: <svg>, or a component whose name ends in Icon or comes from an icon module. */
  readonly iconOnly: boolean;
  /** The number of element children. */
  readonly children: number;
  /** Children that are expressions other than a string literal (`{name}`, `{items.map(…)}`): content the source can't show. */
  readonly dynamic: number;
  /** The tags of its element ancestors, nearest first. */
  readonly ancestors: readonly string[];
  /** This element's index in its file's rows, and its nearest element ancestor's (-1 at the top). */
  readonly index: number;
  readonly parent: number;
}
