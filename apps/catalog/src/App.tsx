import { assetKinds, type AssetMeta } from "@hedronite/lts-core";
import { Search } from "@hedronite/lts-icons/react";
import { filterAssets, kindCounts, type KindFilter } from "@hedronite/lts-registry";
import { presets, presetsByCategory } from "@hedronite/lts-tokens";
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AssetPreview } from "./AssetPreview";
import { Growth } from "./Growth";
import { byNewest } from "./growthDays";
import { PresetContext, usePresetState } from "./look";
import { registry } from "./registry";

// The playground starts its lazy chunk after the window load event, once the page shell has painted.
function waitForLoad(res: () => void): void {
  if (document.readyState === "complete") window.setTimeout(res, 100);
  else window.addEventListener("load", () => window.setTimeout(res, 100), { once: true });
}
const Playground = lazy(async () => {
  await new Promise<void>(waitForLoad);
  return { default: (await import("./Playground")).Playground };
});
const IconPacks = lazy(() => import("./IconPacks").then((module) => ({ default: module.IconPacks })));
const OpenSource = lazy(() => import("./OpenSource").then((module) => ({ default: module.OpenSource })));
const Looks = lazy(() => import("./Looks").then((module) => ({ default: module.Looks })));
const Effects = lazy(() => import("./Effects").then((module) => ({ default: module.Effects })));
// The gallery's first paint has no dialog: its code loads with the first asset opened, or with a link to one.
const DetailDialog = lazy(() => import("./DetailDialog").then((module) => ({ default: module.DetailDialog })));
type View = "assets" | "icons" | "looks" | "effects" | "open-source" | "playground" | "growth";
/** The views, in nav order, with the URL parameters each one owns (cleared when another view opens). */
const views: readonly { readonly id: View; readonly label: string; readonly params: readonly string[] }[] = [
  { id: "assets", label: "Assets", params: [] },
  { id: "icons", label: "Icons", params: ["pack"] },
  { id: "looks", label: "Looks", params: [] },
  { id: "effects", label: "Effects", params: [] },
  { id: "open-source", label: "Open source", params: ["set", "item", "page"] },
  { id: "playground", label: "Playground", params: ["scene"] },
  { id: "growth", label: "Growth", params: [] },
];
const allAssets = registry.list();

const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
const kindLabel = (kind: KindFilter): string =>
  kind === "all" ? "All" : `${kind[0]?.toUpperCase() ?? ""}${kind.slice(1)}s`;

const toggle =
  "rounded-lg border border-line px-3 py-2 text-sm aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** A lazy view or dialog whose chunk never arrived: the rest of the catalog stays usable, and the one way back is a reload. */
class LazyFailure extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mt-6 rounded-xl border border-line p-4 text-sm">
        <p>This part of the catalog did not load.</p>
        <button
          type="button"
          onClick={() => {
            window.location.reload();
          }}
          className={`${toggle} mt-3`}
        >
          Reload
        </button>
      </div>
    );
  }
}

function initialView(): View {
  const view = new URLSearchParams(window.location.search).get("view");
  // "icon-packs" was the Icons view's name before the core set joined it; old links still work.
  if (view === "icon-packs") return "icons";
  return views.find((option) => option.id === view)?.id ?? "assets";
}

function initialSelection(): AssetMeta | undefined {
  return registry.get(new URLSearchParams(window.location.search).get("asset") ?? "");
}

