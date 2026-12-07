"""Listening checks for the game's sounds, with earshot (github.com/Leonxlnx/earshot; installed as a uv tool).

Run with earshot's own Python, isolated, from the project root:

    EP="$APPDATA/uv/tools/earshot/Scripts/python.exe"
    "$EP" -I tools/sfx_ears.py audit                      # every built sound in public/sfx against what it is meant to be
    "$EP" -I tools/sfx_ears.py rank "<description>" DIR.. # which recordings sound most like the description
    "$EP" -I tools/sfx_ears.py find FILE "<description>"  # the best moments inside a long recording (trims in seconds)
    "$EP" -I tools/sfx_ears.py job jobs.json out.json     # many rank / find / match / realness calls with the models loaded once

Readings: z >= 3 strong, 2.5-3 plausible, 2-2.5 weak, under 2 no match. p_real: likely real at >= 0.77,
likely code-synthesised at <= 0.17 (clips up to 6 s). Nothing here is taste: it says what a sound sounds
like, not whether it is good.
"""
import glob, json, os, sys
os.environ.setdefault("EARSHOT_THREADS", "4")
from earshot import api

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SFX = os.path.join(ROOT, "public", "sfx")

# what each slot is meant to sound like (source, material, action, character), and what it must not be mistaken for
WANT = {
    "step_walk": ("a single soft footstep of a person walking indoors on a hard floor", ["a finger tap on a table", "static hiss", "a drum hit"]),
    "step_run": ("a single footstep of a person running indoors on a hard floor", ["a finger tap on a table", "static hiss", "a drum hit"]),
    "step_sneak": ("a very quiet soft footstep on a floor", ["static hiss", "a mouse click"]),
    "breath_calm": ("a person breathing slowly and quietly through the nose", ["wind", "static hiss", "ocean waves"]),
    "breath_run": ("a person out of breath, panting after running", ["wind", "static hiss", "a dog panting"]),
    "breath_fear": ("a frightened person breathing fast and shallow", ["wind", "static hiss", "a dog panting"]),
    "cloth": ("clothes rustling as a person moves", ["static hiss", "paper", "leaves"]),
    "blanket": ("a blanket or bedding being moved", ["static hiss", "paper", "leaves"]),
    "pickup": ("a hand grabbing fabric", ["static hiss", "paper", "a mouse click"]),
    "exhale": ("a person breathing out slowly, a long sigh through the nose", ["wind", "static hiss", "a spray can"]),
    "yawn": ("a person yawning", ["wind", "a sigh", "a whoosh"]),
    "roll": ("tissue paper being pulled", ["static hiss", "leaves", "a zipper"]),
    "zip": ("a zipper being zipped, a trouser zip", ["a camera shutter click", "a rubber stretch", "paper tearing"]),
    "drip": ("a single drop of water dripping", ["a finger tap on a table", "a mouse click", "pouring water"]),
    "lift_come": ("an elevator motor humming and winding down as the car arrives", ["a fridge hum", "wind", "traffic"]),
    "lift_open": ("elevator doors sliding open", ["a drawer", "a garage door", "a train door"]),
    "lift_close": ("elevator doors sliding shut with a thud", ["a drawer", "a garage door", "a car door"]),
    "ui_move": ("a single small metallic tick", ["a mouse click", "a drum hit", "a beep"]),
    "ui_pick": ("a door bolt or latch clicking", ["a mouse click", "a drum hit", "a beep"]),
    "phone": ("something pulled out of a pocket, a soft rustle", ["static hiss", "paper", "a mouse click"]),
    "shoulder": ("a person bumping into another person, a dull body thud", ["a drum hit", "a door slam", "a gunshot"]),
    "switch": ("a light switch being flicked", ["a mouse click", "a drum hit", "a beep"]),
    "chapter": ("a heavy object set down on a wooden floor, a low thud", ["a kick drum", "a door slam", "an explosion"]),
    "gasp": ("a person gasping, a sharp breath in", ["wind", "static hiss", "a spray can"]),
    "bill_step": ("a heavy footstep in hard shoes on a stone floor", ["a kick drum", "a door slam", "a hammer"]),
    "bill_scrape": ("metal being dragged and scraped along a concrete floor", ["static hiss", "wind", "a violin"]),
    "stir_scrape": ("metal being dragged along a floor", ["static hiss", "wind", "traffic"]),
    "bill_whoosh": ("a sword or stick swung fast through the air, a whoosh", ["wind", "a synthesizer sweep", "a car passing"]),
    "bill_thud": ("a metal bar or sword striking a hard floor, a clang", ["a drum hit", "a gunshot", "a bell"]),
    "bill_hit": ("a heavy wet impact on a body, a punch with a squelch", ["a drum hit", "a gunshot", "a door slam"]),
    "and_step": ("a quick light footstep on a floor", ["a finger tap", "static hiss", "a mouse click"]),
    "and_flee": ("footsteps running away", ["a drum roll", "typing on a keyboard", "rain"]),
    "eth_step": ("a bare hand slapping a hard floor", ["a footstep in shoes", "a mouse click", "a drum hit"]),
    "eth_hiss": ("a creature hissing, long and rasping", ["wind", "static noise", "a person breathing out hard"]),
    "eth_spit": ("a person hissing, a short sharp hiss between the teeth", ["steam from a valve", "a person whistling", "a cymbal"]),
    "and_peek": ("a soft human breath or sigh close to the microphone", ["wind", "static hiss", "a synthesizer sweep"]),
    "and_near": ("a man breathing slowly and quietly", ["wind", "static hiss", "ocean waves"]),
    "and_closer": ("a sudden heavy metallic slam", ["a drum hit", "a gunshot", "thunder"]),
    "room_hum": ("the quiet hum of a computer fan in a small room", ["wind", "traffic", "a synthesizer drone"]),
    "corridor_drone": ("a quiet empty building at night, room tone with a ventilation hum", ["wind", "traffic", "a synthesizer drone"]),
    "stir_swell": ("a deep low rumble of ventilation", ["wind", "traffic", "thunder"]),
    "pipe_knock": ("metal ticking and clicking as it cools, pipes ticking", ["a clock ticking", "typing", "rain"]),
    "far_door": ("a door slamming shut", ["a drum hit", "an explosion", "a gunshot"]),
    "sting": ("a sudden loud horror jump scare hit", ["a drum hit", "an explosion", "a scream"]),
    "stir_wake": ("a shriek of metal, a metal gate grinding", ["a violin", "a scream", "brakes squealing"]),
    "door_open": ("a door opening with a creak", ["a chair scraping", "a drawer", "a zipper"]),
    "door_close": ("a door closing shut", ["a drum hit", "a drawer", "a box dropped"]),
    "locked": ("a door handle being turned and rattled", ["keys jingling", "a drawer", "a typewriter"]),
    "knock": ("knuckles knocking three times on a wooden door", ["a drum hit", "a hammer", "footsteps"]),
    "flush": ("a toilet flushing", ["a tap running", "rain", "a waterfall"]),
    "pee": ("a man urinating into a toilet bowl", ["a tap running", "rain", "pouring a drink"]),
    "tap": ("water running from a tap into a sink", ["rain", "a waterfall", "a toilet flushing"]),
    "rustle": ("a plastic bag rustling", ["static hiss", "paper tearing", "leaves"]),
    "bag_drop": ("a full plastic trash bag dropped into a bin", ["a drum hit", "a punch", "a door slam"]),
    "paper": ("a sheet of paper being handled", ["static hiss", "leaves", "a plastic bag"]),
}


