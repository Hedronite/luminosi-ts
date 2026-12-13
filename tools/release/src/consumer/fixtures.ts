// What the consumer test adds with the installed `lumin`: every asset the registry registers, on both runtimes.
import { vendorCredits, type AssetKind } from "@hedronite/lts-core";
import { loadRegistry } from "@hedronite/lts-registry";

/** One asset the consumer adds, and the address of the work its CREDITS.md has to name, when it is credited work. */
export interface AddedAsset {
  readonly id: string;
  readonly kind: AssetKind;
  readonly upstream?: string;
}

/** Every registered asset, in registration order: the bar is all of them, on Node and on Bun. */
export const added: readonly AddedAsset[] = loadRegistry()
  .list()
  .map((asset) => {
    const vendor = asset.origin === undefined ? undefined : vendorCredits[asset.origin.vendor];
    return { id: asset.id, kind: asset.kind, ...(vendor === undefined ? {} : { upstream: vendor.source }) };
  });

/** Exports that are not modules: they have to resolve, not to import. */
export const notModules: ReadonlySet<string> = new Set(["@hedronite/lts-tokens/theme.css"]);
