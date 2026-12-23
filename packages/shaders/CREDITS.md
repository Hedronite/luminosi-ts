# Credits: @hedronite/lts-shaders

This package is MIT OR Apache-2.0. It also carries work by others, under the license named here. Each text is in `licenses/`.

| What                                                              | In this package                              | Source                                       | Commit                                     | License | Text                           | Credit        |
| ----------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------------ | ------- | ------------------------------ | ------------- |
| Soap film surface shader (`soap-film`), from `07/src/Balloon.tsx` | `dist/effects.js` (`createSoapFilmMaterial`) | https://github.com/ttillberg/codevember-2026 | `4df8e67ab6584b3c354f06f0f9ce9a4348f82dbe` | MIT     | `licenses/codevember-2026.txt` | Theo Tillberg |

What was changed: the film was taken out of its balloon scene as a standalone surface shader and rewritten in TSL, with its thickness swirl and iridescence exposed as parameters.
