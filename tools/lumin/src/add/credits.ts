import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AssetMeta } from "@hedronite/lts-core";
import { vendorCredits } from "@hedronite/lts-core";

export function buildCreditsSection(asset: AssetMeta, vendorSlugs: readonly string[], repoRoot: string): string {
  const lines: string[] = ["# Credits", "", "This bundle was copied from LuminosiTS with `lumin add`.", ""];
  if (asset.origin !== undefined) {
    const vendor = vendorCredits[asset.origin.vendor];
    lines.push(`## ${asset.name} (${asset.id})`);
    lines.push(`- Relation: ${asset.origin.relation}`);
    lines.push(`- Source path: ${asset.origin.path}`);
    if (asset.origin.license !== undefined) lines.push(`- License: ${asset.origin.license}`);
    if (vendor !== undefined) {
      lines.push(`- Work: ${vendor.work}`);
      lines.push(`- Upstream: ${vendor.source}`);
      lines.push(`- Credit: ${vendor.credit}`);
      lines.push(`- License: ${vendor.license}`);
    }
    lines.push("");
  }
  const originVendor = asset.origin?.vendor;
  for (const slug of vendorSlugs) {
    if (slug === originVendor) continue;
    const vendor = vendorCredits[slug];
    if (vendor === undefined) continue;
    lines.push(`## Vendor: ${slug}`);
    lines.push(`- Work: ${vendor.work}`);
    lines.push(`- Upstream: ${vendor.source}`);
    lines.push(`- Credit: ${vendor.credit}`);
    lines.push(`- License: ${vendor.license}`);
    lines.push("");
  }
  const rootCredits = tryRead(join(repoRoot, "CREDITS.md"));
  if (rootCredits !== undefined && asset.origin !== undefined) {
    const vendor = asset.origin.vendor;
    const snippet = rootCredits.split("\n").filter((line) => line.includes(vendor) || line.includes(asset.id));
    if (snippet.length > 0) {
      lines.push("## Repository credits (excerpt)");
      lines.push(...snippet);
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function mergeCredits(existing: string | undefined, incoming: string): string {
  if (existing === undefined || existing.trim() === "") return incoming;
  const blocks = new Set(existing.split("\n## ").map((block, index) => (index === 0 ? block : `## ${block}`).trim()));
  for (const block of incoming.split("\n## ")) {
    const normalized = block.startsWith("#") ? block.trim() : `## ${block.trim()}`;
    if (normalized.length > 0) blocks.add(normalized);
  }
  return `${[...blocks].join("\n\n")}\n`;
}

function tryRead(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
