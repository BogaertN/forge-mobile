"""4.9.244 (plan 229 step 12b): compile a what-happens-if question into a physical scene specification.

The question's intervention (cause_effect.intervention_of) is read as a kāraka frame: kriyā = the action (push, drop,
throw), karma = the body (its noun + shape adjectives), adhikaraṇa = the surface it stands on, and the point the
force is applied at (top / bottom / middle / a stated height). Dimensions, mass and friction come from the question
when stated, or when two publishers or a measured receipt supplied them. Nothing here predicts an
outcome: the scene goes to the Simulation Router, whose solver measures it. A scene that misses what a solver needs
(no body, no application point for a push, an unknown noun) is returned as a hold with the missing slot named.
No model. Pure Python (runs in Pyodide and on the backend runner).
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

SCHEMA = "FORGE-SIM-SCENE/v1"
# CODATA standard gravity. The only physical constant this compiler keeps, and only as this cited record.
GRAVITY = {"value": 9.80665, "unit": "m/s^2", "source": "CODATA standard gravity g = 9.80665 m/s^2"}
# FORGE push convention, not a measured property: the same steady horizontal force on every surface.
PUSH = {"margin": 1.25, "duration_s": 0.5, "note": "FORGE push convention: a steady horizontal force at the stated point, 1.25 x the smallest force that would start the body moving, for 0.5 s. The solver decides which way it moves."}
_LEX: dict[str, Any] | None = None

_UNITS = {"m": 1.0, "meter": 1.0, "meters": 1.0, "metre": 1.0, "metres": 1.0, "cm": 0.01, "centimeter": 0.01,
          "centimeters": 0.01, "centimetre": 0.01, "centimetres": 0.01, "mm": 0.001, "millimeters": 0.001,
          "ft": 0.3048, "foot": 0.3048, "feet": 0.3048, "in": 0.0254, "inch": 0.0254, "inches": 0.0254}
_NUM = r"(\d+(?:\.\d+)?)"
_UNIT = r"(m|meters?|metres?|cm|centimet(?:er|re)s?|mm|millimeters?|ft|foot|feet|inch(?:es)?)"
_PUSH = {"push", "shove", "nudge", "tap", "poke", "flick", "hit", "kick", "bump"}
_DROP = {"drop", "release", "let"}
_THROW = {"throw", "launch", "toss", "fire", "kick"}


def _words(text: str) -> list[str]:
    out: list[str] = []
    cur: list[str] = []
    for ch in str(text or "").lower():
        if "a" <= ch <= "z":
            cur.append(ch)
        elif cur:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return out


def _lexicon() -> dict[str, Any]:
    """The sourced WordNet files. Core, then extended, then the complete tier."""
    global _LEX
    if _LEX is not None:
        return _LEX
    merged: dict[str, Any] = {"L": {}}
    roots = [Path(__file__).resolve().parents[2] / "data", Path("/data"), Path.cwd() / "data"]
    for root in roots:
        for name in ("lexicon.json", "lexicon-ext.json", "lexicon-pro.json"):
            path = root / name
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            for word, row in (data.get("L") or {}).items():
                merged["L"].setdefault(str(word).lower(), row)
    _LEX = merged
    return merged


def _glosses(word: str) -> list[str]:
    key = "center" if str(word or "").lower() == "centre" else str(word or "").lower()
    row = (_lexicon().get("L") or {}).get(key)
    out: list[str] = []
    if not isinstance(row, list):
        return out
    for block in row:
        if not isinstance(block, list) or len(block) < 2:
            continue
        for sense in block[1] or []:
            if isinstance(sense, list) and len(sense) >= 3 and sense[2]:
                out.append(str(sense[2]))
    return out


def point_fraction(name: str | None) -> float | None:
    """A push point is a place on the body. The lexicon definition names the extreme or the middle."""
    if not name:
        return None
    glosses = _glosses(name)
    if not glosses:
        return None
    words = set()
    text = " ".join(glosses).lower()
    for gloss in glosses:
        words.update(_words(gloss))
    if "highest" in words or "uppermost" in words or "topmost" in words or "upper part" in text:
        return 1.0
    if "lowest" in words or "lower side" in text or "lowest part" in text or "lowest support" in text:
        return 0.0
    if "central" in words or "middle" in words or "intermediate" in words:
        return 0.5
    return None


def surface_name(name: str | None) -> str | None:
    """The parse already named the support. The lexicon must define that noun."""
    key = str(name or "").strip().lower()
    if not key or not _glosses(key):
        return None
    return key


def _stem(w: str) -> str:
    w = w.lower()
    for suf in ("ing", "es", "ed", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            base = w[: -len(suf)]
            if suf == "ing" and len(base) >= 2 and base[-1] == base[-2]:
                base = base[:-1]
            return base
    return w


def _length(num: str, unit: str) -> float:
    u = unit.lower()
    return float(num) * _UNITS.get(u, _UNITS.get(u.rstrip("s"), 1.0))


def _hold(reason: str, missing: str, question: str, **extra: Any) -> dict[str, Any]:
    return {"schema": SCHEMA, "ok": False, "status": "hold", "reason": reason, "missing": missing,
            "question": question, "calls_llm": False, **extra}


def _props_body(noun: str, props: dict[str, Any], D: dict[str, Any] | None = None) -> tuple[dict[str, Any] | None, str | None]:
    """Stated or remembered quantities, then Athena's agreed averages, then the small reference set.
    A number that was not stated and not agreed is not filled in."""
    given = {k: props.get(k) for k in ("shape", "height", "width", "depth", "radius", "mass") if props.get(k) not in (None, "")}
    # A typical size is not a measured fact. Missing measures stay missing.
    shape = props.get("shape")
    if shape not in ("box", "cylinder", "sphere"):
        if props.get("radius") and not props.get("height"):
            shape = "sphere"
        elif props.get("height") and props.get("width"):
            shape = "box"
        elif props.get("height") not in (None, ""):
            return None, "width"
        else:
            return None, "shape"
    body: dict[str, Any] = {"shape": shape}
    if shape == "sphere":
        if props.get("radius") is None:
            return None, "radius"
        body["radius"] = float(props["radius"])
    else:
        if props.get("height") is None:
            return None, "height"
        body["height"] = float(props["height"])
        if shape == "box":
            if props.get("width") is None:
                return None, "width"
            body["width"] = float(props["width"])
            # Depth is the extent along a push. It stays missing until the question or two
            # publishers measured it. Width is the lateral extent and is not a stand-in.
            if props.get("depth") in (None, ""):
                return None, "depth"
            body["depth"] = float(props["depth"])
        else:
            body["radius"] = float(props.get("radius") or (float(props["width"]) / 2.0 if props.get("width") else 0))
            if not body["radius"]:
                return None, "radius"
    if props.get("mass") is None:
        return None, "mass"
    body["mass"] = float(props["mass"])
    return body, None


def _provenance(body: dict[str, Any], stated: dict[str, str], documented: Any) -> dict[str, str]:
    """Where each axis came from. A documented default is named. An inferred shape is not a publisher."""
    out = dict(stated)
    doc = documented if isinstance(documented, dict) else {}
    for key in ("shape", "height", "width", "depth", "radius", "mass"):
        if key not in body or key in out:
            continue
        if doc.get(key) not in (None, ""):
            out[key] = "documented_default"
        elif key == "shape":
            out[key] = "inferred"
    return out


def scene_from_reading(reading: dict[str, Any]) -> dict[str, Any]:
    """Build a physical scene from a kāraka reading (sim_karaka.read), not from a question regex."""
    q = reading.get("question") or ""
    kind = reading.get("kind")
    if reading.get("hold"):
        return _hold(reading.get("reason") or "scene_hold", reading.get("missing") or "scene", q)
    if kind not in ("push", "drop", "throw"):
        return _hold("not_what_happens_if", "intervention", q)
    verb = str(reading.get("verb") or kind)
    body_noun = str(reading.get("patient") or "")
    adjs = [a for a in (reading.get("adjectives") or [])]
    props = dict(reading.get("props") or {}) if isinstance(reading.get("props"), dict) else {}
    provenance = dict(props.pop("_provenance", {}) or {})
    for key in reading.get("stated_keys") or []:
        provenance[str(key)] = "stated"
    # A stated height and mass do not invent a footprint. A missing width or depth stays missing.
    base, missing = _props_body(body_noun, props)
    if base is None:
        if body_noun in ("it", "them", "that", "this"):
            return _hold("unresolved_pronoun", "karma", q)
        return _hold("property_missing", missing or "karma", q, body=body_noun, phrase=reading.get("phrase"),
                     patient_text=reading.get("patient_text"), looked_up=sorted(k for k in props if k not in ("average", "phrase")))
    defaulted = [] if props else ["shape", "dimensions", "mass"]
    if props:
        defaulted = [k for k in ("shape", "dimensions", "mass") if k == "mass" and "mass" not in props or k == "shape" and "shape" not in props]
    part = reading.get("part") if isinstance(reading.get("part"), dict) else {}
    # stated measures on the frame override a default, never a silent guess
    from rmc_engine_v1.sim_karaka import measures as frame_measures
    for m in frame_measures(part):
        unit, num = m.get("unit") or "", m.get("num")
        if num is None:
            continue
        if unit in _UNITS and m.get("head") in ("tall", "high") or (isinstance(m.get("np"), dict) and any(x in (m["np"].get("adjs") or []) for x in ("tall", "high"))):
            if base["shape"] != "sphere":
                base["height"] = _length(str(num), unit if unit in _UNITS else "m")
                if "dimensions" in defaulted:
                    defaulted.remove("dimensions")
    surface = reading.get("surface")
    mu, mu_src = None, "default"
    if surface:
        hit = surface_name(surface)
        if hit is None:
            return _hold("unknown_surface", "adhikarana", q, surface=surface)
        surface = hit
    if props.get("mu") is None:
        return _hold("property_missing", "friction", q, body=body_noun, surface=surface)
    mu, mu_src = float(props["mu"]), "athena_or_memory"
    body = {"noun": body_noun, "adjectives": adjs, **base}
    if props.get("average"):
        body["average"] = True
        body["phrase"] = str(props.get("phrase") or reading.get("phrase") or body_noun)
    from rmc_engine_v1.sim_karaka import karaka_key
    raw = str((part.get("text") or q))
    scene: dict[str, Any] = {
        "schema": SCHEMA, "ok": True, "status": "compiled", "question": q, "intervention_raw": raw,
        "intervention_key": karaka_key(reading), "action": kind, "verb": verb, "body": body,
        "surface": {"name": surface, "mu": mu, "mu_source": mu_src}, "gravity": GRAVITY["value"],
        "defaulted": defaulted, "measure_provenance": _provenance(body, provenance, None),
        "sources": {"gravity": GRAVITY["source"]}, "calls_llm": False,
        "karaka": {"kriya": verb, "karma": body_noun, "adhikarana": surface, "voice": part.get("voice") or "active"},
        "via": "karaka_frame",
    }
    if reading.get("slope_deg") is not None:
        scene["slope_deg"] = float(reading["slope_deg"])
        scene["slope_source"] = "stated"
    if kind == "push":
        if base["shape"] == "sphere":
            scene["point"] = {"name": "center", "fraction": 0.5, "source": "sphere"}
        else:
            point_name = reading.get("point")
            fraction = point_fraction(point_name)
            if fraction is None:
                return _hold("application_point_missing", "point", q, body=body, surface=scene["surface"], gravity=scene["gravity"], action="push", slope_deg=scene.get("slope_deg"))
            scene["point"] = {"name": point_name, "fraction": fraction, "source": "lexicon"}
        scene["push"] = dict(PUSH)
        scene["push_reference_mu"] = mu
    elif kind == "drop":
        from rmc_engine_v1.sim_karaka import _qty, _UNIT_M
        h = _qty(part, _UNIT_M)
        if h is None:
            return _hold("property_missing", "height", q, body=body)
        scene["drop_height"] = h
        scene["drop_height_source"] = "stated"
    elif kind == "throw":
        ang = spd = None
        for m in frame_measures(part):
            if m.get("unit") in ("degree",):
                ang = m["num"]
            if m.get("unit") in ("m s",) or (isinstance(m.get("unit"), str) and m["unit"].startswith("m") and "s" in m["unit"]):
                spd = m["num"]
        if ang is None or spd is None:
            return _hold("launch_angle_or_speed_missing", "angle" if ang is None else "speed", q, body=body)
        scene["launch"] = {"angle_deg": float(ang), "speed": float(spd)}
    return scene


def compile_scene(question: str, frame: dict[str, Any] | None = None, facts: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    from rmc_engine_v1.sim_karaka import read
    q = re.sub(r"\s+", " ", str(question or "").strip())
    reading = read(q, frame, facts)
    if reading.get("hold") and reading.get("kind") not in ("push", "drop", "throw"):
        if reading.get("reason") == "not_a_simulation_question":
            return _hold("not_what_happens_if", "intervention", q)
        return _hold(reading.get("reason") or "scene_hold", reading.get("missing") or "scene", q)
    return scene_from_reading(reading)


def intervention_key(raw: str) -> str:
    """Order-free content key of an intervention phrase ("you push a bottle near the top" == "pushing the bottle near the top")."""
    stop = {"you", "i", "we", "they", "the", "a", "an", "it", "one", "someone"}
    return " ".join(sorted(_stem(w) for w in re.findall(r"[a-z0-9.]+", str(raw or "").lower()) if w not in stop))
