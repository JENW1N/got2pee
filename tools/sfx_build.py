"""Cut real recordings (captures/sfx, all CC0 / public domain) into the game's sound slots.

    python -I tools/sfx_build.py            -> public/sfx/*.ogg  +  src/game/sfx_files.js

The user (2026-11-18): "the sound quality just sounds like generic ai games". The earlier build chose and
shaped sounds from graphs: game-pack one-shots pitched, filtered and layered until they measured right.
Heard with earshot (tools/sfx_ears.py) they read as "a snare hit", "a kick drum", "an error buzz", and as
code-synthesised. So the rule of this build:

    plain recordings of the real thing, trimmed and levelled, and nothing else.

No pitching, no baked echo (the engine's own corridor does that, src/game/sound.js), no layering except the
one place two things really do happen at once (the blade landing). Every recording and every trim below was
picked by listening with earshot: `rank` to choose the recording, `find` for the moments in it (start, end in
seconds), `realness` to throw out anything that sounds made. Sources: BigSoundBank (Joseph Sardin, CC0) ids
in captures/sfx/bsb and bsb2; OpenGameArt CC0 packs in captures/sfx/oga. A slot's level is the level of the
voice it replaces, so the mix does not move.
"""
import json, os, subprocess, sys, time
import numpy as np
from scipy import signal

SR = 44100
SRC = "captures/sfx"
OUT = "public/sfx"
B1, B2 = SRC + "/bsb/", SRC + "/bsb2/"
B3 = SRC + "/bsb_hiss/"      # three BigSoundBank recordings fetched on 2026-11-22 for Ethan (1169, 1170, 1171)
B4 = SRC + "/bsb_owl/"       # ...and two more the same day (1400, 1403: a barn owl)
OW = SRC + "/ow/"      # OpenGameArt "Sound Effects Pack" (Owlish Media, CC0), unpacked under short names: see ow/names.json


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True)
    assert raw.returncode == 0 and len(raw.stdout), path + ": " + raw.stderr.decode()[:200]
    return np.frombuffer(raw.stdout, np.float32).astype(np.float64)


_cache = {}
def bsb(i):
    if i not in _cache:
        p = next((d + i + ".ogg" for d in (B2, B3, B4) if os.path.exists(d + i + ".ogg")), B1 + i + ".ogg")
        _cache[i] = load(p)
    return _cache[i]


BUILD = "debug/sfx/_build"      # everything is cut here first: public/sfx is only touched at the very end (someone may be playing)


def save(name, x):
    x = np.clip(x, -0.98, 0.98).astype(np.float32)
    path = f"{BUILD}/{name}.ogg"
    p = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "libvorbis", "-q:a", "6", path], input=x.tobytes(), capture_output=True)
    assert p.returncode == 0, p.stderr.decode()[:300]
    print(f"  {name:18s} {len(x)/SR:5.2f}s peak {np.abs(x).max():.2f} rms {np.sqrt((x*x).mean()):.3f}")
    return "/sfx/" + name + ".ogg"


