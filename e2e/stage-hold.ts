import type { Locator } from "@playwright/test";
import { expect } from "./fixtures.js";

const number = async (host: Locator, attribute: string): Promise<number> => Number(await host.getAttribute(attribute));

/** Waits until the stage reports no owed frame, then steady `data-frames` across samples. */
export async function waitFrameCounterSettled(
  host: Locator,
  {
    sampleMs = 400,
    steadySamples = 2,
    timeout = 30_000,
  }: { readonly sampleMs?: number; readonly steadySamples?: number; readonly timeout?: number } = {},
): Promise<number> {
  await expect(host, "the stage publishes data-stage-owed").toHaveAttribute("data-stage-owed", /^[01]$/);
  await expect
    .poll(async () => host.getAttribute("data-stage-owed"), { message: "no frame owed on the stage", timeout })
    .toBe("0");
  let last = await number(host, "data-frames");
  let steady = 0;
  await expect
    .poll(
      async () => {
        await host.page().waitForTimeout(sampleMs);
        const now = await number(host, "data-frames");
        steady = now === last ? steady + 1 : 0;
        last = now;
        return steady;
      },
      {
        message: "the frame counter holds steady after owed reaches zero",
        timeout,
        intervals: [sampleMs, sampleMs, sampleMs],
      },
    )
    .toBeGreaterThanOrEqual(steadySamples);
  return last;
}
