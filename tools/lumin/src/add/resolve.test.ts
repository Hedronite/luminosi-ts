import { describe, expect, it } from "vitest";
import { externalPackageName } from "./resolve.js";

describe("externalPackageName", () => {
  it("keeps scoped package names", () => {
    expect(externalPackageName("@types/three")).toBe("@types/three");
    expect(externalPackageName("@types/three/foo")).toBe("@types/three");
    expect(externalPackageName("@scope/pkg/subpath")).toBe("@scope/pkg");
  });

  it("strips subpaths from unscoped packages", () => {
    expect(externalPackageName("three")).toBe("three");
    expect(externalPackageName("three/webgpu")).toBe("three");
    expect(externalPackageName("zod")).toBe("zod");
  });
});
