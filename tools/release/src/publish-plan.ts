// What a publish would send, and in what order, decided from the packed manifests alone.

export interface Tarball {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly private?: boolean | undefined;
  readonly dependencies?: Readonly<Record<string, string>> | undefined;
  readonly peerDependencies?: Readonly<Record<string, string>> | undefined;
}

/** The smallest npm that can publish through trusted publishing. */
export const trustedPublishingNpm = [11, 5, 1] as const;

export function npmIsTooOld(version: string): boolean {
  const parts = version
    .trim()
    .split(".")
    .map((part) => Number.parseInt(part, 10));
  for (const [at, least] of trustedPublishingNpm.entries()) {
    const part = parts[at] ?? 0;
    if (!Number.isInteger(part) || part < least) return true;
    if (part > least) return false;
  }
  return false;
}

/**
 * The tarballs in the order to send them: each after the others it depends on. Throws, before anything is sent, if one is
 * private, if there is none, or if they depend on each other in a circle.
 */
export function publishOrder(tarballs: readonly Tarball[]): readonly Tarball[] {
  if (tarballs.length === 0) throw new Error("no tarball to publish");
  const barred = tarballs.filter((one) => one.private === true).map((one) => one.name);
  if (barred.length > 0) throw new Error(`refusing to publish private packages: ${barred.sort().join(", ")}`);
  const byName = new Map(tarballs.map((one) => [one.name, one]));
  const done = new Set<string>();
  const order: Tarball[] = [];
  const place = (one: Tarball, above: readonly string[]): void => {
    if (done.has(one.name)) return;
    if (above.includes(one.name)) throw new Error(`packages depend on each other: ${[...above, one.name].join(" → ")}`);
    for (const dependency of Object.keys({ ...one.dependencies, ...one.peerDependencies }).sort()) {
      const own = byName.get(dependency);
      if (own !== undefined) place(own, [...above, one.name]);
    }
    done.add(one.name);
    order.push(one);
  };
  for (const one of [...tarballs].sort((a, b) => (a.name < b.name ? -1 : 1))) place(one, []);
  return order;
}

/** The command that sends one tarball. Packing is never npm's: it would leave workspace ranges in the manifest. */
export const publishCommand = (file: string): readonly string[] => [
  "npm",
  "publish",
  file,
  "--provenance",
  "--access",
  "public",
];
