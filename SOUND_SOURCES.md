# Where the game's sounds come from

Every sound in `public/sfx/` is cut from a real recording that is CC0 / public domain. The cutting is done by
`tools/sfx_build.py`; the recordings and the moments in them were chosen by listening with
[earshot](https://github.com/Leonxlnx/earshot) (`tools/sfx_ears.py`). The only sounds still synthesised in the
browser are the heartbeat (kept on purpose) and the thin tone while your eyes meet Anderson's. Nothing new was
downloaded on 2026-11-19: the additions that day came out of what was already fetched. So did most of 2026-11-22's
(the restroom's zip and dripping tap; the trash bag, your clothes, the phone and the shoulder re-cut by ear; the
lift; Ethan's hands and feet). Five small recordings were fetched that day for Ethan, each with the user's OK:
1169, 1170, 1171 (people hissing to call someone: 465 KB, in `captures/sfx/bsb_hiss/`), which became the spit of his
spring, and 1400, 1403 (a barn owl hissing: 1.6 MB, in `captures/sfx/bsb_owl/`), the first of which is his hiss. One
thing is still not on disk: something light rolling across a floor, so the stray toilet roll (`roll_floor`) is still
the paper sound.

## Recordings in the game

BigSoundBank (bigsoundbank.com, recorded by Joseph Sardin unless the page says otherwise, CC0). The number is
the sound's id: its page is `https://bigsoundbank.com/sNNNN.html`.

| Sound in the game | Recording |
|---|---|
| Your steps, walking | 0373 slippers on a wooden floor |
| Your steps, sneaking | 0376 light steps on parquet |
| Your steps, running | 0165 a man's steps on a wooden floor |
| Your breath, calm; Anderson breathing nearby | 2195 a man breathing through his nose (two different stretches) |
| Your breath, out of breath | 1103 a man panting |
| The long breath out after the door | 1404 a sigh through the nose |
| Bill's steps | 0606 shoes on a stone staircase |
| Bill's cut through the air | 0572 a sword through the air |
| Bill's blade missing and hitting the floor | 0234 iron bar falling; 1773, 1775 steel bars dropped |
| Bill's blade landing | 0444 punches; 2602 wet impact |
| Shouldering past Bill | 2452, 2453, 2454 a body falling on a tiled floor |
| Anderson's steps | 3213 light shoes on wooden stairs |
| Anderson running off | 1319 fast steps on concrete |
| Anderson's head round the door | 1405 a man's sigh |
| Ethan's hands and feet on the floor (three of the five takes) | 2466, 2464, 2465: light slaps of skin, three of a run of ten short takes (titles not looked up: see their pages). Nothing on disk is a hand or a bare foot on a floor; these read as "a bare hand slapping a hard floor" at +2.1 to +2.6, plausible and no more |
| Ethan's hiss | 1400 "Barn Owl #1": four territorial hisses of a male barn owl (Tyto alba), outdoors, nothing else in the recording. Three of the four (the second, third and fourth), each a second and three quarters. As built they read "a creature hissing, long and rasping" +3.6 to +4.1, "a person hissing" +3.6 to +3.9, "a snake hissing" +2.9 to +3.1, "steam escaping from a valve" +4.6 to +5.0, "an owl screeching" +3.1 to +3.5; wind +1.4 or less, static +2.1 or less, "a person breathing out hard" +2.2 or less; real 0.90 to 0.94. (Until 2026-11-22 his hiss was a stand-in: three breaths of 1345, a man breathing hard, which read +7.5 as a breath.) 1403 "Barn owl #2", the same bird from inside its barn, was fetched with it and is not used: the room is in it and it reads more owl than hiss. |
| Ethan's spit as he springs | 1170 "Hisses, loud long" (the third of its four) and 1171 "Hisses, loud very loud" (the second of its four): a person hissing sharply between the teeth to call someone, a third of a second each. As built they read "a person hissing, a short sharp hiss between the teeth" +4.5 and +4.6, "steam escaping from a valve" +3.4 to +3.7. 1169 "Hisses, loud short" was fetched with them and is not used (shorter, and the least like a recording once cut). |
| "He is nearer than he was" | 2360 a metal barrier slamming |
| Bill stirring, far off | 2359 a metal barrier grinding; 3598 large ventilation |
| Your room's hum | 0125 a desktop computer's fan |
| The corridor | 2458 a house at night; 1032 an air extractor |
| Ticking in the walls | 3093 hot metal ticking as it cools |
| Doors slamming far away | 0223, 0103 doors slamming |
| Restroom door opening / closing | 3205 a creaking door; 0377 a light interior door |
| Locked handle | 0617 a stiff doorknob |
| Knocking on the RA's door | 0015 knocks on a light door |
| Flush / pee / tap | 0838 toilet flush; 1718 a man urinating; 0652 a tap into a sink |
| Trash bag rustling / dropped | 1433, 1434 a crisp packet handled (two takes); 1523 a bin bag into a bin |
| Paper | 2799 a large sheet unfolded (plus page turns, below) |
| Menu tick / menu choice / chapter mark | 3093; 0047 a door bolt; 3295 a dumbbell set down |
| The tap dripping in the restroom (three of its five drops) | 1717, 0151: water running into water, the last drops of each (titles not looked up: see their pages) |
| The lift arriving; its doors opening; its doors closing | 1711: a ride in a lift, recorded from inside it (title not looked up: see its page). The last of the travel, the doors opening at the end, and the doors closing at the start. `oga2/elevator_door.wav` was listened to as well and reads less clearly as a lift, so it is not used |

OpenGameArt (CC0): the sword dragging on the floor is the "scrapes" pack; the hit when something gets you is
"jumpscare.wav"; the click when the tree or the monitors go off and on is "switch_02" from "100 CC0 SFX".

OpenGameArt "Sound Effects Pack" by Owlish Media (CC0), unpacked to `captures/sfx/ow/` (original file names in
`ow/names.json`):

| Sound in the game | Recording |
|---|---|
| Your breath, afraid | Human/breath-male.wav |
| The gasp | Human/freakedbreath.wav, Human/gasp1.wav |
| The yawn as you wake | Human/yawn1.wav |
| Your clothes moving with each step; the blanket; a hand closing on something | Cloth, Rustle/blanket-movement 1, 3, 4, 5 |
| Your phone coming out of your pocket | Cloth, Rustle/blanket-movement-6 |
| Your zip, in the restroom | Cloth, Rustle/bag-zipper (a bag's zip: the only zip on disk) |
| The tap dripping in the restroom (the other two drops) | Water/tap-water-2.wav: the tap just turned off |
| Page turns | Paper/pageturn1.wav, pageturn2.wav |
| Ethan's hands and feet on the floor (the other two takes) | Impacts/slap2.wav (a slap), Impacts/shouldergrab.wav (a hand landing on a shoulder: the soft one) |
| The toilet roll coming off the tree | Paper/tissue-pull.wav |

## How Ethan's hiss was found (2026-11-22)

All 762 recordings on disk, and the four archives that had never been unpacked (`neostead_breathing.7z` is ambient
music, not breathing; `wet_squish.7z` is wet splats; `hits_punches.7z` punches; `pings_scrapes.7z` metal), were ranked
and listened to for a cat hissing, a snake hissing, a person hissing and an animal snarling. There is none. What comes
nearest is breath (1345, used as the stand-in; 1603, a lone hard breath out, which reads as steam once trimmed), a
"shh" (Owlish Human/shh1.wav: 0.2 s, and it reads as a spray can as much as a person), and spray and air sounds, which
are what a hiss must not be.

Found by searching only (2026-11-22): no page was opened and nothing was fetched, so the licences and sizes below are
what the search results said and must be read off the pages before anything is asked for or downloaded. The user's OK
is needed for each file.

- BigSoundBank (CC0, Joseph Sardin), people hissing: 1169 "Hisses, loud short" (about five seconds),
  1170 "Hisses, loud long", 1171 "Hisses, loud very loud". Pages `https://bigsoundbank.com/hisses-loud-short-s1169.html`,
  `.../hisses-loud-long-s1170.html`, `.../hisses-loud-very-loud-s1171.html`; the files would be
  `https://bigsoundbank.com/UPLOAD/ogg/1169.ogg` and so on, like the rest of `bsb2/`. The search result describes them
  as a person "hissing to call" someone, which may be a "psst" and not a threat. Sizes not given.
- Wikimedia Commons, "Category:Audio files of cats hissing": `Cat hissing - Zabuhailo.wav` (2.3 s, 650 KB) and
  `Gruñido gato (Chacha).ogg` (30 s, 1.43 MB; the title says growl). Licences not shown in the search results: only a
  CC0 or public-domain file fits this project.
- OpenGameArt: nothing that is a creature hissing was found (its "hiss" results are steam and static).

When one is in `captures/sfx/`, it replaces the trims in the `eth_hiss` line of `tools/sfx_build.py` and nothing else changes.

**What the first fetch was (2026-11-22, with the user's OK).** 1169, 1170 and 1171 were downloaded (122, 161 and
181 KB; their pages say CC0, Joseph Sardin, "4 hissing to call, strong, short / long / very long and made by a
human"). They are what the pages say: four short sharp calls each, 0.12 to 0.33 s, nearly a whistle. Cut out one at
a time and read twice, each is "steam escaping from a valve" +3.0 to +3.9 and "a person hissing, a breathy
threatening hiss" only +1.1 to +2.6; the stand-in breath reads +4.2 to +4.7 on that description. So they are not his
hiss. Two of them are his spit (`eth_spit`, above).

**The second fetch (the same day, with the user's OK).** The same site has a real, long, animal hiss: a barn
owl's. Its pages: 1400 "Barn Owl #1", "four territorial hisses of a male barn owl", 20 s, outdoors, CC0, Joseph
Sardin, 271,923 bytes as ogg; 1403 "Barn owl #2", the same bird "recorded from inside the occupied barn", 45 s,
1,417,468 bytes. Both were downloaded; 1400 is his hiss (the table above). 2476 and 2477 are longer outdoor sessions
of the same (933 KB, 600 KB): not fetched, not needed.

## Downloaded on 2026-11-18 for auditioning (about 263 MB, all CC0)

- `captures/sfx/bsb2/`: 218 BigSoundBank recordings as `.ogg` (about 101 MB), fetched from
  `https://bigsoundbank.com/UPLOAD/ogg/NNNN.ogg`. Four ids returned no audio and were dropped (1007, 1656,
  3296, 3297). Only the ids in the table above are used; the rest were candidates.
- `captures/sfx/oga2/` (about 162 MB), from opengameart.org:
  `owlish.zip` (142 MB, "Sound Effects Pack": the only one of these now used, see above), `pings_scrapes.7z` (8.2 MB), `neostead_breathing.7z` (8.1 MB),
  `doorset.7z` (3.3 MB), `sfx_100_v2.zip` (2.4 MB), `hits_punches.7z` (1.7 MB), `elevator_door.wav` (1.3 MB),
  `metal_steps.7z` (0.7 MB), `wet_squish.7z` (0.6 MB), `breathing_tired.wav` (0.6 MB),
  `paper_rustling.wav` (0.4 MB), and six `subway_*-footstep.ogg` (about 70 KB together).

Also installed, outside this folder: earshot itself (a `uv` tool) and its two listening models (about 1.1 GB,
in the user's cache folder under `earshot`).
