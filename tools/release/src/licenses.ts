// What each package ships that is not ours, and so what its license expression and its notice files must be.
// Nothing here states a license: each comes from the record kept beside the work (assets/vendor/*/vendor.json, an asset's
// `origin`, a look's credit), and each notice is compared with the text the repository vendored.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lookCredits } from "@hedronite/lts-core";
import { loadRegistry } from "@hedronite/lts-registry";
import { z } from "zod";
import { filesUnder, matchesGlob, readPin } from "tool-vendor/pin";
import { entryFor } from "tool-vendor/policy";
import { resolveVendor } from "tool-vendor/resolve";
import type { Packed } from "./pack.js";
import { root } from "./packages.js";
import { licenseTerms } from "./spdx.js";

const vendorDir = join(root, "assets/vendor");

/** The expression of our own code. */
const ours = "Apache-2.0 OR MIT";

/** The packages whose contents are only other people's work (icons as data, and a line of type re-exports). */
const thirdPartyOnly: Readonly<Record<string, { readonly vendor: string; readonly files: string }>> = {
  "icons-coreui": { vendor: "coreui-icons", files: "svg/free/*.svg" },
  "icons-famicons": { vendor: "famicons", files: "src/svg/*.svg" },
  "icons-isocons": { vendor: "isocons", files: "svg/**" },
  "icons-lucide": { vendor: "lucide", files: "icons/*.svg" },
  "icons-stash": { vendor: "stash-icons", files: "packages/*/src/*Icon.tsx" },
};

/** Vendored data our own packages carry outside any asset's `origin`: the font strokes the `text` shape draws. */
const carried: readonly { readonly folder: string; readonly vendor: string; readonly files: string }[] = [
  { folder: "objects", vendor: "hershey-fonts", files: "hershey-fonts/rowmans.jhf" },
];

/** The notice file of each credited color scheme, by look id. A look credited later must be added here, with its text. */
const schemeNotices: Readonly<Record<string, string>> = {
  catppuccin: "catppuccin",
  everforest: "everforest",
  "flexoki-light": "flexoki",
  gruvbox: "gruvbox",
  kanagawa: "kanagawa",
  nord: "nord",
  "rose-pine": "rose-pine",
  "tokyo-night": "tokyo-night",
};

/** The license ids the vendored record gives the files of a folder that match the pattern. Throws if the cache is not fetched. */
export function licensesOf(vendor: string, pattern: string): readonly string[] {
  const pin = readPin(vendorDir, vendor);
  const found = resolveVendor(vendor, { vendorDir, env: process.env });
  if (!found.ok) throw new Error(found.error);
  const licenses = pin?.licenses;
  if (licenses === undefined) throw new Error(`assets/vendor/${vendor}/vendor.json declares no licenses`);
  const files = filesUnder(found.dir).filter((file) => matchesGlob(pattern, file));
  if (files.length === 0) throw new Error(`assets/vendor/${vendor}: nothing matches ${pattern}`);
  return [...new Set(files.map((file) => entryFor(licenses, file)?.spdx ?? `undeclared:${file}`))].sort();
}

/** A text the tarball must carry word for word. */
interface Notice {
  readonly file: string;
  /** The repository's copy of the text, or undefined for a text fetched from upstream, which has no second copy here. */
  readonly text: string | undefined;
}

const read = (path: string): string => readFileSync(join(root, path), "utf8");

/** The distribution's COPYING covers its GPL C library too, which is not vendored: only its Hershey section is the notice. */
export function hersheySection(copying: string): string {
  const lines = copying.split("\n");
  const start = lines.findLastIndex((line) => line.trim() === "Hershey fonts (hershey-fonts/*.jhf) license");
  if (start < 0) throw new Error("COPYING has no Hershey fonts section");
  const end = lines.findIndex((line, at) => at > start && line.startsWith("-----"));
  return `${lines.slice(start, end < 0 ? lines.length : end).join("\n").trimEnd()}\n`;
}

const vendorText = (vendor: string): string =>
  vendor === "hershey-fonts" ? hersheySection(read("assets/vendor/hershey-fonts/COPYING")) : read(`assets/vendor/${vendor}/LICENSE`);

