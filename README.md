# GOT 2 PEE

It is 4:07 am. You are Jensen, you fell asleep on the couch, and you have to pee. The restroom is at the end of the
hall. Two things live on this floor at night: one watches, one listens.

A first-person horror game in the browser. The place is real: your room and the corridor are gaussian-splat captures,
drawn with three.js and [Spark](https://sparkjs.dev). The night is red; the only cold light is the monitors.

## Run it

```
npm install
npx vite --port 5183                       # the game, reloading when a file changes
npx vite --config vite.still.config.js     # the same on 5184, never reloading by itself (for long tests)
```

## Ship it

```
npm run ship            # -> dist/ (about 158 MB): put the folder on any web host, or zip it
npm run ship:preview    # serves dist/ on http://localhost:5185 exactly as a host would
```

Every address in the build is relative, so it works from the top of a site, from a folder, or inside a games site's
frame. It needs a web server: a browser will not run it from a double-clicked file.

## Play it

| | keyboard and mouse | controller |
|---|---|---|
| walk | W A S D | left stick (a little of it is a sneak) |
| look | mouse | right stick |
| run (loud) | Shift | right trigger |
| sneak | Space | B / circle |
| use | E, or click | A / cross |
| phone | Tab | Y / triangle |
| pause | Esc | menu / options |

Keys can be given to other things under options / controls / keys. R turns the lights on: that is for looking at the
place, not for getting through it. Options also has text size, readable text (pale ink instead of red), reduce motion
(stills your head, steadies the lights, softens flashes), captions, field of view, brightness, picture quality and
raw mouse input (off unless you turn it on).

## Check it

On a dev server, add `?test` to the address. It runs, in the page, and prints what happened:

- the rules (`src/game/selftest.js`): scripted nights and cases, stepped by hand
- the interface (`src/game/uitest.js`): menus, options, keys, mouse, controller, records, captions
- the sound (`src/game/soundtest.js`): every sound rendered and measured
- a soak (`src/game/soaktest.js`): a random player for 60 simulated minutes (`?test&soak=300` for more)

`window.__tests` holds the result. Nothing a test does is kept: options and records are put back.

Other switches in the address: `?at=restroom` (or `lobby`, `far`, `hall`) starts a night part-way, standing there;
`?phone` shows the card a phone gets before anything loads; `?free` goes straight to free roam.

A whole night played in real time through real input (keyboard and mouse, or a controller with `{ pad: true }`) is
`src/game/playtest.js`; its header says how to run it.

Two rule sets have their own adversarial trials, for after either is touched (import the file in the page, then call
it): Bill in the lift lobby, `debug/h/billlobby.js` (`window.__lobbyTrials()`), and Ethan, `debug/h/ethtrial.js`
(`window.__ethTrials()`). Each prints one line per way a player might try to beat the rule.

## Where things are

| | |
|---|---|
| `src/main.js` | the renderer, the two captures, input, the frame loop, the debug hooks (`window.__game`, `__tick`, ...) |
| `src/game.js` | the rules. Every number that tunes the night is in `TUNE` at the top |
| `src/game/errands.js` | what you have to do tonight, and the later nights' chains |
| `src/game/story.js` | every line Jensen thinks |
| `src/game/front.js`, `interface.js` | menus and options; controller, captions, focus |
| `src/game/director.js` | the floor doing things of its own |
| `src/game/sound.js` | the sound engine. Where each recording came from: `SOUND_SOURCES.md` |
| `src/game/props.js`, `hands.js`, `stall.js` | small things, what you carry, the restroom from inside |
| `src/creatures/` | Bill, Anderson and Ethan: rigs, animation, night shading (`ethan.js` is the eight-limbed crawl, `ethanCreature.js` his splats) |
| `src/look.js`, `night.js`, `film.js` | the look: palette, the baked night, the picture |
| `tools/` | the capture pipeline (align, relight, creature rigs) and the sound cutter, in Python |
| `debug/h/` | helpers for looking at one frame (`animview.js`, `propview.js`, `fitview.js`) and backups (`*.before-*`) |

## Not in yet

- A recording of something light rolling across a floor: the stray toilet roll uses the paper sound.
