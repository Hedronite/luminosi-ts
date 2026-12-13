// `packAll` disposes its temporary folder only after every sibling pack has settled: a rejected pack no longer has its
// siblings writing into a folder that has been removed under them.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { packAll, settle, type Packed } from "./pack.js";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

/** `lib` is ES2023, so `Promise.withResolvers` (ES2024) is not here to call. */
const deferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const packed = (folder: string): Packed => ({ folder, manifest: {}, files: [], dir: folder, tarball: `${folder}.tgz` });

describe("settle", () => {
  it("does not throw while a sibling is still packing, and reports every failure once all have settled", async () => {
    const first = deferred<Packed>();
    const last = deferred<Packed>();
    const run = settle([first.promise, last.promise]);
    first.reject(new Error("first failed"));
    let outcome: string | undefined;
    void run.then(
      () => {
        outcome = "resolved";
      },
      (error: unknown) => {
        outcome = error instanceof AggregateError ? error.errors.map(String).join() : String(error);
      },
    );
    await Promise.resolve();
    // Promise.all would have rejected here, with the last promise still unsettled.
    expect(outcome).toBeUndefined();
    last.resolve(packed("last"));
    await expect(run).rejects.toThrow("1 of 2 packages did not pack");
    expect(outcome).toContain("first failed");
  });
});

describe("packAll", () => {
  it("disposes only after the last sibling has settled, so nothing is writing into a removed folder", async () => {
    const gate = deferred<undefined>();
    const order: string[] = [];
    let into: string | undefined;
    const fake = async (folder: string, at: string): Promise<Packed> => {
      into ??= at;
      if (folder !== "lumin") throw new Error(`${folder} failed`);
      await gate.promise;
      order.push("the slow package settled");
      return packed(folder);
    };
    const run = packAll(fake);
    // Every sibling but `lumin` has failed by now, and `lumin` is still packing.
    await Promise.resolve();
    gate.resolve(undefined);
    await expect(run).rejects.toBeInstanceOf(AggregateError);
    // Promise.all and a dispose on the first rejection would leave this empty, and the folder gone under `lumin`.
    expect(order).toEqual(["the slow package settled"]);
    expect(into).toBeDefined();
    expect(existsSync(into ?? "")).toBe(false);
  });
});
