// What either host answers with, as far as the two are compared.

/** What a body is: the app's index page, the file asked for, nothing, or a 404 page. */
export type Body = "index" | "file" | "empty" | "notFound" | "redirect";

export interface Answer {
  readonly status: number;
  readonly body: Body;
  /** The file whose bytes are sent, relative to the app's root with a leading `/`. */
  readonly file?: string;
  /** Where a redirect points. */
  readonly location?: string;
  /** Response headers by lower-case name. */
  readonly headers: Readonly<Record<string, string>>;
}

/** The headers the two hosts are held to. Anything else (Server, ETag, Cf-Ray, Content-Type) is each host's own. */
export const comparedHeaders = [
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "content-security-policy",
  "cache-control",
  "access-control-allow-origin",
] as const;

/** The path of a request: no query, no fragment. */
export const pathOf = (request: string): string => request.split(/[?#]/, 1)[0] ?? "/";
