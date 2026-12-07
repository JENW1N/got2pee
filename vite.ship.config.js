// The game as files that can be put on any web host, or zipped and handed to someone:
//
//   npm run ship            -> dist/   (about 150 MB: the page, one script, the two captures in their night and
//                                       lights-on forms, the two creatures, the recordings, the title art)
//   npm run ship:preview    -> serves dist/ on http://localhost:5185 exactly as a host would
//
// Only what the game loads goes in (KEEP). The working files in public/ that it never asks for (the captures before
// alignment and relighting: hall.spz, hall_aligned.spz, room.spz) stay out, and so do the tools, the tests and the
// debug pages. Every address in the build is relative to index.html (base "./", and src/asset.js at run time), so it
// works from the top of a site, from a folder of one, or inside a games site's frame. It does need a web server:
// a browser will not run it from a double-clicked file.
import { defineConfig } from "vite";
import { cp, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const KEEP = ["room_night.spz", "hall_night.spz", "room_repaired.spz", "hall_repaired.spz", "creatures", "sfx", "title"];   // (title: the GOT 2 PEE art and the icons)

async function size(path) {
  const s = await stat(path);
  if (!s.isDirectory()) return s.size;
  let n = 0; for (const f of await readdir(path)) n += await size(join(path, f));
  return n;
}

export default defineConfig({
  base: "./",
  publicDir: false,
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  preview: { port: 5185, strictPort: true },
  plugins: [{
    name: "ship-the-files-the-game-loads",
    apply: "build",
    async closeBundle() {
      for (const k of KEEP) await cp(join("public", k), join("dist", k), { recursive: true });
      console.log(`\ndist/ is ${((await size("dist")) / 1e6).toFixed(0)} MB, with ${KEEP.join(", ")}`);
    },
  }],
});
