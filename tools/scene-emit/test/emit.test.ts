/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { migrate, sceneSchema } from "@hedronite/lts-scene";
import { toTsx, toVanilla } from "@hedronite/lts-scene/emit";
import { checkEmitted, fixtures, removeScratch, scratchDir } from "../src/harness.js";

// The emitted code, for every fixture document, is type-checked against the real packages (their built types). A planted
// id the packages do not have must fail it, so a pass means something.

const good = scratchDir("out");
const bad = scratchDir("out-bad");

afterAll(() => {
  removeScratch(good);
  removeScratch(bad);
});

/** A document whose motion is data: a turntable that turns with the scroll and rises once on the clock, and rests level. */
const turning = sceneSchema.parse({
  format: "lts-scene",
  version: 2,
  look: "neutral",
  seed: 0,
  nodes: [
    {
      id: "turntable",
      parent: null,
      position: [0, 0.6, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      asset: { kind: "primitive", id: "platonic-cube" },
      surface: { material: "metal" },
    },
  ],
  lights: { rig: "studio", intensity: 1 },
  environment: { kind: "studio" },
  camera: { position: [0, 1.6, 4.4], target: [0, 0, 0], fov: 40 },
  effects: [],
  ink: "look",
  tracks: [
    {
      id: "turn",
      target: "node.turntable.rotation",
      keyframes: [
        { time: 0, value: [0, 0, 0], easing: "linear" },
        { time: 4, value: [0, 6.2832, 0], easing: "linear" },
      ],
      driver: "scroll",
      trigger: "scroll-scrub",
    },
    {
      id: "rise",
      target: "node.turntable.position",
      keyframes: [
        { time: 0, value: [0, 0, 0], easing: "linear" },
        { time: 1, value: [0, 0.6, 0], easing: "linear" },
      ],
      driver: "time",
      trigger: "load",
    },
  ],
  clips: [
    { id: "turn-clip", tracks: ["turn"] },
    { id: "rise-clip", tracks: ["rise"] },
  ],
  rest: { "node.turntable.rotation": [0, 0, 0], "node.turntable.position": [0, 0, 0] },
});

/** Every `fixtures/*.json`, as a current document (an older one is migrated first). */
function documents() {
  return readdirSync(fixtures)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const result = migrate(readFileSync(join(fixtures, file), "utf8"));
      if (!result.ok) throw new Error(`${file}: ${JSON.stringify(result.issues)}`);
      return [basename(file, ".json"), result.scene] as const;
    });
}

describe("emitted code", () => {
  // Each way of writing a scene is checked by a compiler run of its own, and each planted id by one, so no test holds more than one run: a run
  // loads the types of three.js and the packages before it checks a line, and that is most of what it costs.
  it("type-checks for every fixture document, as React", () => {
    const files = new Map([
      ...documents().map(([name, scene]) => [`${name}.tsx`, toTsx(scene)] as const),
      ["motion.tsx", toTsx(turning)] as const,
    ]);
    expect(files.size).toBeGreaterThanOrEqual(6);
    const run = checkEmitted(good, files);
    expect(run.output).toBe("");
    expect(run.passed).toBe(true);
  }, 30_000);

  it("type-checks for every fixture document, as plain three.js", () => {
    const files = new Map([
      ...documents().map(([name, scene]) => [`${name}.vanilla.ts`, toVanilla(scene)] as const),
      ["motion.vanilla.ts", toVanilla(turning)] as const,
    ]);
    expect(files.size).toBeGreaterThanOrEqual(6);
    const run = checkEmitted(good, files);
    expect(run.output).toBe("");
    expect(run.passed).toBe(true);
  }, 30_000);

  /** A document that names an id of each kind that the packages do not have. */
  const planted = () =>
    sceneSchema.parse({
      format: "lts-scene",
      version: 2,
      tracks: [],
      clips: [],
      rest: {},
      look: "neutral",
      seed: 0,
      nodes: [
        {
          id: "a",
          parent: null,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          asset: { kind: "primitive", id: "platonic-cuboid" },
          surface: { material: "chrome" },
        },
        {
          id: "b",
          parent: null,
          position: [1, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          asset: { kind: "primitive", id: "platonic-cube" },
          surface: { shader: "no-such-shader" },
        },
      ],
      lights: { rig: "studio", intensity: 1 },
      environment: { kind: "studio" },
      camera: { position: [0, 0, 4], target: [0, 0, 0], fov: 35 },
      effects: [{ id: "no-such-effect" }],
      ink: "look",
    });

  it("fails to type-check plain three.js when the document names an id the packages do not have", () => {
    const vanilla = checkEmitted(bad, new Map([["bad.vanilla.ts", toVanilla(planted())]]));
    expect(vanilla.passed).toBe(false);
    expect(vanilla.output).toMatch(/platonic-cuboid/);
  }, 30_000);

  it("fails to type-check React when the document names an id the packages do not have", () => {
    const tsx = checkEmitted(bad, new Map([["bad.tsx", toTsx(planted())]]));
    expect(tsx.passed).toBe(false);
    expect(tsx.output).toMatch(/platonic-cuboid|chrome/);
  }, 30_000);

  it("type-checks React and plain three.js for gallery, dusk, noir, intensity, rotation, and CC0 HDRI rooms", () => {
    const envDocs = [
      ["gallery", { kind: "gallery", intensity: 1.2, rotation: 0.35 }],
      [
        "dusk",
        {
          kind: "dusk",
          intensity: 0.9,
          rotation: -0.5,
          hdri: { url: "https://example.com/dusk.hdr", license: "CC0-1.0", credit: "Poly Haven" },
        },
      ],
      ["noir", { kind: "noir", intensity: 1.6 }],
    ] as const;
    const files = new Map<string, string>();
    for (const [name, env] of envDocs) {
      const doc = sceneSchema.parse({ ...turning, tracks: [], clips: [], rest: {}, environment: env });
      files.set(`env-${name}.tsx`, toTsx(doc));
      files.set(`env-${name}.vanilla.ts`, toVanilla(doc));
    }
    const run = checkEmitted(good, files);
    expect(run.output).toBe("");
    expect(run.passed).toBe(true);
  }, 30_000);

  it("type-checks React and plain three.js for stage quality across full and lite tiers", () => {
    const docs = [
      [
        "full",
        {
          quality: "full",
          shadows: { enabled: true, catcher: true },
          bloom: { enabled: true },
          dof: { enabled: true },
          toneMapping: "agx",
          exposure: 1.2,
        },
      ],
      ["look-tokens", { quality: "full", shadows: { enabled: true, catcher: false }, bloom: { enabled: true } }],
      [
        "lite",
        {
          quality: "lite",
          shadows: { enabled: true, catcher: true },
          bloom: { enabled: true },
          dof: { enabled: true },
        },
      ],
    ] as const;
    const files = new Map<string, string>();
    for (const [name, stage] of docs) {
      const doc = sceneSchema.parse({ ...turning, tracks: [], clips: [], rest: {}, stage });
      files.set(`stage-${name}.tsx`, toTsx(doc));
      files.set(`stage-${name}.vanilla.ts`, toVanilla(doc));
    }
    const run = checkEmitted(good, files);
    expect(run.output).toBe("");
    expect(run.passed).toBe(true);
  }, 30_000);
});
