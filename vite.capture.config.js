// A dev server for the played-through test (src/game/playtest.js): like the no-reload one, on its own port, and it
// takes what the page recorded. The page cannot write files; this lets it hand a recording to the project:
//
//   POST /__capture/<name>   the body is written to debug/capture/<name>   (names: letters, digits, . _ - only; one folder
//                            level is allowed, as in trailer_v1/0001.png, for the trailer's frames)
//
// Nothing else is accepted and nothing outside debug/capture/ can be written. It listens on this machine only.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const DIR = "debug/capture";
export default {
  server: { port: 5186, strictPort: true, hmr: false, host: "localhost" },
  cacheDir: "node_modules/.vite-capture",
  plugins: [{
    name: "take-what-the-page-recorded",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== "POST" || !req.url.startsWith("/__capture/")) return next();
        const name = decodeURIComponent(req.url.slice("/__capture/".length).split("?")[0]);
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,80})?$/.test(name)) { res.statusCode = 400; return res.end("bad name"); }
        const chunks = []; let n = 0;
        for await (const c of req) { n += c.length; if (n > 200e6) { res.statusCode = 413; return res.end("too big"); } chunks.push(c); }
        await mkdir(join(DIR, name.includes("/") ? name.split("/")[0] : ""), { recursive: true });
        await writeFile(join(DIR, name), Buffer.concat(chunks));
        res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ saved: join(DIR, name).replace(/\\/g, "/"), bytes: n }));
      });
    },
  }],
};