export function App() {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [selected, setSelected] = useState<AssetMeta | undefined>(initialSelection);
  const [preset, setPreset] = usePresetState();
  const [view, setView] = useState<View>(initialView);
  const [newest, setNewest] = useState(false);
  const [startPack, setStartPack] = useState<string | undefined>(undefined);
  const opener = useRef<HTMLElement | null>(null);
  // Once an asset has been shown the dialog stays mounted, so closing it and opening another keep what it holds.
  const [dialogUsed, setDialogUsed] = useState(selected !== undefined);
  if (selected !== undefined && !dialogUsed) setDialogUsed(true);

  const results = useMemo(() => {
    const matches = filterAssets(allAssets, { text, kind });
    return newest ? byNewest(matches) : matches;
  }, [text, kind, newest]);
  // Stepping walks the visible results, or everything when the selection came from a deep link outside them.
  const stepList = selected !== undefined && results.includes(selected) ? results : allAssets;
  const index = selected === undefined ? -1 : stepList.indexOf(selected);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (selected === undefined) url.searchParams.delete("asset");
    else url.searchParams.set("asset", selected.id);
    if (view === "assets") url.searchParams.delete("view");
    else url.searchParams.set("view", view);
    const own = views.find((option) => option.id === view)?.params ?? [];
    for (const param of views.flatMap(({ params }) => params)) if (!own.includes(param)) url.searchParams.delete(param);
    window.history.replaceState(null, "", url);
  }, [selected, view]);

  const show = (next: View): void => {
    setView(next);
    window.scrollTo({ top: 0 });
  };

  const open = (meta: AssetMeta, trigger: HTMLElement): void => {
    opener.current = trigger;
    setSelected(meta);
  };

  const close = (): void => {
    setSelected(undefined);
    opener.current?.focus();
  };

  const step = (direction: -1 | 1): void => {
    const next = stepList[(index + direction + stepList.length) % stepList.length];
    if (next !== undefined) setSelected(next);
  };

  return (
    <PresetContext value={preset}>
      <div className="min-h-screen bg-surface text-fg">
        <header>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 sm:px-8">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">LuminosiTS catalog</h1>
              <p className="hidden text-sm text-fg-muted sm:block">
                {plural(allAssets.length, "asset")}, typed and importable.
              </p>
            </div>
            <div className="flex min-w-0 items-center gap-2 text-sm text-fg-muted">
              <label htmlFor="look-select">Look</label>
              <select
                id="look-select"
                value={preset.id}
                onChange={(event) => {
                  const next = presets.find((option) => option.id === event.target.value);
                  if (next !== undefined) setPreset(next);
                }}
                className="min-w-0 max-w-48 rounded-md border border-line bg-surface-raised px-2 py-1 text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {presetsByCategory().map(({ category, presets: group }) => (
                  <optgroup key={category.id} label={category.name}>
                    {group.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                        {option.scheme === undefined ? "" : option.scheme === "dark" ? " (dark)" : " (light)"}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>
        </header>
        {/* Only the views stay pinned, so a phone keeps most of its screen. They scroll sideways in one row rather than wrapping. */}
        <nav
          aria-label="Views"
          className="sticky top-0 z-10 mt-2 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80"
        >
          <div className="mx-auto max-w-6xl overflow-x-auto px-4 sm:px-8 [scrollbar-width:none]">
            <ul className="flex gap-1 py-2">
              {views.map((option) => (
                <li key={option.id} className="shrink-0">
                  <button
                    type="button"
                    aria-pressed={view === option.id}
                    onClick={() => {
                      show(option.id);
                    }}
                    className={`${toggle} whitespace-nowrap`}
                  >
                    {option.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </nav>
        <main className="mx-auto max-w-6xl px-4 pb-12 pt-2 sm:px-8">
          <LazyFailure key={view}>
            {view === "playground" ? (
              <Suspense fallback={<p className="mt-6 text-fg-muted">Loading the playground…</p>}>
                <Playground />
              </Suspense>
            ) : view === "growth" ? (
              <Growth assets={allAssets} onOpen={open} />
            ) : view === "icons" ? (
              <Suspense fallback={<p className="mt-6 text-fg-muted">Loading the icons…</p>}>
                <IconPacks startPack={startPack} />
              </Suspense>
            ) : view === "looks" ? (
              <Suspense fallback={<p className="mt-6 text-fg-muted">Loading the looks…</p>}>
                <Looks current={preset} onPick={setPreset} />
              </Suspense>
            ) : view === "effects" ? (
              <Suspense fallback={<p className="mt-6 text-fg-muted">Loading the effects…</p>}>
                <Effects shaders={allAssets.filter((meta) => meta.kind === "shader")} />
              </Suspense>
            ) : view === "open-source" ? (
              <Suspense fallback={<p className="mt-6 text-fg-muted">Loading the open-source material…</p>}>
                <OpenSource
                  onBrowsePack={(packId) => {
                    setStartPack(packId);
                    show("icons");
                  }}
                  onOpenAsset={open}
                />
              </Suspense>
            ) : (
              <>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <search className="relative min-w-0 basis-60 flex-1">
                    <label htmlFor="asset-search" className="sr-only">
                      Search assets
                    </label>
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-fg-muted">
                      <Search size={18} />
                    </span>
                    <input
                      id="asset-search"
                      type="search"
                      value={text}
                      onChange={(event) => {
                        setText(event.target.value);
                      }}
                      placeholder="Search by name or tag"
                      className="w-full rounded-lg border border-line bg-transparent py-2 pl-10 pr-3 placeholder:text-fg-muted focus-visible:outline-2 focus-visible:outline-accent"
                    />
                  </search>

                  <label className="flex min-h-6 items-center gap-2 text-sm text-fg-muted">
                    <input
                      type="checkbox"
                      checked={newest}
                      onChange={(event) => {
                        setNewest(event.target.checked);
                      }}
                      className="accent-accent"
                    />
                    Newest first
                  </label>

                  <div role="group" aria-label="Filter by kind" className="flex flex-wrap gap-1">
                    {[["all", allAssets.length] as const, ...kindCounts(allAssets, assetKinds)].map(
                      ([value, count]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={kind === value}
                          onClick={() => {
                            setKind(value);
                          }}
                          className={toggle}
                        >
                          {kindLabel(value)} <span className="tabular-nums">{count}</span>
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <p aria-live="polite" className="mt-4 text-sm text-fg-muted">
                  {results.length === allAssets.length ? "" : plural(results.length, "result")}
                </p>

                {allAssets.length === 0 ? (
                  <p className="mt-4 text-fg-muted">No assets yet. They appear here as packages register them.</p>
                ) : results.length === 0 ? (
                  <p className="mt-4 text-fg-muted">Nothing matches “{text}”.</p>
                ) : (
                  <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3 sm:gap-4">
                    {results.map((meta) => (
                      <li key={meta.id}>
                        <button
                          type="button"
                          onClick={(event) => {
                            open(meta, event.currentTarget);
                          }}
                          className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-line p-3 text-center hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          <AssetPreview meta={meta} size={meta.kind === "icon" ? 32 : 56} />
                          <span className="w-full min-w-0 truncate px-1 text-sm" title={meta.name}>
                            {meta.name}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </LazyFailure>
        </main>
        {dialogUsed ? (
          <LazyFailure>
            <Suspense fallback={null}>
              <DetailDialog
                meta={selected}
                onClose={close}
                onStep={step}
                position={index < 0 ? "" : `${String(index + 1)} / ${String(stepList.length)}`}
              />
            </Suspense>
          </LazyFailure>
        ) : null}
      </div>
    </PresetContext>
  );
}
