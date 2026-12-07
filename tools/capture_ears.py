"""Listening to a whole night as it was actually heard.

src/game/playtest.js plays a night in real time and takes down what the sound engine sent to the speakers
(debug/capture/<name>.wav) with a log of what was happening when (debug/capture/<name>.json). This reads both:

    EP="$APPDATA/uv/tools/earshot/Scripts/python.exe"
    EARSHOT_OFFLINE=1 "$EP" -I tools/capture_ears.py night1

  - the levels of the whole thing: peak, how much of it is silence, how loud each ten seconds is
  - for each thing the log says happened, whether it can be heard at that moment (earshot's match of the stretch of
    recording against a description of the sound, next to things it should not be mistaken for)

tools/sfx_ears.py checks each recording on its own. This checks the mix: a sound that is right by itself and lost
under the others, or late, or missing, only shows here. Readings as there: z >= 3 strong, 2.5-3 plausible, under 2
not heard. The stretch listened to is the whole mix, so quiet sounds under a loud bed read lower than they do alone.
"""
import json, os, sys, wave
import numpy as np
os.environ.setdefault("EARSHOT_THREADS", "4")
from earshot import api

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "debug", "capture")

# what the log calls a moment -> (seconds before, seconds after, what should be heard, what it must not be mistaken for)
HEAR = {
    "awake": (-9.0, 1.0, "a person yawning and bedding being moved", ["wind", "static hiss"]),
    "note": (-0.3, 1.5, "a sheet of paper being handled", ["static hiss", "leaves"]),
    "bag": (-0.3, 1.8, "a plastic bag rustling", ["static hiss", "paper tearing"]),
    "anderson: his head is round the door": (-1.5, 1.5, "a soft human breath or sigh", ["wind", "static hiss"]),
    "anderson: gone": (-0.5, 3.0, "footsteps running away", ["a drum roll", "typing on a keyboard"]),
    "into the corridor": (0.5, 6.0, "footsteps of a person walking indoors on a hard floor", ["a clock ticking", "typing on a keyboard", "a drum"]),
    "trash": (-0.2, 1.6, "a full plastic trash bag dropped into a bin", ["a drum hit", "a door slam"]),
    "locked": (-0.5, 1.5, "a door handle being turned and rattled", ["keys jingling", "a drawer"]),
    "knock 2": (-1.6, 1.8, "knuckles knocking on a wooden door", ["a drum hit", "a hammer", "footsteps"]),
    "slip": (-0.3, 1.4, "a sheet of paper being handled", ["static hiss", "leaves"]),
    "in: no paper": (-0.3, 2.2, "a door opening with a creak", ["a chair scraping", "a drawer"]),
    "out: no paper": (-6.0, -0.3, "water dripping, single drops in a quiet tiled room", ["rain", "a clock ticking", "typing"]),
    "roll": (-0.3, 1.5, "tissue paper being pulled", ["static hiss", "a zipper"]),
    "lift: coming": (0.2, 3.4, "an electric motor winding down, a lift arriving", ["wind", "traffic", "a vacuum cleaner"]),
    "lift: over": (-9.5, -6.0, "lift doors sliding open", ["a drawer", "a train", "a chair scraping"]),
    "in: the restroom": (-0.3, 2.2, "a door opening with a creak", ["a chair scraping", "a drawer"]),
    "peed": (-6.0, -0.5, "a man urinating into a toilet bowl", ["a tap running", "rain"]),
    "flush": (0.0, 3.5, "a toilet flushing", ["a tap running", "rain", "a waterfall"]),
    "washed": (-3.5, -0.2, "water running from a tap into a sink", ["rain", "a toilet flushing"]),
    "his feet are in the light": (-4.0, 0.5, "heavy footsteps in hard shoes and metal dragged along a floor", ["a clock ticking", "wind"]),
    "he missed": (-1.2, 1.0, "a sword swung through the air and metal striking a hard floor", ["a drum hit", "a door slam"]),
    "past him": (-8.0, -0.5, "a person running indoors, fast footsteps and panting", ["a drum roll", "typing"]),
    "bed": (0.3, 5.0, "a quiet room, the hum of a computer fan", ["wind", "traffic"]),
    "the night is over": (-0.6, 3.0, "a sudden loud horror jump scare hit", ["a drum hit", "an explosion"]),
}


def main(name):
    wav_path, log_path = os.path.join(DIR, name + ".wav"), os.path.join(DIR, name + ".json")
    run = json.load(open(log_path, encoding="utf-8"))
    w = wave.open(wav_path, "rb"); rate, n = w.getframerate(), w.getnframes()
    x = np.frombuffer(w.readframes(n), dtype="<i2").astype(np.float32) / 32768.0
    dur = n / rate
    db = lambda v: round(float(20 * np.log10(max(v, 1e-6))), 1)
    win = rate // 10
    env = np.sqrt(np.mean(x[: len(x) // win * win].reshape(-1, win) ** 2, axis=1))          # a tenth of a second at a time
    out = {"file": name, "seconds": round(dur, 1), "rate": rate, "peak_dbfs": db(float(np.max(np.abs(x)))), "rms_dbfs": db(float(np.sqrt(np.mean(x ** 2)))),
           "clipped": int(np.sum(np.abs(x) > 0.985)), "share_below_-60dB": round(float(np.mean(env < 1e-3)), 3), "share_below_-45dB": round(float(np.mean(env < 5.6e-3)), 3),
           "loudest_tenth_dbfs": db(float(env.max())), "quietest_tenth_dbfs": db(float(env.min())),
           "ten_second_rms_dbfs": [db(float(np.sqrt(np.mean(x[i * rate * 10:(i + 1) * rate * 10] ** 2)))) for i in range(int(dur // 10))]}
    # longest stretch with nothing at all in it (a dropout would show here)
    quiet = env < 3e-4; best = cur = 0; at = 0
    for i, q in enumerate(quiet):
        cur = cur + 1 if q else 0
        if cur > best: best, at = cur, i
    out["longest_dead_stretch"] = {"seconds": round(best / 10, 1), "ending_at": round(at / 10, 1)}
    heard = []
    for m in run["log"]:
        h = HEAR.get(m["what"])
        if not h or m.get("sound") is None: continue
        a, b = max(0.0, m["sound"] + h[0]), min(dur, m["sound"] + h[1])
        if b - a < 0.4: continue
        try:
            r = api.match(wav_path, h[2], alts=h[3], start=a, end=b)
            seg = x[int(a * rate):int(b * rate)]
            heard.append({"moment": m["what"], "at": m["sound"], "from": round(a, 1), "to": round(b, 1), "want": h[2], "z": round(float(r["z"]), 2), "verdict": r["verdict"],
                          "most_like": [f"{t['term']} ({t['z']:+.1f})" for t in r["closest_vocab"][:3]], "rms_dbfs": db(float(np.sqrt(np.mean(seg ** 2)))), "peak_dbfs": db(float(np.max(np.abs(seg))))})
        except Exception as e:
            heard.append({"moment": m["what"], "error": str(e)[:160]})
    out["heard"] = heard
    json.dump(out, open(os.path.join(DIR, name + ".ears.json"), "w", encoding="utf-8"), indent=1)
    print(json.dumps({k: v for k, v in out.items() if k != "heard"}))
    for h in heard:
        if "z" in h: print(f"{h['moment'][:38]:38s} {h['verdict']:9s} z {h['z']:+5.2f}  {h['rms_dbfs']:6.1f} dB  | {', '.join(h['most_like'])}")
        else: print(h)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "night")
