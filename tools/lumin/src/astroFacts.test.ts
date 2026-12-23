// The astro reader's own contract: a template's elements carry what the rules read — attributes, text, children and
// ancestry — and every class shape the markup can write is read (R31 D1, D2).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { astroFacts } from "./astroFacts.js";

const page = (body: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "astro-facts-"));
  const file = join(dir, "Page.astro");
  writeFileSync(file, body);
  return file;
};

describe("astroFacts", () => {
  it("gives the attributes, text, children and ancestry the element rules read", () => {
    const rows = astroFacts(
      page(`---
const title = "Docs";
---
<main class="px-4 py-12">
  <button type="button" class="px-3 py-2">Copy snippet</button>
  <label>Name <input type="text" class="px-3 py-2" /></label>
  <img src="/a.png" alt="An octahedron" class="h-12 w-12" />
  <button type="button" class="p-2"><svg viewBox="0 0 10 10"></svg></button>
</main>
`),
    );
    expect(rows.map((row) => row.tag)).toEqual(["main", "button", "label", "input", "img", "button", "svg"]);
    const [, copy, label, input, image, iconButton] = rows;
    expect(copy).toMatchObject({
      text: "Copy snippet",
      children: 0,
      parent: 0,
      ancestors: ["main"],
      attrs: { type: "button" },
    });
    expect(label).toMatchObject({ text: "Name", children: 1 });
    expect(input).toMatchObject({ parent: 2, ancestors: ["label", "main"], attrs: { type: "text" } });
    expect(image).toMatchObject({ attrs: { src: "/a.png", alt: "An octahedron" } });
    expect(iconButton).toMatchObject({ children: 1, iconOnly: true, text: "", dynamic: 0 });
  });

  it("counts an expression child as dynamic rather than text", () => {
    const [, heading] = astroFacts(page(`---\nconst title = "Docs";\n---\n<main><h1>{title}</h1></main>\n`));
    expect(heading).toMatchObject({ text: "", dynamic: 1 });
  });

  it("reads every class shape and ignores data-class and comments", () => {
    const rows = astroFacts(
      page(`---
const cls = "p-7";
const on = true;
---
<main>
  <div class={"p-7"}></div>
  <div class={on ? "p-7" : "p-4"}></div>
  <div class={\`mt-14 \${on ? "p-7" : ""}\`}></div>
  <div class={cls}></div>
  <button type="button" onclick={() => on} class="p-7">Go</button>
  <div class="p-4" class:list={["gap-16"]}></div>
  <div class:list={[{ "p-7": on }]}></div>
  <div data-class="p-7"></div>
  <!-- <div class="p-7">old</div> -->
  <div
    class="p-7"
    id="multi"
  ></div>
</main>
`),
    );
    const classes = rows.map((row) => row.class);
    expect(classes).toEqual(["", "p-7", "p-7 p-4", "mt-14", "p-7", "p-7", "p-4 gap-16", "p-7", "", "p-7"]);
    // The tag after an `=>` attribute is still read, and a void element does not swallow its siblings.
    expect(rows.map((row) => row.tag)).toEqual([
      "main",
      "div",
      "div",
      "div",
      "div",
      "button",
      "div",
      "div",
      "div",
      "div",
    ]);
  });

  it("keeps the file it was given, so a finding can name the path", () => {
    const file = page(`<main class="p-7"></main>\n`);
    expect(astroFacts(file)[0]?.file).toBe(file);
  });
});
