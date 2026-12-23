import { stageFramesOwed } from "@hedronite/lts-adapters";
import { useReducedMotion } from "@hedronite/lts-adapters/motion";
import { useFrame, useStore, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { MathUtils, Spherical, Vector3, type Object3D } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildsOf, effectBuildsOf, memoryOf, noteBuilds } from "./builds";

/** What a stage tells a viewer who cannot drag: the keys, then the pointer. Read as the stage's description. */
const keyHelp = "Arrow keys orbit, + and - zoom, 0 resets the view. Drag to rotate, scroll to zoom.";

/** How far one key press turns or zooms the camera. */
const STEP = MathUtils.degToRad(15);
const ZOOM = 0.85;
/** Keeps the camera off the poles, where azimuth stops meaning anything. */
const POLE = 0.05;

/**
 * Orbit controls for the pointer, and the same moves for the keyboard once `keys` has focus: arrows
 * orbit, `+` and `-` zoom, `0` goes back to where the camera started.
 */
export function Controls({ keys }: { readonly keys: RefObject<HTMLElement | null> }) {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enablePan = false;
    controls.minDistance = 1.8;
    controls.maxDistance = 7;
    controls.saveState();
    const onChange = (): void => {
      invalidate();
    };
    controls.addEventListener("change", onChange);

    const offset = new Vector3();
    const spherical = new Spherical();
    // OrbitControls reads the camera's position on every update, so moving the camera and updating is a turn.
    const move = (turn: number, tilt: number, zoom: number): void => {
      offset.copy(camera.position).sub(controls.target);
      spherical.setFromVector3(offset);
      spherical.theta += turn;
      spherical.phi = MathUtils.clamp(spherical.phi + tilt, POLE, Math.PI - POLE);
      spherical.radius = MathUtils.clamp(spherical.radius * zoom, controls.minDistance, controls.maxDistance);
      camera.position.copy(offset.setFromSpherical(spherical).add(controls.target));
      controls.update();
      invalidate();
    };
    const onKey = (event: KeyboardEvent): void => {
      // Leave the browser's own shortcuts (zoom, find, tab switching) alone.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      switch (event.key) {
        case "ArrowLeft":
          move(-STEP, 0, 1);
          break;
        case "ArrowRight":
          move(STEP, 0, 1);
          break;
        case "ArrowUp":
          move(0, -STEP, 1);
          break;
        case "ArrowDown":
          move(0, STEP, 1);
          break;
        case "+":
        case "=":
          move(0, 0, ZOOM);
          break;
        case "-":
        case "_":
          move(0, 0, 1 / ZOOM);
          break;
        case "0":
          controls.reset();
          invalidate();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    const element = keys.current;
    element?.addEventListener("keydown", onKey);
    return () => {
      element?.removeEventListener("keydown", onKey);
      controls.removeEventListener("change", onChange);
      controls.dispose();
    };
  }, [camera, gl, invalidate, keys]);
  return null;
}

/** The longest stretch of time one frame may add, so a stage that was paused or hidden never jumps on its next frame. */
const MAX_STEP = 0.1;

/**
 * The stage's own animation clock, in seconds. It adds each frame's delta only while `running`, so it
 * holds still across a pause and across the frames the keys and the pointer ask for on a paused
 * stage, and resumes from the value it held. `writeShaderTime`, which sets a stage's time uniform for its surface shaders, is
 * called with it. (R3F's `clock` cannot do this: it restarts at zero
 * when the frame loop changes, and jumps by the whole pause on the next frame.)
 */
