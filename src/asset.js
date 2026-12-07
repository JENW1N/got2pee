// Where a file of the game is, wherever the game is served from.
//
// Everything the game loads at run time (the captures, the creatures, the recordings) sits beside index.html.
// Asking for "/hall_night.spz" only works when that is the top of a site; a build that is put in a folder
// (a project page, a zip opened by a small server, a games site's frame) has to ask relative to the page.
//
//   asset("hall_night.spz")   asset("/sfx/zip_1.ogg")   -> a full address next to the page
export const asset = (path) => new URL(String(path).replace(/^\/+/, ""), document.baseURI).href;