export interface Expected {
  /** The AND terms of the package's license expression, sorted. */
  readonly terms: readonly string[];
  readonly notices: readonly Notice[];
  /** The package ships other people's work, so it carries a CREDITS.md. */
  readonly credits: boolean;
}

const ownTexts = (): readonly Notice[] => ["LICENSE", "LICENSE-APACHE", "LICENSE-MIT"].map((file) => ({ file, text: read(file) }));

/** What a package's tarball must say and carry, worked out from what it ships. */
export function expectedOf(folder: string): Expected {
  const pure = thirdPartyOnly[folder];
  if (pure !== undefined) {
    return { terms: licensesOf(pure.vendor, pure.files), notices: [{ file: "LICENSE", text: vendorText(pure.vendor) }], credits: true };
  }
  // Assets ported or adopted into this package; "inspired by" copies nothing and stays in the repository's CREDITS.md.
  const ported = loadRegistry()
    .list()
    .filter((asset) => asset.package === `@hedronite/lts-${folder}`)
    .flatMap(({ origin }) => (origin === undefined || origin.relation === "inspired" ? [] : [{ vendor: origin.vendor, files: origin.path }]));
  const data = [...ported, ...carried.filter((one) => one.folder === folder)];
  const ids = data.flatMap(({ vendor, files }) => licensesOf(vendor, files));
  const notices: Notice[] = data.map(({ vendor }) => ({ file: `licenses/${vendor}.txt`, text: vendorText(vendor) }));
  if (folder === "tokens") {
    // The looks: Omarchy's palettes, and the color schemes they port.
    const credited = Object.values(lookCredits);
    ids.push("MIT", ...credited.map((credit) => credit.license));
    notices.push(
      { file: "licenses/omarchy.txt", text: read("assets/src/looks/omarchy/LICENSE") },
      ...credited.map((credit) => ({ file: `licenses/${schemeNotices[credit.subject] ?? `no-notice-for-${credit.subject}`}.txt`, text: undefined })),
    );
  }
  return { terms: [...new Set([ours, ...ids])].sort(), notices: [...ownTexts(), ...notices], credits: ids.length > 0 };
}

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** A file of a license, or a notice: what a tarball may carry only if something calls for it. */
const isLicenseText = (file: string): boolean => file.startsWith("licenses/") || file.startsWith("LICENSE");

/**
 * Everything wrong with a packed package's license and notices; an empty list is a pass. `fetched` holds the sha256 of each text
 * that has no copy elsewhere in the repository to compare with.
 */
export function licenseProblems({ folder, manifest, files, dir }: Packed, expected: Expected, fetched: Readonly<Record<string, string>>): readonly string[] {
  const { license } = z.looseObject({ license: z.string() }).parse(manifest);
  const problems: string[] = [];
  const terms = licenseTerms(license);
  if (terms?.join(" AND ") !== expected.terms.join(" AND ")) {
    problems.push(`license "${license}" does not match what it ships: ${expected.terms.map((term) => (term.includes(" OR ") ? `(${term})` : term)).join(" AND ")}`);
  }
  for (const notice of expected.notices) {
    if (!files.includes(notice.file)) {
      problems.push(`${notice.file} is not in the tarball`);
      continue;
    }
    const text = readFileSync(join(dir, notice.file), "utf8");
    const same = notice.text === undefined ? sha256(text) === fetched[notice.file] : text === notice.text;
    if (!same) problems.push(`${notice.file} is not the text ${notice.text === undefined ? "that was fetched" : "the repository holds"}`);
  }
  const called = new Set(expected.notices.map((notice) => notice.file));
  problems.push(...files.filter((file) => isLicenseText(file) && !called.has(file)).map((file) => `${file} is a license text nothing it ships calls for`));
  if (files.includes("CREDITS.md") !== expected.credits) problems.push(expected.credits ? "no CREDITS.md" : "a CREDITS.md with nothing to credit");
  return problems.map((problem) => `packages/${folder}: ${problem}`);
}
