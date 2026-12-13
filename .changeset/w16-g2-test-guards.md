---
"@hedronite/lts-adapters": patch
"@hedronite/lts-scene": patch
---

`SceneHandle` reports the node builds it has under way (`buildsInFlight`, back to zero once the last one ends, aborted
ones included), and `Scene` hands that reader to its caller as `onBuildsInFlight`. The catalog's playground publishes it
as `data-builds-in-flight`, so a memory reading waits for the build to finish and not only for a frame to be drawn.
