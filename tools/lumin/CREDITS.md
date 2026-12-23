# Credits: @hedronite/lumin

This package is MIT OR Apache-2.0. It also carries a copy of the library's sources (`dist/snapshot/`) for `lumin add`, and with them work by others, under the license named here. Each text is in `licenses/`. `dist/snapshot/CREDITS.md` is the repository's full list.

## Soap film shader

| What                                                              | In this package                                                            | Source                                       | Commit                                     | License | Text                           | Credit        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------ | ------- | ------------------------------ | ------------- |
| Soap film surface shader (`soap-film`), from `07/src/Balloon.tsx` | `dist/snapshot/packages/shaders/src/effects.ts` (`createSoapFilmMaterial`) | https://github.com/ttillberg/codevember-2026 | `4df8e67ab6584b3c354f06f0f9ce9a4348f82dbe` | MIT     | `licenses/codevember-2026.txt` | Theo Tillberg |

What was changed: the film was taken out of its balloon scene as a standalone surface shader and rewritten in TSL.

## Looks

The looks in `dist/snapshot/packages/tokens/src/generated/looks.ts` are converted from other people's palettes.

| What                         | Source                                            | Commit                                     | File there                                                   | License        | Text                       | Credit                          |
| ---------------------------- | ------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ | -------------- | -------------------------- | ------------------------------- |
| Omarchy theme palettes       | https://github.com/basecamp/omarchy               | `d76f364b41ccf01909b1d84ffcc6bd4fbb8cd91d` | `LICENSE`                                                    | MIT            | `licenses/omarchy.txt`     | David Heinemeier Hansson        |
| Catppuccin (Mocha and Latte) | https://github.com/catppuccin/catppuccin          | `d09787dd98ca6fba08af5ef2ae94a7e09f17daca` | `LICENSE`                                                    | MIT            | `licenses/catppuccin.txt`  | Catppuccin                      |
| Everforest                   | https://github.com/sainnhe/everforest             | `85a86eb62409e3ec88713bff3d1b9d7374e112e4` | `LICENSE`                                                    | MIT            | `licenses/everforest.txt`  | sainnhe                         |
| Flexoki                      | https://github.com/kepano/flexoki                 | `8d723bac4a9ac46adfdf99d42155286977aac72a` | `LICENSE`                                                    | MIT            | `licenses/flexoki.txt`     | Steph Ango                      |
| Gruvbox                      | https://github.com/morhetz/gruvbox                | `ef8864bb42bf244f0295d1c5a403b27e3d139695` | `README.md`, `package.json` (upstream ships no license text) | MIT, as stated | `licenses/gruvbox.txt`     | Pavel Pertsev (morhetz)         |
| Kanagawa                     | https://github.com/rebelot/kanagawa.nvim          | `bb85e4bfc8d89b0e62c8fa53ccdd13d12e2f77b3` | `LICENSE`                                                    | MIT            | `licenses/kanagawa.txt`    | rebelot                         |
| Nord                         | https://github.com/nordtheme/nord                 | `1cef71605416a222e57225b544540ce0fcec18d4` | `license`                                                    | MIT            | `licenses/nord.txt`        | Arctic Ice Studio and Sven Greb |
| Rosé Pine                    | https://github.com/rose-pine/rose-pine-theme      | `781bb844aae0bcec2763b23a4c7d3cc6aede780c` | `LICENSE`                                                    | MIT            | `licenses/rose-pine.txt`   | Rosé Pine                       |
| Tokyo Night                  | https://github.com/enkia/tokyo-night-vscode-theme | `7c0f11eaef322f293621ca7befe462214b7ea468` | `LICENSE.txt`                                                | MIT            | `licenses/tokyo-night.txt` | enkia                           |

What was changed: the palettes were converted to this library's look format, and some colors were adjusted to meet contrast targets.
