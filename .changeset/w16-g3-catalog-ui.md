---
"@hedronite/lumin": patch
"@hedronite/lts-icons-lucide": patch
"@hedronite/lts-icon-packs": patch
"@hedronite/lts-scene": patch
---

The `ui-render` auditor names a control by its `textContent` when Chromium has skipped the inside of its
`content-visibility: auto` list item and `innerText` is empty, so the icons grid no longer reads as thousands of
unnamed buttons. `lts-scene`'s element half switches Zod to its jitless path before any schema compiles, so
`element.html` and the site's 3D section load under a `script-src` with no `'unsafe-eval'`. Lucide's pack label
reads `ISC AND MIT`, matching the package manifest.