export function StageClock({
  clockRef,
  running,
  writeShaderTime,
}: {
  readonly clockRef: RefObject<number>;
  readonly running: boolean;
  readonly writeShaderTime?: (seconds: number) => void;
}) {
  const store = useStore();
  const was = useRef(running);
  useEffect(() => {
    // Pausing leaves one frame owed: the loop is already armed for its next tick, and the switch to on-demand
    // rendering asks for a frame of its own. Where the browser is slow to run animation frames (software WebGL on
    // a busy runner), that tick lands seconds after the pause, and a paused stage then draws on its own. The
    // picture on screen is already the stage as it stands, so the frame is not owed: drop it. Camera moves and
    // pointer moves ask again after this, through `invalidate`.
    if (was.current && !running) store.getState().internal.frames = 0;
    was.current = running;
  }, [running, store]);
  useFrame((_, delta) => {
    if (running) clockRef.current += Math.min(delta, MAX_STEP);
    // The surface shaders read time from this uniform, so they stop where the stage stops, whatever the frame is drawn for.
    writeShaderTime?.(clockRef.current);
  });
  return null;
}

/** How many shader programs the renderer holds: a parameter that moves live adds none. */
const programsOf = (gl: object): number => {
  const info: unknown = "info" in gl ? gl.info : undefined;
  if (typeof info !== "object" || info === null) return 0;
  // The WebGL renderer lists its programs; the WebGPU renderer counts them in its memory report.
  if ("programs" in info && Array.isArray(info.programs)) return info.programs.length;
  const memory: unknown = "memory" in info ? info.memory : undefined;
  return typeof memory === "object" && memory !== null && "programs" in memory && typeof memory.programs === "number"
    ? memory.programs
    : 0;
};

/**
 * Which backend drew the canvas: `webgpu` when three's renderer is running on the browser's WebGPU,
 * `webgl` for the WebGL renderer and for the WebGPU renderer's WebGL 2 fallback.
 */
const backendOf = (gl: object): "webgpu" | "webgl" => {
  const backend: unknown = "backend" in gl ? gl.backend : undefined;
  return typeof backend === "object" &&
    backend !== null &&
    "isWebGPUBackend" in backend &&
    backend.isWebGPUBackend === true
    ? "webgpu"
    : "webgl";
};

/**
 * Writes the scene's rendered frame count and its idle time (`data-stage-idle`, ms since the last frame, so a test can
 * wait for a stage that is really settled), the backend that drew it, live GPU resource counts (`data-gpu-geometries`, `data-gpu-textures`, and the same
 * three the renderer's memory report gives, `data-geometries`, `data-textures` and `data-targets`) and
 * camera (azimuth and polar in degrees, distance from the origin), the number of shader programs, the builds (how many distinct meshes,
 * geometries and materials the stage has ever attached, by `uuid`, never counting one twice and never going down: a remount raises it,
 * a recolor or a uniform edit leaves it; see `builds.ts`, where the count lives outside React so a remount of the Canvas cannot reset it), the
 * builds under way (`data-builds-in-flight`, back to `0` once the last one ends), and the stage's animation
 * clock when it has one (and the time its surface shaders read, when it gave them one), onto `target`, for tests. A stage that
 * runs screen effects says so with `screenEffects`, and also gets `data-effect-builds`: how many distinct render-target textures its
 * effect pipeline has ever held (see `effectBuildsOf`), never lowered.
 */
/** The stage's own view state, as the attribute a test can wait on. */
function publishShown(element: HTMLDivElement, shown: boolean): void {
  element.dataset["stageShown"] = shown ? "true" : "false";
}

