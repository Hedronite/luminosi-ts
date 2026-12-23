# Credits: @hedronite/lts-postfx

This package is MIT OR Apache-2.0. It also carries work by others, under the license named here. Each text is in `licenses/`.

| What                                                            | In this package             | Source                            | Commit                                     | License | Text                   | Credit            |
| --------------------------------------------------------------- | --------------------------- | --------------------------------- | ------------------------------------------ | ------- | ---------------------- | ----------------- |
| CRT screen effect (`crt`), from `src/shaders/crt/crtShaders.ts` | `dist/nodes.js` (`crtNode`) | https://github.com/MengTo/threeui | `02f9835e60ef8f0cac7907810aa223b7d414db1b` | MIT     | `licenses/threeui.txt` | Meng To / ThreeUI |

What was changed: the GLSL was rewritten in TSL, it takes the stage's pointer and clock, its colors come from the look, and the boot text was left out.