def fade(x, a=0.004, r=0.05):
    x = x.copy(); na, nr = max(1, min(int(a * SR), len(x) // 4)), max(1, min(int(r * SR), len(x) // 2))
    x[:na] *= np.linspace(0, 1, na); x[-nr:] *= np.linspace(1, 0, nr) ** 2
    return x


def take(i, t0, t1, pre=0.006, post=0.06, a=0.003, r=0.06):
    """A trim of recording i from t0 to t1 (earshot's times), with a little room either side and soft edges."""
    x = bsb(i); return fade(x[max(0, int((t0 - pre) * SR)):int((t1 + post) * SR)], a, r)


def clip(path, t0=None, t1=None, pre=0.006, post=0.06, a=0.003, r=0.06):
    """The same as take(), for a recording given by path (whole file when no times are given)."""
    if path not in _cache: _cache[path] = load(path)
    x = _cache[path]
    return fade(x if t0 is None else x[max(0, int((t0 - pre) * SR)):int((t1 + post) * SR)], a, r)


def pulls(x, n, dur, a=0.05, r=0.2):
    """The n busiest stretches of a texture (cloth, plastic), none overlapping: one handful of it each."""
    w, hop = int(dur * SR), SR // 50; c = np.concatenate([[0.0], np.cumsum(x * x)])
    starts = np.arange(0, max(1, len(x) - w), hop); e = c[starts + w] - c[starts]; out, used = [], []
    for k in np.argsort(-e):
        if len(out) == n: break
        i = int(starts[k])
        if any(abs(i - j) < w for j in used): continue
        used.append(i); out.append(fade(x[i:i + w], a, r))
    return out


def peak(x, p): return x * (p / max(np.abs(x).max(), 1e-9))
def rms(x, r): return x * (r / max(np.sqrt((x * x).mean()), 1e-9))
def lowpass(x, f, order=2): return signal.sosfilt(signal.butter(order, f, "low", fs=SR, output="sos"), x)
def highpass(x, f, order=2): return signal.sosfilt(signal.butter(order, f, "high", fs=SR, output="sos"), x)


def mix(*parts):
    n = max(len(p) for p in parts); out = np.zeros(n)
    for p in parts: out[:len(p)] += p
    return out


def at(x, t): return np.concatenate([np.zeros(int(t * SR)), x])


def loopify(x, xf=0.5):
    """Crossfade the tail into the head so the clip repeats without a click."""
    n = int(xf * SR); body = x[n:len(x) - n].copy(); head, tail = x[:n], x[len(x) - n:]
    w = np.linspace(0, 1, n)
    return np.concatenate([tail * np.sqrt(1 - w) + head * np.sqrt(w), body])


def chain(parts, xf=0.25, level=0.1):
    """Clips end to end, each fading into the next (equal power)."""
    n = int(xf * SR); w = np.linspace(0, 1, n); out = np.zeros(sum(len(q) for q in parts)); pos = 0
    for q in parts:
        q = rms(q, level).copy(); q[:n] *= np.sqrt(w); q[-n:] *= np.sqrt(1 - w)
        out[pos:pos + len(q)] += q; pos += len(q) - n
    return out[:pos]


def calmest(x, dur, hop=1.0):
    """The stretch of a long recording with the fewest bumps in it (lowest peak for its level)."""
    n, h = int(dur * SR), int(hop * SR); best = None
    for i in range(0, max(1, len(x) - n), h):
        w = x[i:i + n]; c = np.abs(w).max() / max(np.sqrt((w * w).mean()), 1e-9)
        if best is None or c < best[0]: best = (c, i)
    return x[best[1]:best[1] + n]


def many(name, i, trims, level, **kw):
    return [save(f"{name}_{k+1}", peak(take(i, a, b, **kw), level)) for k, (a, b) in enumerate(trims)]


def main():
    os.makedirs(OUT, exist_ok=True); os.makedirs(BUILD, exist_ok=True)
    for f in os.listdir(BUILD):
        if f.endswith(".ogg"): os.remove(os.path.join(BUILD, f))
    F = {}

    # ---- you. Slippers on a wooden floor (0373): thirteen steps of a man walking; the seven cleanest.
    F["step_walk"] = many("step_walk", "0373", [(7.99, 8.38), (0.88, 1.20), (1.58, 1.94), (2.42, 2.79), (0.12, 0.39), (2.94, 3.38), (3.69, 4.07)], 0.33)
    # sneaking: light steps on parquet (0376), the soft ones
    F["step_sneak"] = many("step_sneak", "0376", [(9.72, 10.21), (1.67, 1.95), (8.31, 8.62), (24.72, 24.93), (0.06, 0.24), (26.46, 26.85)], 0.1)
    # running: a man's solid steps on a wooden floor (0165)
    F["step_run"] = many("step_run", "0165", [(7.43, 7.74), (6.14, 6.36), (6.76, 7.03), (5.45, 5.68), (0.37, 0.72), (8.13, 8.40)], 0.43)
    # your breath: a man breathing slowly through his nose (2195); out of breath, a man panting (1103). Breaths
    # alternate in the recordings, so every other one is taken as "in".
    # (2026-11-19: breaths triggered one at a time on a timer are a tell. These are people actually breathing, left to
    # run, and the engine fades between them: calm, out of breath, afraid. None has any voice in it, measured.)
    F["breath_calm"] = save("breath_calm", rms(loopify(bsb("2195")[int(2 * SR):int(29 * SR)], 1.0), 0.04))
    F["breath_run"] = save("breath_run", rms(loopify(bsb("1103"), 0.6), 0.06))
    F["breath_fear"] = save("breath_fear", rms(loopify(clip(OW + "hum05.wav", a=0.001, r=0.001), 0.6), 0.045))                 # "breath-male": quick, shallow
    # the gasp: someone actually gasping ("freakedbreath", and three out of "gasp1")
    F["gasp"] = [save("gasp_1", peak(clip(OW + "hum11.wav", a=0.01, r=0.15), 0.7))] + [save(f"gasp_{k+2}", peak(clip(OW + "hum12.wav", a, b, pre=0.03, post=0.1, a=0.01, r=0.12), 0.7)) for k, (a, b) in enumerate([(0.17, 0.46), (1.22, 1.70), (3.84, 4.43)])]
    # your clothes: a blanket being moved, in handfuls; one goes with every step (the engine does that)
    # (2026-11-22: the nine handfuls used to be the nine loudest 0.42 s of two takes, and most of them were heard as nothing
    # in particular: too short to be anything. Now every three-quarter second of four takes was listened to on its own, and
    # these are the eight that read as cloth as they are cut. Longer, so a touch quieter: the same amount of cloth in a step.)
    F["cloth"] = [save(f"cloth_{k+1}", peak(clip(OW + f"cloth{n}.wav", t, t + 0.75, pre=0, post=0, a=0.06, r=0.3), 0.06)) for k, (n, t) in enumerate(
        [("02", 1.50), ("02", 5.25), ("04", 1.50), ("02", 0.00), ("04", 0.25), ("02", 4.50), ("06", 2.75), ("06", 3.50)])]
    F["blanket"] = [save("blanket_1", peak(clip(OW + "cloth02.wav", 6.58, 8.57, a=0.05, r=0.4), 0.22)), save("blanket_2", peak(clip(OW + "cloth06.wav", 0.21, 1.73, a=0.05, r=0.4), 0.22))]
    F["pickup"] = [save(f"pickup_{k+1}", peak(q, 0.12)) for k, q in enumerate(pulls(clip(OW + "cloth04.wav", a=0.001, r=0.001), 2, 0.35) + pulls(clip(OW + "cloth05.wav", a=0.001, r=0.001), 1, 0.35))]
    F["exhale"] = [save("exhale", peak(pulls(bsb("1404"), 1, 2.4, a=0.15, r=0.7)[0], 0.25))]                                 # the three seconds are over: a man's long breath out through the nose
    F["yawn"] = [save("yawn", peak(clip(OW + "hum19.wav", 0.28, 1.33, pre=0.1, post=0.3, a=0.08, r=0.3), 0.25))]              # breath only: no voice in it

    # ---- Bill. Hard shoes on a stone staircase (0606): the heaviest real steps there are in the library.
    F["bill_step"] = many("bill_step", "0606", [(7.56, 8.22), (13.86, 14.46), (15.85, 16.41), (11.69, 12.19), (9.10, 9.65), (2.31, 2.67), (1.14, 1.65)], 0.64, post=0.1, r=0.12)
    # the sword on the floor: eight recorded drags end to end (OpenGameArt "scrapes"; heard as a metal scrape, real)
    scr = chain([load(f"{SRC}/oga/scrapes/scrape-{i}.ogg") for i in range(1, 9)])
    F["bill_scrape"] = save("bill_scrape", rms(loopify(highpass(scr, 300), 0.25), 0.04))
    F["stir_scrape"] = save("stir_scrape", rms(loopify(lowpass(scr, 4500), 0.25), 0.04))      # the same drag with the top taken off: it is a long way down the hall
    # the cut: a sword through the air, three takes (0572)
    F["bill_whoosh"] = many("bill_whoosh", "0572", [(3.51, 3.65), (2.35, 2.49), (7.57, 7.71)], 0.22, pre=0.07, post=0.16, a=0.03, r=0.12)
    # a miss: an iron bar on the ground (0234), sheet-steel bars dropped (1775, 1773)
    F["bill_thud"] = [save(f"bill_thud_{k+1}", peak(take(i, a, b, post=0.5, r=0.4), 0.6)) for k, (i, a, b) in enumerate([("0234", 0.02, 0.74), ("1775", 0.03, 0.94), ("1773", 0.05, 0.59)])]
    # the blade landing: a real punch (0444) and, under it, a wet one (2602). The only layered sound in the game.
    F["bill_hit"] = save("bill_hit", peak(mix(peak(take("0444", 1.16, 1.29, post=0.2, r=0.15), 1), at(peak(take("2602", 0.25, 1.1, a=0.01, r=0.4), 0.75), 0.012)), 0.95))

    # ---- Anderson. Light shoes coming down wooden stairs (3213): quick, small, close together.
    F["and_step"] = many("and_step", "3213", [(3.10, 3.40), (2.57, 2.87), (0.89, 1.19), (6.08, 6.38), (5.52, 5.82), (4.88, 5.18), (3.70, 3.93)], 0.19, post=0.02, r=0.08)
    # he lets go and runs: someone running, going away (1319)
    F["and_flee"] = save("and_flee", peak(fade(bsb("1319")[int(16.2 * SR):int(18.5 * SR)], 0.01, 1.3), 0.2))
    # his head comes round your door: a man's sigh, close (1405)
    F["and_peek"] = save("and_peek", peak(fade(bsb("1405")[int(1.6 * SR):int(4.3 * SR)], 0.2, 0.7), 0.3))
    # when he is near you can hear him breathe (2195, half a minute of it)
    F["and_near"] = save("and_near", rms(loopify(bsb("2195")[int(30 * SR):int(62 * SR)], 1.0), 0.08))
    # you look round and he is nearer: a big metal barrier slamming, somewhere (2360)
    F["and_closer"] = save("and_closer", peak(take("2360", 0.23, 1.39, r=0.5), 0.5))

    # ---- Ethan. He goes on all his limbs: hands and feet on the hard floor, many of them and small. No shoe in it.
    # Looked for on 2026-11-22 among what is on disk (nothing fetched). There is no recording of a hand or a bare foot
    # on a floor, so these are the nearest real things: three light dry slaps of skin from one run of takes (2466,
    # 2464, 2465; the brighter takes of the run read as "a whip crack", the last two as "a keyboard key" and "a
    # finger snap", so they are left out), and from the Owlish pack a slap ("slap2") and a hand landing on a shoulder
    # ("shouldergrab": the soft one, for a foot). The cuts as built, each read twice as "a bare hand slapping a hard
    # floor": +2.1 to +2.6, against "a footstep in shoes" +1.6 or less (the game's own shoe steps read +1.9 to +4.1 as
    # shoes on the same scale), "a mouse click" +1.0 or less, "a drum hit" +1.8 or less, "a hand clap" +2.3 or less.
    # Plausible, not strong. Left to name them itself earshot says "a keyboard key press" or "a box lid closing" (it
    # says the first of Anderson's steps too). A quiet clap out of "solo-clap" was tried as a sixth and read as a clap.
    F["eth_step"] = [save(f"eth_step_{k+1}", peak(take(i, a, b, pre=0.004, post=0.2, a=0.002, r=0.15), 0.3)) for k, (i, a, b) in enumerate([("2466", 0.06, 0.29), ("2464", 0.02, 0.32), ("2465", 0.05, 0.32)])] \
        + [save(f"eth_step_{k+4}", peak(clip(OW + f, a, b, pre=0.004, post=0.2, a=0.002, r=0.15), lv)) for k, (f, a, b, lv) in enumerate([("imp30.wav", 0.004, 0.33, 0.2), ("imp29.wav", 0.13, 0.39, 0.3)])]   # (the slap is the fullest of the five: turned down to sit with the rest)
    # his hiss. THERE IS NO HISS ON DISK (no cat, no snake, nobody hissing): this is a STAND-IN. A man breathing hard
    # through his open mouth (1345, the loud start of it): three of his breaths, each one the hard breath out and the
    # breath back in after it, cut where the breath out is already up. The cuts as built, each read twice: "a person
    # hissing, a breathy threatening hiss from an open mouth" +4.2 to +4.7, "an animal snarling" +2.5 to +3.3, "a cat
    # hissing" +2.7 to +2.9; against "steam escaping from a valve" +3.3 to +3.9, "a spray can hissing" +2.4 to +2.8,
    # wind +0.6 or less, static +0.9 or less; and "a person breathing out hard" +7.2 to +7.7, which is what it is. So it
    # is clear of wind and static, about one above steam, and not a hiss. (The lone hard breath 1603 read +4.5 whole
    # but +2.8 once trimmed, under steam at +4.0, so it is not used.) Put a real hiss here when one has been fetched:
    # SOUND_SOURCES.md says which to ask for.
    # (That breath was his hiss until a real one was fetched, the same day: F["eth_hiss"] = many("eth_hiss", "1345",
    # [(12.84, 14.34), (14.54, 16.08), (9.53, 10.98)], 0.5, pre=0.0, post=0.03, a=0.004, r=0.2).)
    # His hiss now: a barn owl's. 1400 is "four territorial hisses of a male barn owl", outdoors, each a second and
    # three quarters of one long rasping hiss, and nothing else is in the recording. Three of the four, each read twice:
    # "a creature hissing, long and rasping" +3.5 to +4.4, "a person hissing" +3.4 to +3.8, "a snake hissing" +2.9 to
    # +3.3, "steam escaping from a valve" +4.6 to +5.0 (a hiss is what steam is), "an owl screeching" +3.7 to +4.3;
    # against wind +1.8 or less, static +2.1 or less, "a person breathing out hard" +2.3 or less (the stand-in read
    # +7.5 on that: it was a breath), and real 0.94 to 0.96. The fourth (the first in the file) is shorter and reads
    # lowest on every hiss. 1403 is the same bird inside its barn: the room is in it, and it reads more owl than hiss.
    F["eth_hiss"] = many("eth_hiss", "1400", [(14.83, 16.55), (4.83, 6.57), (10.03, 11.75)], 0.5, pre=0.04, post=0.2, a=0.012, r=0.25)
    # The three recordings fetched for his hiss on 2026-11-22 (BigSoundBank 1169, 1170, 1171: "hissing to call, made by
    # a human") turned out to be what their description says: four short sharp calls each, a sixth to a third of a
    # second long, a "tss!" between the teeth, nearly a whistle (the energy sits in one line near 2 kHz). Cut out one at
    # a time and read twice, each is "steam escaping from a valve" +3.0 to +3.9 and "a person hissing" only +1.1 to
    # +2.6, where the breath above read +4.2 to +4.7: so none of them is his hiss. What they
    # are is short and sharp, so the two that read most like a person (and most like a real recording, 0.71 and 0.74)
    # are the spit he makes as he springs: a different sound, and a true one.
    F["eth_spit"] = [save("eth_spit_1", peak(take("1170", 3.63, 3.92, pre=0.03, post=0.12, a=0.003, r=0.1), 0.6)),
                     save("eth_spit_2", peak(take("1171", 2.30, 2.62, pre=0.03, post=0.12, a=0.003, r=0.1), 0.6))]

    # ---- the place
    F["room_hum"] = save("room_hum", rms(loopify(bsb("0125"), 0.6), 0.034))                                    # a desktop computer's fan
    tone, vent = calmest(bsb("2458"), 36), bsb("1032")                                           # a house at night; an extractor fan somewhere in it
    vent = np.tile(loopify(vent, 1.0), int(np.ceil(len(tone) / (len(vent) - SR))))[:len(tone)]
    F["corridor_drone"] = save("corridor_drone", rms(loopify(mix(rms(tone, 1), rms(vent, 0.45)), 1.5), 0.08))
    F["stir_swell"] = save("stir_swell", rms(loopify(lowpass(bsb("3598")[int(5 * SR):int(35 * SR)], 160, 4), 1.5), 0.2))   # big ventilation, only the bottom of it
    # the building: hot metal ticking as it cools (3093), doors slamming (0223, 0103, 1339). Far away is the engine's job.
    # (one tick in each stretch is far louder than the rest: evened out, or all but that one are lost)
    F["pipe_knock"] = [save(f"pipe_knock_{k+1}", peak(np.tanh(peak(take("3093", a, b, a=0.05, r=0.4), 1) * 7), 0.29)) for k, (a, b) in enumerate([(13.26, 15.91), (1.33, 3.98)])]
    F["far_door"] = [save(f"far_door_{k+1}", peak(take(i, a, b, post=0.7, r=0.5), 0.38)) for k, (i, a, b) in enumerate([("0223", 0.94, 1.39), ("0103", 1.92, 2.27), ("0223", 2.77, 3.25)])]
    sting = load(SRC + "/oga/jumpscare.wav")
    F["sting"] = save("sting", peak(fade(sting, 0.002, 0.4), 0.9))
    # he stirs: metal shrieking, a long way off (2359)
    F["stir_wake"] = save("stir_wake", peak(lowpass(take("2359", 1.05, 2.65, a=0.15, r=0.8), 3000), 0.3))

    # ---- the errands
    F["door_open"] = [save("door_open", peak(fade(bsb("3205")[int(0.15 * SR):int(3.25 * SR)], 0.02, 0.3), 0.35))]          # a door creaking open
    F["door_close"] = many("door_close", "0377", [(6.03, 6.71), (7.93, 8.47)], 0.4, post=0.15, r=0.15)                      # a light interior door, shut
    F["locked"] = many("locked", "0617", [(5.91, 6.50), (3.60, 4.38)], 0.35, post=0.1, r=0.12)                               # a stiff doorknob, tried
    F["knock"] = [save("knock", peak(take("0015", 3.40, 3.97, post=0.2, r=0.18), 0.6))]                                      # knock-knock-knock, on a light door
    F["flush"] = save("flush", peak(fade(bsb("0838")[:int(7.7 * SR)], 0.01, 1.2), 0.33))
    F["pee"] = save("pee", rms(loopify(bsb("1718")[int(0.6 * SR):int(12.6 * SR)], 0.6), 0.018))
    F["tap"] = save("tap", rms(loopify(calmest(bsb("0652"), 12), 0.8), 0.03))                                              # a tap running into a sink
    # the trash bag at every step: a plastic film wrapper handled (0844), in pulls of about half a second
    # (a third of a second of it read as a key click; this long, it reads as what it is)
    # (2026-11-19: three quarters of a second of a crisp packet; the film wrapper read as dry leaves.
    #  2026-11-22: every recording on disk ranked again for "a plastic bag rustling": the crisp packet (1433) is still first and
    #  its second take (1434) third. Forty pulls of them and of the two runners-up measured one by one; these eight read best.)
    F["rustle"] = [save(f"rustle_{k+1}", peak(take(i, t, t + 0.85, pre=0, post=0, a=0.07, r=0.3), 0.2)) for k, (i, t) in enumerate(
        [("1433", 5.04), ("1433", 1.34), ("1433", 2.20), ("1434", 2.16), ("1433", 7.04), ("1434", 5.74), ("1434", 7.68), ("1433", 10.98)])]
    F["bag_drop"] = [save("bag_drop", peak(take("1523", 1.48, 2.23, post=0.15, r=0.2), 0.5))]                               # a full bin bag going into a bin
    F["paper"] = [save("paper_1", peak(clip(OW + "paper04.wav", 0.02, 1.47, a=0.02, r=0.2), 0.14)), save("paper_2", peak(clip(OW + "paper03.wav", a=0.01, r=0.15), 0.14)),
                  save("paper_3", peak(take("2799", 3.96, 5.1, a=0.02, r=0.2), 0.14))]                                      # pages turned; a big sheet unfolded
    # the restroom. Your zip (a bag's zip: the only zip on disk), down and up; and a tap that does not quite shut: single drops,
    # the last ones of water that has just stopped running (1717, 0151, and a tap turned off in Owlish's "tap-water-2").
    F["zip"] = [save(f"zip_{k+1}", peak(clip(OW + "cloth01.wav", a, b, pre=0.03, post=0.1, a=0.01, r=0.1), 0.16)) for k, (a, b) in enumerate([(1.84, 2.23), (5.46, 5.84)])]
    F["drip"] = [save("drip_1", peak(take("1717", 8.89, 9.10, pre=0.01, post=0.05, a=0.004, r=0.08), 0.12)),
                 save("drip_2", peak(take("0151", 25.19, 25.50, pre=0.004, post=0.05, a=0.003, r=0.12), 0.12)),
                 save("drip_3", peak(clip(OW + "water04.wav", 14.49, 14.78, pre=0.004, post=0.03, a=0.003, r=0.1), 0.12)),
                 save("drip_4", peak(take("1717", 8.03, 8.23, pre=0.004, post=0.0, a=0.003, r=0.09), 0.12)),
                 save("drip_5", peak(clip(OW + "water04.wav", 14.19, 14.75, pre=0.004, post=0.03, a=0.003, r=0.12), 0.12))]
    F["roll"] = [save(f"roll_{k+1}", peak(clip(OW + "paper09.wav", a, b, a=0.02, r=0.25), 0.2)) for k, (a, b) in enumerate([(9.44, 10.20), (0.60, 1.51)])]   # tissue pulled
    # the lift that comes for nobody (src/game/director.js liftCome): one ride in a lift (1711), three stretches of it as they
    # are. The last of the travel, the car slowing and stopping; the doors sliding open; the doors sliding shut, and the thud.
    F["lift_come"] = [save("lift_come", peak(take("1711", 16.4, 20.0, pre=0, post=0.1, a=1.6, r=0.5), 0.2))]
    F["lift_open"] = [save("lift_open", peak(take("1711", 23.68, 26.45, pre=0.02, post=0.05, a=0.01, r=0.3), 0.5))]
    F["lift_close"] = [save("lift_close", peak(take("1711", 3.42, 6.95, pre=0.02, post=0.05, a=0.01, r=0.3), 0.5))]

    # ---- the front end and the phone (src/game/front.js, story.js): small real things, kept very quiet
    x = bsb("3093"); i = int(np.argmax(np.abs(x[int(8.9 * SR):int(9.3 * SR)]))) + int(8.9 * SR)
    F["ui_move"] = save("ui_move", peak(fade(x[i - int(0.004 * SR):i + int(0.09 * SR)], 0.002, 0.06), 0.1))          # one tick of cooling metal
    F["ui_pick"] = save("ui_pick", peak(take("0047", 3.17, 3.71, r=0.15), 0.16))                                      # a door bolt going home
    F["phone"] = save("phone", peak(clip(OW + "cloth07.wav", 0.21, 1.09, pre=0.02, post=0.05, a=0.03, r=0.25), 0.1))   # something pulled out of a pocket: fabric (the film wrapper it used to be read as dry leaves)
    F["shoulder"] = [save(f"shoulder_{k+1}", peak(take(i, a, b, pre=0.01, post=0.12, a=0.004, r=0.22), 0.42)) for k, (i, a, b) in enumerate([("2452", 0.20, 0.83), ("2454", 0.32, 0.74), ("2453", 0.15, 0.79)])]   # shouldering past Bill: a body going down on a hard floor, the thud of it
    F["switch"] = save("switch", peak(clip(SRC + "/oga/100-CC0-SFX_0/switch_02.ogg", a=0.002, r=0.08), 0.16))                # a light switch (the tree, the monitors): heard as "a light switch flicked"
    F["chapter"] = save("chapter", peak(lowpass(fade(bsb("3295"), 0.002, 0.5), 900), 0.2))                            # a weight set down on a wooden floor

    for name in ("room_hum", "corridor_drone", "bill_scrape", "stir_scrape", "and_near", "pee", "tap", "stir_swell", "breath_calm", "breath_run", "breath_fear"):
        x = load(f"{BUILD}/{name}.ogg"); n = int(0.4 * SR); r = lambda q: float(np.sqrt((q * q).mean()))
        print(f"  seam {name:15s} last 0.4 s rms {r(x[-n:]):.3f}  first 0.4 s rms {r(x[:n]):.3f}  whole {r(x):.3f}  step at the join {abs(x[0] - x[-1]):.3f}")
    # Only now, with every sound cut and none missing, does public/sfx change: each file is moved over the old one in
    # one step, and what is no longer made is removed last. The folder is never empty and never half a build.
    made = sorted(f for f in os.listdir(BUILD) if f.endswith(".ogg"))
    listed = {os.path.basename(u) for v in F.values() for u in ([v] if isinstance(v, str) else v)}
    assert listed == set(made), ("built and listed differ", sorted(listed ^ set(made)))
    for f in made:
        for attempt in range(20):                                  # (a file being served at this instant is locked for a moment on Windows)
            try: os.replace(os.path.join(BUILD, f), os.path.join(OUT, f)); break
            except PermissionError:
                if attempt == 19: raise
                time.sleep(0.1)
    for f in os.listdir(OUT):
        if f.endswith(".ogg") and f not in listed: os.remove(os.path.join(OUT, f))
    with open("src/game/sfx_files.js", "w", encoding="utf8") as f:
        f.write("// Written by tools/sfx_build.py: which recording stands in for which sound (see SOUNDS in sound.js).\n"
                "// All real recordings, CC0 / public domain: BigSoundBank (Joseph Sardin) and OpenGameArt (scrapes, jumpscare, Owlish Media's pack).\n"
                "// Chosen and trimmed by listening (tools/sfx_ears.py). Delete a line to get that sound's synthesised voice back.\n"
                "export default " + json.dumps(F, indent=2) + ";\n")
    print("slots filled:", len(F), ", ".join(F))


if __name__ == "__main__":
    sys.exit(main())
