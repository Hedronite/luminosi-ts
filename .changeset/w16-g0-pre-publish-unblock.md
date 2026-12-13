---
"@hedronite/lts-registry": patch
"@hedronite/lts-scene": patch
"@hedronite/lumin": patch
---

`lumin add` copies working code for every asset the registry registers. The
three assets whose copied sources failed `tsc` or their own smoke test now call
the real APIs, and `lumin add crt` copies the CRT shader the schema draws with.
The scene element imports under Node and Bun where there is no DOM, so the
consumer test adds all 112 assets on both runtimes without a stub.