def brief_match(path, name, start=None, end=None):
    q, alts = WANT[name]
    m = api.match(path, q, alts=alts, start=start, end=end)
    near = m["closest_vocab"][0]
    r = api.realness(path, start=start, end=end)
    return {"z": round(float(m["z"]), 2), "verdict": m["verdict"], "p_vs_alts": round(float(m.get("p_vs_alts") or 0), 2),
            "most_like": f"{near['term']} (z {near['z']:+.1f})", "p_real": r.get("p_real"), "real": r.get("verdict"),
            "why": (r.get("why") or "")[:90], "peak": m["peak_dbfs"]}


def audit():
    rows = []
    for path in sorted(glob.glob(os.path.join(SFX, "*.ogg"))):
        base = os.path.splitext(os.path.basename(path))[0]
        name = base.rstrip("0123456789").rstrip("_") if base.rstrip("0123456789").rstrip("_") in WANT else base
        if name not in WANT:
            rows.append({"file": base, "note": "no description for this slot"}); continue
        try: rows.append({"file": base, "slot": name, **brief_match(path, name)})
        except Exception as e: rows.append({"file": base, "error": str(e)[:160]})
    return rows


def job(spec):
    out = []
    for j in spec:
        try:
            k = j["do"]
            if k == "rank":
                r = api.rank(j["paths"], j["query"], top=j.get("top", 8))
                res = [{"name": os.path.relpath(x["path"], ROOT).replace("\\", "/"), "z": x["z"], "verdict": x["verdict"], "most_like": x["sounds_most_like"]} for x in r["results"]]
            elif k == "find":
                r = api.find(j["path"], j["query"], top=j.get("top", 5), kind=j.get("kind", "auto"))
                res = [{kk: s[kk] for kk in ("start", "end", "duration", "z", "verdict", "kind", "peak_dbfs", "cut")} for s in r["segments"]]
            elif k == "match":
                m = api.match(j["path"], j["query"], alts=j.get("alts"), start=j.get("start"), end=j.get("end"))
                res = {"z": round(float(m["z"]), 2), "verdict": m["verdict"], "most_like": [f"{n['term']} ({n['z']:+.1f})" for n in m["closest_vocab"][:3]]}
            elif k == "realness":
                r = api.realness(j["path"], start=j.get("start"), end=j.get("end"))
                res = {"p_real": r.get("p_real"), "verdict": r.get("verdict"), "why": (r.get("why") or "")[:120]}
            elif k == "describe":
                d = api.describe(j["path"], start=j.get("start"), end=j.get("end")) if j.get("end") else api.describe(j["path"])
                res = d.get("summary", "")[:600]
            else: res = "unknown job"
            out.append({**{kk: vv for kk, vv in j.items() if kk != "paths"}, "result": res})
        except Exception as e:
            out.append({**{kk: vv for kk, vv in j.items() if kk != "paths"}, "error": str(e)[:200]})
    return out


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "audit"
    if cmd == "audit":
        rows = audit()
        json.dump(rows, open(os.path.join(ROOT, "debug", "sfx", "ears_audit.json"), "w"), indent=1)
        for r in rows:
            if "z" in r: print(f"{r['file']:18s} {r['verdict']:9s} z {r['z']:+5.2f}  real {str(r['p_real']):5s} {str(r['real'])[:22]:22s} | {r['most_like']}")
            else: print(r)
    elif cmd == "rank":
        for x in job([{"do": "rank", "query": sys.argv[2], "paths": sys.argv[3:], "top": 12}])[0]["result"]: print(x)
    elif cmd == "find":
        for x in job([{"do": "find", "path": sys.argv[2], "query": sys.argv[3], "top": 6}])[0]["result"]: print(x)
    elif cmd == "job":
        res = job(json.load(open(sys.argv[2], encoding="utf-8")))
        json.dump(res, open(sys.argv[3], "w", encoding="utf-8"), indent=1)
        print("wrote", sys.argv[3], len(res))
