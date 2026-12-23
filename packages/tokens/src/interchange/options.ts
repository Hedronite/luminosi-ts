export type InterchangeExportOptions = {
  /** When false, omit the shared scales group from exports. Default true. */
  readonly includeScales?: boolean;
};

export type InterchangeImportOptions = {
  /** When true, reject any contrast repair (throws InterchangeContrastError). */
  readonly strict?: boolean;
};
