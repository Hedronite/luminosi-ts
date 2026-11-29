# Credit

- **What:** The Hershey Simplex stroke font (Roman Simplex, `rowmans.jhf`): ASCII 32 to 126 as pen strokes, and the distribution's notice
- **Source:** https://github.com/kamalmostafa/hershey-fonts (`1356bf2f83d380fcef68c887e88675eb9d445d86`)
- **License:** The Hershey Fonts use notice (below): the glyphs are a U.S. National Bureau of Standards work, used here with its two acknowledgements kept
- **Credit:** Dr. A. V. Hershey (U.S. National Bureau of Standards); the font data format by James Hurt (Cognition, Inc.); the distribution by Kamal Mostafa
- **Pulled:** 2026-11-28

Vendored into LuminosiTS as published. The notice below applies to this folder, not LuminosiTS's own license.

Kept as published: only `hershey-fonts/rowmans.jhf`, `hershey-fonts/hershey.txt` and `COPYING`.

`COPYING` stays in this folder as the repository's license file: its Hershey section is the notice below, and its GPL-2.0 covers only the C library and tools, which are not vendored, nor are the other glyph sets. Nothing else is kept in the tree: the glyphs are generated into `packages/objects/src/generated/hershey.ts`, which carries the acknowledgements.

The notice, verbatim from `hershey-fonts/hershey.txt`:

```
USE RESTRICTION:
	This distribution of the Hershey Fonts may be used by anyone for
	any purpose, commercial or otherwise, providing that:
		1. The following acknowledgements must be distributed with
			the font data:
			- The Hershey Fonts were originally created by Dr.
				A. V. Hershey while working at the U. S.
				National Bureau of Standards.
			- The format of the Font data in this distribution
				was originally created by
					James Hurt
					Cognition, Inc.
					900 Technology Park Drive
					Billerica, MA 01821
					(mit-eddie!ci-dandelion!hurt)
		2. The font data in this distribution may be converted into
			any other format *EXCEPT* the format distributed by
			the U.S. NTIS (which organization holds the rights
			to the distribution and use of the font data in that
			particular format). Not that anybody would really
			*want* to use their format... each point is described
			in eight bytes as "xxx yyy:", where xxx and yyy are
			the coordinate values as ASCII numbers.
```
