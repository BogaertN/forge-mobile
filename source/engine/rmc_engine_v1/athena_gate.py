"""Admit one Athena claim only after parse, RPMC placement, drift, and Gilligan.

The claim text is compiled by the phone grammar when Node is present, or read
from a frame the phone already attached. Placement is band_tuning.place.
Drift is drift_policy on the placed phases of the gathered claims. Gilligan
is gilligan_anchor.connect_quarantine against the agreeing publishers.
Nothing here writes.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from rmc_engine_v1.band_tuning import place
from rmc_engine_v1.drift_policy import classify_drift, drift_measure
from rmc_engine_v1.gilligan_anchor import connect_quarantine
from rmc_engine_v1.resonance_recall import place_packet
from rmc_engine_v1.world_model_v1 import _sentences

ROOT = Path(__file__).resolve().parents[2]
_FRAMES: dict[str, dict[str, Any] | None] = {}


def sentences_of(text: str) -> list[str]:
    return _sentences(text)


def _compile(text: str) -> dict[str, Any] | None:
    if sys.platform == "emscripten" or not shutil.which("node"):
        return None
    script = r"""
const ROOT = process.cwd();
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const Q = require(ROOT + '/src/qframe.js');
const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-06T00:00:00Z' });
f.lexicon.attach(PRO, 'pro');
let raw = '';
process.stdin.on('data', c => raw += c);
process.stdin.on('end', () => {
  const text = JSON.parse(raw);
  let frame = Q.compile(text, f);
  if (!frame || !frame.parsed) {
    const open = f.deriveSource(text);
    const hit = open && open.parses && open.parses[0] && open.parses[0].node && open.parses[0].node.clause;
    if (hit) frame = Object.assign({ schema: 'forge.qframe/v1', text: text, parsed: true, kriya: hit.verb && hit.verb.lemma, kartr: hit.subj, pred: hit.pred, karma: hit.karma, adj: hit.adj || [] }, {});
  }
  process.stdout.write(JSON.stringify(frame || null));
});
"""
    try:
        ran = subprocess.run(["node", "-e", script], input=json.dumps(text), text=True, capture_output=True, cwd=str(ROOT), timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if ran.returncode != 0 or not ran.stdout.strip():
        return None
    try:
        frame = json.loads(ran.stdout)
    except json.JSONDecodeError:
        return None
    return frame if isinstance(frame, dict) else None


def frame_of(text: str, given: dict[str, Any] | None = None) -> dict[str, Any] | None:
    if isinstance(given, dict) and (given.get("parsed") or given.get("kriya")):
        return given
    key = str(text or "")
    if key not in _FRAMES:
        frame = _compile(key)
        _FRAMES[key] = frame if isinstance(frame, dict) and frame.get("parsed") else None
    return _FRAMES[key]


def subject_of(frame: dict[str, Any] | None) -> str:
    if not frame:
        return ""
    kartr = frame.get("kartr") if isinstance(frame.get("kartr"), dict) else {}
    head = kartr.get("head") or ""
    if isinstance(head, list):
        head = head[-1] if head else ""
    return str(head or "").strip().lower()


def predicate_head(frame: dict[str, Any] | None) -> str:
    if not frame:
        return ""
    pred = frame.get("pred") if isinstance(frame.get("pred"), dict) else {}
    karma = frame.get("karma") if isinstance(frame.get("karma"), dict) else {}
    head = pred.get("head") or karma.get("head") or ""
    if isinstance(head, list):
        head = head[-1] if head else ""
    text = str(pred.get("text") or karma.get("text") or "")
    words = [w.strip(".,;:").lower() for w in text.split() if w.strip(".,;:")]
    if words:
        return words[-1]
    return str(head or "").strip().lower()


def gate_claim(text: str, question: str, anchors: list[dict[str, Any]], frame: dict[str, Any] | None = None) -> dict[str, Any]:
    parsed = frame_of(text, frame)
    placed = place(text, 9)
    phases = [int(placed.get("phase") or 9)]
    for row in anchors or []:
        other = place(str(row.get("text") or ""), 9)
        phases.append(int(other.get("phase") or 9))
    measured = drift_measure(phases, None, max(1, len(phases)))
    region = classify_drift({"eps": measured["eps"], "path": phases, "forbidden": measured["forbidden"]})
    packet = place_packet({"text": text, "sfe": {"Phi": placed.get("Phi"), "eps": measured["eps"], "mu": 1.0}}, quarantined=False, question=question)
    gilligan = connect_quarantine(question, {"id": "claim", "text": text, "source": "hosted"}, anchors or [])
    drift = str(region.get("region") or "")
    ok = bool(parsed) and drift == "clean" and gilligan.get("ok") is True
    return {
        "parsed": bool(parsed),
        "frame": parsed,
        "placement": placed,
        "packet": packet,
        "drift": drift,
        "epsilon_s": measured.get("eps"),
        "gilligan": str(gilligan.get("rule") or "GILLIGAN-UNREAD"),
        "gilligan_ok": gilligan.get("ok") is True,
        "ok": ok,
        "calls_llm": False,
    }
