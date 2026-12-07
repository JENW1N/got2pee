// A second dev server that never reloads the page when a file changes (for long in-page tests while
// someone else is editing): npx vite --config vite.still.config.js. It still notices edits, so the next
// page load gets the current files.
export default { server: { port: 5184, strictPort: true, hmr: false }, cacheDir: "node_modules/.vite-still" };