export function GpuCounts({
  target,
  clockRef,
  shaderClock,
  watch,
  screenEffects = false,
  shown,
  holdRef,
  buildStarts,
  buildsInFlight,
  effectsSettled,
  effectsPass,
}: {
  readonly target: RefObject<HTMLDivElement | null>;
  readonly clockRef?: RefObject<number>;
  readonly shaderClock?: { readonly value: number };
  /** A graph the canvas's scene does not hold (the one a `Scene` draws on the WebGPU renderer), counted with it. */
  readonly watch?: RefObject<Object3D | undefined>;
  /** The stage runs a screen-effect pipeline: report its builds too. */
  readonly screenEffects?: boolean;
  /** The stage's own view state: publish `data-stage-shown` so a test can wait on the loop's input, not the browser's word. */
  readonly shown?: boolean;
  /** When set, chains the pause hold so StageHold runs synchronously on the pause click (pause only, not reduced motion). */
  readonly holdRef?: RefObject<(() => void) | null>;
  /** The scene's own build-start reader (`SceneHandle.buildStarts`): node builds begun, aborted ones included. */
  readonly buildStarts?: RefObject<(() => number) | undefined>;
  /** The scene's builds-in-flight reader (`SceneHandle.buildsInFlight`): builds begun and not yet ended, back to 0 when the last ends. */
  readonly buildsInFlight?: RefObject<(() => number) | undefined>;
  /** The scene's effect-stack settle reader (`SceneHandle.effectsSettled`). */
  readonly effectsSettled?: RefObject<(() => boolean) | undefined>;
  /** For a stage that owns its pass and has no scene handle: pipelines built, and the build that has drawn one. */
  readonly effectsPass?: RefObject<{ built: number; drawn: number } | undefined>;
}) {
  const store = useStore();
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  // useFrame runs once per scene render, so environment baking does not count.
  const frames = useRef(0);
  // When the last frame was drawn: the page's own idle signal (ms since it), for a test that must wait for a stage to be
  // actually settled. A stage that keeps drawing never reports an idle it does not have.
  // NaN until the first frame: `now - NaN` reads 0, so a stage that has not drawn yet never claims an idle.
  const lastFrameAt = useRef(Number.NaN);
  useEffect(() => {
    if (holdRef === undefined) return;
    const previous = holdRef.current;
    holdRef.current = () => {
      previous?.();
    };
    return () => {
      holdRef.current = previous;
    };
  }, [holdRef]);
  useFrame(() => {
    frames.current += 1;
    lastFrameAt.current = performance.now();
    // A frame follows every commit that attaches something, so an object that lives for one commit is still seen.
    const host = target.current;
    if (host === null) return;
    const seen = buildsOf(host);
    noteBuilds(scene, seen);
    if (watch?.current !== undefined) noteBuilds(watch.current, seen);
  });
  // The stage's own view state, written on the commit that changes it: a timer that reports it starves under load,
  // and a guard that waits on the timer would then be waiting on the load. The tick below keeps it fresh as well.
  useEffect(() => {
    const element = target.current;
    if (element === null || shown === undefined) return;
    publishShown(element, shown);
  }, [shown, target]);
  useEffect(() => {
    const timer = setInterval(() => {
      const element = target.current;
      if (element === null) return;
      const seen = buildsOf(element);
      noteBuilds(scene, seen);
      if (watch?.current !== undefined) noteBuilds(watch.current, seen);
      const { x, y, z } = camera.position;
      const distance = Math.hypot(x, y, z);
      element.dataset["stageOwed"] = String(stageFramesOwed(store.getState().internal.frames));
      element.dataset["frames"] = String(frames.current);
      element.dataset["stageIdle"] = String((performance.now() - lastFrameAt.current) | 0);
      element.dataset["backend"] = backendOf(gl);
      const memory = memoryOf(gl);
      element.dataset["gpuGeometries"] = element.dataset["geometries"] = String(memory.geometries);
      element.dataset["gpuTextures"] = element.dataset["textures"] = String(memory.textures);
      // The renderer's own figure: the WebGPU renderer counts its render targets, and the WebGL renderer counts none, so it reads 0 there.
      element.dataset["targets"] = String(memory.targets);
      if (screenEffects) element.dataset["effectBuilds"] = String(effectBuildsOf(element).size);
      element.dataset["programs"] = String(programsOf(gl));
      element.dataset["builds"] = String(seen.size);
      if (buildStarts?.current !== undefined) element.dataset["buildStarts"] = String(buildStarts.current());
      if (buildsInFlight?.current !== undefined) element.dataset["buildsInFlight"] = String(buildsInFlight.current());
      // The scene's own effect settle: false while a pipeline is building or has not drawn its first pass.
      const fromScene = effectsSettled?.current?.();
      const fromPass = effectsPass?.current;
      const settled = fromScene ?? (fromPass !== undefined && fromPass.built > 0 && fromPass.drawn === fromPass.built);
      element.dataset["stageEffects"] = !screenEffects ? "none" : settled ? "settled" : "pending";
      if (shown !== undefined) publishShown(element, shown);
      element.dataset["azimuth"] = MathUtils.radToDeg(Math.atan2(x, z)).toFixed(1);
      element.dataset["polar"] = MathUtils.radToDeg(Math.acos(MathUtils.clamp(y / distance, -1, 1))).toFixed(1);
      element.dataset["distance"] = distance.toFixed(2);
      if (clockRef !== undefined) element.dataset["time"] = clockRef.current.toFixed(2);
      if (shaderClock !== undefined) element.dataset["shaderTime"] = shaderClock.value.toFixed(2);
    }, 150);
    return () => {
      clearInterval(timer);
    };
  }, [
    gl,
    camera,
    scene,
    target,
    clockRef,
    shaderClock,
    watch,
    screenEffects,
    shown,
    buildStarts,
    buildsInFlight,
    effectsSettled,
    effectsPass,
    store,
  ]);
  return null;
}

