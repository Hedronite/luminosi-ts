import { describe, expect, it } from "vitest";
import { packIconToSvg, paintAttributes } from "./pack.js";

describe("rendering a pack icon", () => {
  const icon = {
    id: "box",
    name: "Box",
    importName: "box",
    viewBox: "0 0 512 512",
    paint: { fill: "none", stroke: "currentColor", strokeWidth: "32" },
    paths: [{ d: "M0 0h10v10H0z", fill: "currentColor", fillRule: "evenodd" as const }],
  };

  it("as an SVG string, with the icon's grid and each path's paint", () => {
    const svg = packIconToSvg(icon, { size: 32, title: "Box & co" });
    expect(svg).toContain('viewBox="0 0 512 512"');
    expect(svg).toContain('stroke-width="32"');
    expect(svg).toContain('<path d="M0 0h10v10H0z" fill="currentColor" fill-rule="evenodd"/>');
    expect(svg).toContain("<title>Box &amp; co</title>");
    expect(svg).toContain('role="img"');
    expect(Object.keys(paintAttributes)).toContain("strokeOpacity");
  });
});
