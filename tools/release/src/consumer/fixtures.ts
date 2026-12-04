// What the consumer test adds with the installed `lumin`: one asset of every kind, two of them someone else's work.

export const added = [
  { id: "alert", kind: "icon" },
  { id: "archimedean-cuboctahedron", kind: "primitive" },
  { id: "ceramic", kind: "material" },
  { id: "crystal-cluster", kind: "object" },
  { id: "soap-film", kind: "shader", upstream: "github.com/ttillberg/codevember-2026" },
  { id: "crt", kind: "effect", upstream: "github.com/MengTo/threeui" },
  { id: "scene-dusk", kind: "scene" },
] as const;

/** Entries that need a browser global to be imported at all, and the one stubbed for each. Logged as a follow-up. */
export const needsStub: Readonly<Record<string, "HTMLElement">> = {
  "@hedronite/lts-scene/element": "HTMLElement",
};

/** Exports that are not modules: they have to resolve, not to import. */
export const notModules: ReadonlySet<string> = new Set(["@hedronite/lts-tokens/theme.css"]);
