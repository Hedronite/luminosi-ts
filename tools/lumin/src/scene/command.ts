// `lumin scene …` in a checkout: every operation of the table.
import type { Envelope } from "../envelope.js";
import { runScene } from "./dispatch.js";
import { operations } from "./table.js";

export { flagOf, inputFromArgs } from "./dispatch.js";

/** Runs `scene …` and gives its envelope. */
export const sceneCommand = (argv: readonly string[]): Promise<Envelope> => runScene(argv, operations);