export interface Motion {
  /** True when the viewer asked for reduced motion, or paused a stage that animates: hold the frame. */
  readonly still: boolean;
  /** Whether to offer a pause button: the stage animates and the viewer has not asked for less motion. */
  readonly canPause: boolean;
  readonly paused: boolean;
  readonly toggle: () => void;
  /**
   * Stops the stage's loop now, if it has one: the store's frame loop is switched to demand and its pending frames are dropped in the
   * click itself. The `frameloop` prop takes effect a commit later, and a loop that is still running draws a frame in between — one that
   * a paused stage must not draw.
   */
  readonly holdRef: RefObject<(() => void) | null>;
}

/**
 * Motion state for one stage. `animated` says whether time moves on it at all. A still stage renders
 * on demand, so the frame counter holds until the viewer resumes, moves the camera or points at it.
 */
export function useMotion(animated: boolean): Motion {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const holdRef = useRef<(() => void) | null>(null);
  const toggle = useCallback(() => {
    setPaused((current) => !current);
  }, []);
  return { still: reduced || (animated && paused), canPause: animated && !reduced, paused, toggle, holdRef };
}

/**
 * Installs the stage's synchronous pause, from inside the canvas where the frame loop lives: `motion.holdRef` switches the store to
 * demand and drops the frames it had pending, so the loop stops in the pause click rather than one commit later.
 */
export function StageHold({ holdRef }: { readonly holdRef: RefObject<(() => void) | null> }) {
  const store = useStore();
  useEffect(() => {
    holdRef.current = () => {
      store.getState().setFrameloop("demand");
      store.getState().internal.frames = 0;
    };
    return () => {
      holdRef.current = null;
    };
  }, [holdRef, store]);
  return null;
}

/**
 * The frame around a 3D stage: a focusable, labelled group (not a picture) whose description names
 * the keys, with a pause button on a stage that animates. `group` is the group; `className` styles it.
 */
export function StageFrame({
  group,
  motion,
  label,
  className,
  testId,
  children,
}: {
  readonly group: RefObject<HTMLDivElement | null>;
  readonly motion: Motion;
  readonly label: string;
  readonly className: string;
  readonly testId?: string | undefined;
  readonly children: ReactNode;
}) {
  const help = useId();
  return (
    <div className="relative">
      <div
        ref={group}
        role="group"
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- the stage is one keyboard widget: focus is how its arrow, + - and 0 keys are reached
        tabIndex={0}
        aria-label={label}
        aria-describedby={help}
        className={`${className} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
        {...(testId === undefined ? {} : { "data-testid": testId })}
      >
        {children}
      </div>
      <p id={help} className="sr-only">
        {keyHelp}
      </p>
      {motion.canPause ? (
        <button
          type="button"
          onClick={() => {
            // Hold first: the pause has to take effect while this click is still running, or the loop draws one more frame.
            if (!motion.paused) motion.holdRef.current?.();
            motion.toggle();
          }}
          className="absolute right-2 top-2 min-h-8 rounded-lg border border-line bg-surface px-3 text-sm text-fg hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {motion.paused ? "Resume motion" : "Pause motion"}
        </button>
      ) : null}
    </div>
  );
}
