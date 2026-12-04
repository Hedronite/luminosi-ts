// Packs every publishable package with `bun pm pack` and leaves the tarballs in a folder. Nothing is sent anywhere.
import { copyFileSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { packAll } from "./pack.js";

const given = process.argv[2];
if (given === undefined) {
  console.error("release pack: name the folder to put the tarballs in");
  process.exit(2);
}
const out = resolve(given);
mkdirSync(out, { recursive: true });
const { packed, dispose } = await packAll();
try {
  for (const one of packed) copyFileSync(one.tarball, join(out, basename(one.tarball)));
  console.log(`release pack: ${String(packed.length)} tarballs in ${out}`);
} finally {
  dispose();
}
