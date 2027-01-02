"""Forge Mobile RMC core.

The live Ask path calls run() with live=true. That runs all 16 stages and,
when the admit gate and Echo both pass, returns the rendered answer.
dry_run=true keeps stages 14–16 skipped for tests. reasoning_seam is
world-model Observe and Derive, then the EchoForge debate, between recall
and the renderer. No model is called. C_min stays 0.87.
"""
from __future__ import annotations

import re
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

from rmc_engine_v1.deep_dry_run_orchestrator import run_deep_dry_run
from rmc_engine_v1.echo_question import _tokens, echo_against_question
from rmc_engine_v1.memory_writer import bank_admitted
from rmc_engine_v1.mobile_config import THRESHOLDS, snapshot
from rmc_engine_v1.reasoning_seam import run_reasoning_seam


def _f(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def world_model_seam(memory: dict[str, Any], question: str) -> dict[str, Any]:
    """Observe, Derive, and the language-core debate. The seam function."""
    return run_reasoning_seam(question, memory)


def _candidate_text(report: dict[str, Any]) -> str:
    artifacts = report.get("artifacts") if isinstance(report.get("artifacts"), dict) else {}
    coherence = artifacts.get("coherence_report") if isinstance(artifacts.get("coherence_report"), dict) else {}
    selected = coherence.get("selected_scored_candidate_preview") if isinstance(coherence.get("selected_scored_candidate_preview"), dict) else {}
    want = str(selected.get("candidate_id") or "")
    pools = []
    cand_report = artifacts.get("candidate_report") if isinstance(artifacts.get("candidate_report"), dict) else {}
    if isinstance(cand_report.get("candidate_set"), list):
        pools.extend(cand_report["candidate_set"])
    if isinstance(selected.get("candidate"), str):
        pools.insert(0, selected)
    best = ""
    for row in pools:
        if not isinstance(row, dict):
            continue
        if want and row.get("candidate_id") not in (None, "", want):
            continue
        text = str(row.get("candidate") or row.get("title") or "")
        if len(text) > len(best):
            best = text
    return best or str(selected.get("title") or "")


_LATE = (
    "output_renderer_eligibility_check",
    "echo_validation_eligibility_check",
    "memory_write_eligibility_check",
)


def _stage_rows(stages: list[Any]) -> list[dict[str, Any]]:
    rows = []
    for i, stage in enumerate(stages):
        if not isinstance(stage, dict):
            continue
        rows.append({
            "n": i + 1,
            "stage_id": stage.get("stage_id"),
            "status": stage.get("status"),
            "reason": stage.get("reason"),
        })
    return rows


# 4.9.209: the UNSOURCED_HELD list of ho-* ids is removed. Those hand-written
# rows were deleted in 4.9.207 and the list matched nothing. A row marked
# unsourced is still never a premise.

# Bounded, deterministic candidate fallback (Nic plan, Release A item 1): when the
# top candidate fails Echo or the gate, at most this many next-ranked candidates
# are tried, each measured from scratch by the same engine and gate.
FALLBACK_MAX = 3


def _attach_ondevice_sim(payload: dict[str, Any]) -> None:
    """A what-happens-if question whose solver runs in this process gets that receipt as turn evidence.

    WASM families stay on the phone worker. A missing property is recorded so the phone can ask.
    The receipt is not stored.
    """
    from rmc_engine_v1 import question_frame as qf
    frame = qf.current()
    kartr = frame.get("kartr") if isinstance(frame, dict) and isinstance(frame.get("kartr"), dict) else {}
    wants = isinstance(frame, dict) and (frame.get("rule") == "QF-WHAT-HAPPENS-IF" or str(kartr.get("head") or "") == "period")
    if not wants:
        from rmc_engine_v1.sim_device import plan as _plan_prop
        question = str(payload.get("question") or "")
        planned = _plan_prop(question, frame, memory=list((payload.get("memory") or {}).get("phone") or []) if isinstance(payload.get("memory"), dict) else [])
        if not (planned.get("ok") and planned.get("solver") in ("rdkit_wasm", "chemistry_ondevice", "thermal_ondevice", "biology_ondevice", "quantum_ondevice", "circuits_wasm")):
            return
        wants = True
    if not wants:
        return
    memory = payload.get("memory") if isinstance(payload.get("memory"), dict) else None
    if memory is None:
        memory = {}
        payload["memory"] = memory
    if memory.get("simulation"):
        return
    from rmc_engine_v1.sim_device import plan, solve, seal
    question = str(payload.get("question") or "")
    problem = plan(question, frame, memory=list(memory.get("phone") or []))
    if not problem.get("ok"):
        scene = problem.get("scene") if isinstance(problem.get("scene"), dict) else {}
        named = problem.get("body") or problem.get("substance") or scene.get("body")
        payload["_sim_hold"] = {"reason": problem.get("reason"), "missing": problem.get("missing"),
                                 "substance": problem.get("substance"), "fluid": problem.get("fluid"),
                                 "body": named if not isinstance(named, dict) else (named.get("noun") or named.get("phrase"))}
        return
    try:
        run = solve(problem)
    except Exception as exc:
        payload["_sim_hold"] = {"reason": "solver_error", "solver": problem.get("solver"), "error": str(exc)[:180]}
        return
    if run.get("error"):
        payload["_sim_hold"] = {"reason": run.get("error"), "solver": problem.get("solver")}
        return
    sealed = seal(problem, run)
    if sealed.get("ok") and sealed.get("rows"):
        memory["simulation"] = list(sealed.get("rows") or [])


def _rows(payload: dict[str, Any]) -> list[dict[str, Any]]:
    memory = payload.get("memory") if isinstance(payload.get("memory"), dict) else {}
    rows: list[dict[str, Any]] = []
    for source, key in (("rmc_receipt", "receipts"), ("phone_kb", "phone"), ("hosted_kb", "hosted"), ("anchor", "anchors"), ("self_model", "self"), ("sim_receipt", "simulation"), ("research_quarantine", "research")):
        for row in memory.get(key) or []:
            if isinstance(row, dict) and str(row.get("text") or row.get("content") or "").strip():
                if row.get("unsourced") is True:
                    continue
                item = dict(row)
                item["source"] = source
                if source != "research_quarantine" and not shared_sourced(item):
                    # 4.9.210 (Release A2, Nic decision 2): a shared row with no source is not a
                    # premise. It is kept as quarantined evidence; a held question becomes a gap
                    # Athena sources from trusted anchors.
                    item["quarantined"] = True
                    item["unsourced_shared"] = True
                rows.append(item)
    return rows


def shared_sourced(row: dict[str, Any]) -> bool:
    """True unless the row is a shared-knowledge row with no source.

    Shared rows (tier confirmed_shared: the product-curator packs, the phone's
    confirmed-shared facts, curated contributions) need a source URL or a trust
    trace that rests on a trusted anchor. Other rows (anchors, the user's own
    remembered statements) are unaffected.
    """
    tier = str(row.get("tier") or row.get("state") or "").lower()
    if tier != "confirmed_shared":
        return True
    if str(row.get("source_url") or row.get("url") or "").startswith(("http://", "https://")):
        return True
    prov = row.get("provenance") if isinstance(row.get("provenance"), dict) else {}
    trust = prov.get("trust") if isinstance(prov.get("trust"), dict) else {}
    return bool(str(trust.get("rests_on") or "").strip()) and trust.get("blocks_admit") is not True


def _phase_tags(row: dict[str, Any], question: str | None = None) -> list[str]:
    """Scorer phase tags follow the concept packet, not a hand-set phase.

    A stored Φ that was typed in at ingestion is not the authority. The
    question's concept and a fact that names that concept share one tag.
    """
    from rmc_engine_v1.lexicon_resonance import concept_in_text, phase_tag, replaces_keyword_phase

    text = str(row.get("text") or row.get("content") or "")
    asked = replaces_keyword_phase(question or "")
    if asked and concept_in_text(asked["concept"], text):
        return list(asked["tags"])
    given = row.get("phase_tags")
    if isinstance(given, list) and given:
        return [str(tag) for tag in given]
    sfe = row.get("sfe") if isinstance(row.get("sfe"), dict) else None
    phi = None
    if isinstance(sfe, dict):
        try:
            phi = int(sfe.get("Phi"))
        except (TypeError, ValueError):
            phi = None
    if phi is not None and 1 <= phi <= 9:
        return phase_tag(phi)
    return ["Φ1"]


def _write_receipts(root: Path, rows: list[dict[str, Any]], question: str | None = None) -> int:
    dest = root / "memory" / "context_library_v1" / "receipts"
    dest.mkdir(parents=True, exist_ok=True)
    count = 0
    for i, row in enumerate(rows):
        text = str(row.get("text") or row.get("content") or "").strip()
        body = {
            "receipt_id": str(row.get("id") or f"foundation-{i}"),
            "content": text[:1200],
            "text": text[:1200],
            "filename": str(row.get("source") or "memory"),
            "verification_ok": row.get("source") != "research_quarantine",
            "rpmc_phase_tags": _phase_tags(row, question),
            "quarantined": row.get("source") == "research_quarantine" or row.get("quarantined") is True,
            "sensitive": row.get("sensitive") is True,
            "sfe": row.get("sfe") if isinstance(row.get("sfe"), dict) else None,
            "anchor_placed": row.get("anchor_placed") is True,
            "anchor_ancestor_text": row.get("anchor_ancestor_text") or "",
            "provenance": row.get("provenance") if isinstance(row.get("provenance"), dict) else None,
            "contributor": row.get("contributor"),
            "trust": row.get("trust"),
            "tier": row.get("tier") or row.get("state"),
            "concepts": [str(c) for c in row.get("concepts")] if isinstance(row.get("concepts"), list) else None,
            "license": row.get("license"),
            "source_url": row.get("source_url") or row.get("url"),
            "revision": row.get("revision"),
            # 4.9.231 (plan 229 step 3): the phone's clause and the row's meaning id ride with the receipt to the world model
            "clause": row.get("clause") if isinstance(row.get("clause"), dict) else None,
            "meaning_id": row.get("meaning_id") if isinstance(row.get("meaning_id"), str) else None,
            # 4.9.244: a Simulation Router receipt (solver, measurements, sha256, intervention key) rides to Simulate
            "sim": row.get("sim") if row.get("source") == "sim_receipt" and isinstance(row.get("sim"), dict) else None,
        }
        (dest / f"m{i:04d}.json").write_text(json.dumps(body, ensure_ascii=False), encoding="utf-8")
        count += 1
    return count


def _phase_ok(path: list[Any]) -> bool:
    nums = []
    for item in path or []:
        digits = "".join(ch for ch in str(item) if ch.isdigit())
        if digits:
            nums.append(int(digits))
    if nums == [1]:
        return True
    if len(nums) < 2:
        return bool(nums)
    return all(b == a + 1 or b == 1 for a, b in zip(nums, nums[1:]))


_SENT = re.compile(r"(?<=[.!?])\s+")


def _source_sentence(reply: str, rows: list[dict[str, Any]]) -> tuple[str, str]:
    """The premise sentence the reply was drawn from (exact containment), else ("", "question")."""
    want = re.sub(r"\s+", " ", str(reply or "")).strip().rstrip(".!?").lower()
    if not want:
        return "", "question"
    for row in rows:
        if row.get("quarantined") is True:
            continue
        text = re.sub(r"\s+", " ", str(row.get("text") or row.get("content") or ""))
        if want not in text.lower():
            continue
        for sent in _SENT.split(text):
            if want in sent.lower():
                return sent, "premise:" + str(row.get("id") or row.get("source") or "row")
        return text, "premise:" + str(row.get("id") or row.get("source") or "row")
    return "", "question"


def _named_concepts(reply: str, packet: dict[str, Any], rows: list[dict[str, Any]]) -> list[str]:
    """Φ7 names the identity the reply declares.

    A lexicon concept or a proper-name compound in the sentence counts, and so does the
    kartṛ of the premise clause (or the atom's first argument). That name is the same
    compound id a definitional subject already uses. A reply with neither stays unnamed.
    """
    from rmc_engine_v1.resonance_recall import row_concepts, subject_key

    named = set(row_concepts({"text": reply, "packet": packet})) if reply else set()
    want = re.sub(r"\s+", " ", str(reply or "")).strip().rstrip(".!?").lower()
    if not want:
        return sorted(named)
    for row in rows or []:
        if not isinstance(row, dict) or row.get("quarantined") is True:
            continue
        text = re.sub(r"\s+", " ", str(row.get("text") or row.get("content") or "")).strip().lower()
        if want not in text:
            continue
        clause = row.get("clause") if isinstance(row.get("clause"), dict) else {}
        kartr = clause.get("kartr") if isinstance(clause.get("kartr"), dict) else None
        label = str((kartr or {}).get("text") or (kartr or {}).get("head") or "")
        if not label and isinstance(row.get("atom"), dict):
            args = row["atom"].get("args") or []
            label = str(args[0]) if args else ""
        key = subject_key(label) if label else None
        if key:
            named.add(key)
        break
    return sorted(named)


def write_gate(question: str, reply: str, measured: dict[str, Any], gate: dict[str, Any], echo: dict[str, Any], packet: dict[str, Any], rows: list[dict[str, Any]], chi_passes: int = 0) -> dict[str, Any]:
    """4.9.211 the lasting-memory write gate (DRIFT-SPEC D12 + D8 + C_min).

    The write trace is the RMC stages the row actually passed (scheme phase-scheme/rmc/v1):
    Φ5 drift measured -> Φ6 correction (the ordered drift checks returned clean, or one
    χ-correct pass made it clean) -> Φ7 naming (a lexicon concept, a proper-name compound,
    or the kartṛ of the premise clause) -> Φ8 projection (the reply was rendered and spoken) -> the write is the Φ9
    return. A stage that did not happen is not in the trace, so the gate fails (no
    correction, no naming; no naming, no projection). The server recomputes the trace
    epsilon with app.drift_eps() from drift_input. The candidate epsilon (the engine
    measurement) stays in sfe.eps; the server bounds it (<= 0.35) but cannot recompute it.
    """
    from rmc_engine_v1.drift_policy import admit_decision, echo_classes

    named = _named_concepts(reply, packet, rows)
    hist = []
    if isinstance(measured.get("epsilon_s"), (int, float)):
        hist.append(5)
        if gate.get("drift_region") == "clean":
            hist.append(6)
            if named:
                hist.append(7)
                if reply:
                    hist.append(8)
    source, source_kind = _source_sentence(reply, rows)
    classes = echo_classes(reply, source if source else question)
    prev = hist[-1] if hist else 1
    drift_input = {"hist": hist, "prev": prev, "act": 9, "depth": 1 + int(chi_passes), "scheme": "phase-scheme/rmc/v1"}
    decision = admit_decision({
        "hist": hist, "prev": prev, "act": 9, "depth": drift_input["depth"],
        "echo": echo.get("score"), "echo_classes": classes, "coherence": measured.get("coherence"),
    })
    status = "stable" if decision["ok"] and not chi_passes else ("corrected" if decision["ok"] else "blocked")
    return {
        "ok": decision["ok"], "failed": decision["failed"], "rule": "MEMORY-WRITE-GATE",
        "drift_input": drift_input,
        "drift": {"eps": decision["drift"]["eps"], "metric_id": decision["drift"]["metric_id"], "region": decision["region"],
                  "theta_admit": decision["theta_admit"], "coherence_drift": decision["coherence_drift"]},
        "echo": echo.get("score"), "echo_min": 0.97, "echo_classes": classes, "echo_source": source_kind,
        "coherence": measured.get("coherence"), "candidate_eps": measured.get("epsilon_s"),
        "named": named[:12], "drift_status": status, "phase_scheme_id": "phase-scheme/rmc/v1", "calls_llm": False,
    }


def admit_gate(measured: dict[str, Any], *, apply_to_ask: bool = False, history: list[Any] | None = None, stamps_ms: list[Any] | None = None) -> dict[str, Any]:
    """4.9.211 DRIFT-SPEC/v1: the ordered drift checks (drift_policy.classify_drift), then C_min 0.87.

    forbidden (any eps) -> hard_stop eps >= 0.80 (inclusive) -> acceleration -> explore (quarantine)
    -> correct (one chi-correct pass by Gilligan, then re-measure; Ask holds) -> clean. The breaker
    and the trend rule route to correct. The sigma_res <= 0.35 gate is dropped (no paper basis, A4);
    sigma_res is still measured and reported. The live path applies this decision. The dry run records it.
    """
    from rmc_engine_v1.drift_policy import classify_drift
    path = measured.get("phase_path") or []
    drift = classify_drift({
        "eps": measured["epsilon_s"], "path": path if isinstance(path, list) else [path],
        # the trend rule reads the epsilon trajectory of this psi, ending with the current measurement
        "history": (list(history) + [measured["epsilon_s"]]) if isinstance(history, list) and history else None,
        "stamps_ms": stamps_ms, "metric_id": "eps_s/rmc-candidate/v1",
    })
    region = drift["region"]
    phase_ok = bool(measured["phase_ok"])
    coherence_ok = measured["coherence"] >= float(THRESHOLDS["C_min"])
    breaker = bool(measured["circuit_breaker"])
    if region == "forbidden":
        disposition = "forbidden"
    elif region == "hard_stop":
        disposition = "hard_stop"
    elif region in ("explore", "unmeasured"):
        disposition = "quarantine"
    elif region in ("correct", "acceleration") or breaker:
        disposition = "correct"
    elif phase_ok and coherence_ok:
        disposition = "admit"
    else:
        disposition = "held"
    return {
        "disposition": disposition,
        "applied_to_ask": bool(apply_to_ask and disposition == "admit"),
        "phase_ok": phase_ok,
        "drift_region": region,
        "drift_reason": drift["reason"],
        "theta_admit": drift["theta_admit"],
        "check_order": drift["check_order"],
        "trend": drift["trend"],
        "acceleration": drift["acceleration"],
        "acceleration_measured": drift["acceleration_measured"],
        "drift_flag": region != "clean" or breaker,
        "circuit_breaker": breaker,
        "sigma_res": round(float(measured.get("sigma_res") or 0.0), 6),
        "sigma_res_gate": "dropped (no paper basis, DRIFT-SPEC A4); reported only",
        "coherence_ok": coherence_ok,
        "hard_stop": region == "hard_stop",
        "discarded": False,
        "policy": "FORGE-DRIFT-POLICY/v1 nic-2026-10-14/v2",
        "thresholds": snapshot({
            "epsilon_s": measured["epsilon_s"],
            "coherence": measured["coherence"],
            "sigma_res": measured["sigma_res"],
        }),
    }


def _measured(report: dict[str, Any]) -> dict[str, Any]:
    artifacts = report.get("artifacts") if isinstance(report.get("artifacts"), dict) else {}
    coherence = artifacts.get("coherence_report") if isinstance(artifacts.get("coherence_report"), dict) else {}
    selected = coherence.get("selected_scored_candidate_preview") if isinstance(coherence.get("selected_scored_candidate_preview"), dict) else {}
    components = selected.get("score_components") if isinstance(selected.get("score_components"), dict) else {}
    drift = selected.get("measured_evolutionary_drift") if isinstance(selected.get("measured_evolutionary_drift"), dict) else {}
    structural = artifacts.get("structural_drift") if isinstance(artifacts.get("structural_drift"), dict) else {}
    eps_box = structural.get("epsilon_s") if isinstance(structural.get("epsilon_s"), dict) else {}
    phase = artifacts.get("phase_report") if isinstance(artifacts.get("phase_report"), dict) else {}
    phase_state = phase.get("phase_state") if isinstance(phase.get("phase_state"), dict) else {}
    path = phase_state.get("phase_path_hypothesis") or ["Φ1"]
    epsilon = _f(drift.get("epsilon_s"), _f(eps_box.get("epsilon_s"), 0.0))
    component = _f(components.get("coherence_score"), 0.0)
    top = _f(selected.get("coherence_score"), 0.0)
    recall = (((artifacts.get("trace_spine") or {}).get("memory_recall") or {}).get("memory_state") or {})
    circuit = bool(drift.get("circuit_breaker") is True or (structural.get("circuit_breaker") or {}).get("triggered"))
    return {
        "route": (report.get("final_route") or {}).get("route"),
        "reasons": (report.get("final_route") or {}).get("reason_codes") or [],
        "phase_path": path,
        "phase_primary": phase_state.get("phase_primary"),
        "phase_ok": _phase_ok(path if isinstance(path, list) else [path]),
        "epsilon_s": round(epsilon, 6),
        "sigma_res": round(_f(drift.get("sigma_res"), 0.0), 6),
        "coherence": round(component if component > 0 else top, 6),
        "coherence_component": round(component, 6),
        "coherence_top_level": round(top, 6),
        "circuit_breaker": circuit,
        "score_components": {k: components.get(k) for k in (
            "memory_fit", "phase_validity", "drift_containment", "source_confidence",
            "utility_fit", "bounded_novelty_score", "operator_legality",
            "conflict_penalty", "projection_gate_penalty", "coherence_score", "formula",
        )} if components else {},
        "active_memory_count": int(recall.get("active_memory_count") or 0),
        "recall_sources": (recall.get("active_source_kind_counts") or {}),
        "memory_nodes": [
            {"id": n.get("memory_id"), "source": n.get("source_kind"), "weight": n.get("retrieval_weight")}
            for n in (recall.get("active_memory_nodes") or [])[:8]
            if isinstance(n, dict)
        ],
    }


def _measured_from_world(wm: dict[str, Any], base: dict[str, Any]) -> dict[str, Any]:
    """The gate's reading of the world model's spoken chain (rmc_engine_v1.world_claim_measure)."""
    out = dict(base)
    path = wm.get("phase_path") or base.get("phase_path") or ["Φ1"]
    weakest = wm.get("weakest_components") if isinstance(wm.get("weakest_components"), dict) else {}
    out.update({
        "route": wm.get("route") or base.get("route"),
        "reasons": wm.get("route_reason_codes") or [],
        "phase_path": path,
        "phase_ok": bool(wm.get("phase_ok")) and _phase_ok(path if isinstance(path, list) else [path]),
        "epsilon_s": round(_f(wm.get("epsilon_s"), 0.0), 6),
        "sigma_res": round(_f(wm.get("sigma_res"), 0.0), 6),
        "coherence": round(_f(wm.get("C"), 0.0), 6),
        "coherence_component": round(_f(wm.get("C"), 0.0), 6),
        "coherence_top_level": round(_f(wm.get("C"), 0.0), 6),
        "circuit_breaker": bool(wm.get("circuit_breaker")),
        "score_components": dict(weakest, formula=wm.get("formula")),
        "scored_candidate": wm.get("candidate_id"),
    })
    return out


def _outward_plan(reply: str | None, world: dict[str, Any]) -> dict[str, Any] | None:
    """4.9.237 (plan 229 step 8): the spoken sentences with their atoms, for the outward compile on the phone
    (src/panini_wording.js outward: clause → R_t, then reparse R_t = clause). Only when the reply is the world model's
    derived text; any other reply has no atoms and is quoted as it stands."""
    atoms = world.get("derived_atoms") if isinstance(world, dict) else None
    if not reply or not isinstance(atoms, list) or not atoms:
        return None
    if _norm_sentence(" ".join(str(a.get("text") or "") for a in atoms)) != _norm_sentence(reply):
        return None
    survivor = ((world.get("derive") or {}).get("survivor") or {}) if isinstance(world.get("derive"), dict) else {}
    quotes = [{"id": p.get("id"), "text": p.get("text"), "source": p.get("source")} for p in survivor.get("premises") or [] if isinstance(p, dict) and p.get("text")]
    return {"schema": "forge.outward/v1", "measured_text": reply, "sentences": atoms, "quotes": quotes[:6],
            "compiler": "src/panini_wording.js outward"}


def _outward_plan_acts(reply: str | None, world: dict[str, Any], acts: dict[str, Any] | None) -> dict[str, Any] | None:
    """4.9.241: the outward plan when the reply opens with speech-act responses. Each response is sent as its act atom
    (speech_act(response act, the act it answers), with the asker's form for a reciprocal act); the phone realizes it from
    the speech-act lexicon (src/speech_acts.js) and re-reads it. The world model's sentences follow with their atoms."""
    if not acts or not reply:
        return _outward_plan(reply, world)
    head = [{"text": r["text"], "atom": r["atom"], "source_id": "speech_acts.json#" + r["response_act"], "verbatim": False, "role": "speech_act"}
            for r in acts.get("responses") or []]
    spoken_head = " ".join(h["text"] for h in head)
    rest = reply[len(spoken_head):].strip() if _norm_sentence(reply).startswith(_norm_sentence(spoken_head)) else None
    if rest is None:
        return None
    tail = _outward_plan(rest, world) if rest else None
    if rest and tail is None:
        return None
    quotes = [{"id": "speech_acts.json#" + r["response_act"], "text": r["form"], "source": "speech_act_lexicon"} for r in acts.get("responses") or []]
    return {"schema": "forge.outward/v1", "measured_text": reply, "sentences": head + ((tail or {}).get("sentences") or []),
            "quotes": quotes + ((tail or {}).get("quotes") or []), "compiler": "src/panini_wording.js outward + src/speech_acts.js"}


def _norm_sentence(text: str) -> str:
    return " ".join(str(text or "").lower().split())


def _trust_trace(reply: str | None, rows: list[dict[str, Any]], links: list[dict[str, Any]], acts: dict[str, Any] | None = None) -> dict[str, Any]:
    """Whether a spoken reply rests on a trusted anchor. A low-trust excerpt alone cannot."""
    from rmc_engine_v1.source_trust import trust_tier
    low_rows = [r for r in rows if trust_tier(r) == "low"]
    trusted_rows = [r for r in rows if r.get("source") != "research_quarantine" and trust_tier(r) != "low"]
    points = []
    for link in links or []:
        if isinstance(link, dict) and link.get("trust") == "low" and link.get("points_at"):
            points.append(link.get("points_at"))
    reply_n = _norm_sentence(reply)
    rests_on = None
    # 4.9.241: a reply that is only speech-act responses rests on the speech-act lexicon items it realizes
    if reply_n and isinstance(acts, dict) and acts.get("pure") and reply_n == _norm_sentence(acts.get("spoken")):
        rests_on = "speech_acts.json#" + "+".join(str(r.get("response_act")) for r in acts.get("responses") or [])
    # 4.9.241 (plan 229 step 10): no reply is trusted for equalling a canned self sentence; a self-fact rests on its
    # stored self row like any fact on its row (spoken in the kernel's person, to_speaker)
    if reply_n and rests_on is None:
        # 4.9.236: a personal memory is spoken to the listener ("my dog" → "your dog"); it still rests on that row
        from rmc_engine_v1.world_model_v1 import to_listener, to_speaker
        for row in trusted_rows:
            raw = str(row.get("text") or row.get("content") or "")
            forms = {_norm_sentence(raw)} | ({_norm_sentence(to_listener(raw))} if row.get("source") == "phone_kb" else set())
            if row.get("source") == "self_model":
                forms.add(_norm_sentence(to_speaker(raw)))
            # 4.9.248: a solver receipt's spoken clauses are that receipt. The stored row text is the
            # premise clause; the effect, the law and a chained consequence are the same measurement.
            sim = row.get("sim") if isinstance(row.get("sim"), dict) else None
            if sim:
                if sim.get("effect_text"):
                    forms.add(_norm_sentence(sim.get("effect_text")))
                for spoken in sim.get("spoken_atoms") or []:
                    if isinstance(spoken, dict) and spoken.get("text"):
                        forms.add(_norm_sentence(spoken.get("text")))
            # 4.9.238: a reply that is one clause of a concessive or causal row (clause_split, the parts the world
            # model observed) rests on that row; before this only the whole sentence or a substring with its period did.
            from rmc_engine_v1.clause_split import split_clauses
            parts = split_clauses(raw.strip().rstrip("."))
            if len(parts) > 1:
                forms |= {_norm_sentence(p["text"] + ".") for p in parts}
            forms.discard("")
            if any(text in reply_n or reply_n in text for text in forms):
                rests_on = row.get("id") or row.get("memory_id")
                break
    blocks = bool(reply_n and low_rows and not rests_on)
    return {
        "low_trust": bool(low_rows),
        "trusted_anchor": bool(trusted_rows),
        "rests_on": rests_on,
        "points_at": points,
        "blocks_admit": blocks,
        "rule": "LOW-TRUST-NO-PREMISE" if blocks else ("LOW-TRUST-POINTS-ANCHOR" if points else "TRUST-CLEAR"),
        "tiers": [{"id": r.get("id"), "trust": trust_tier(r), "source": r.get("source")} for r in rows[:16]],
    }


def _creative_result(question: str, piece: dict[str, Any]) -> dict[str, Any]:
    """A composed reply. It is not an admitted fact and it is not offered for storage."""
    text = str(piece.get("text") or "")
    beats = [row for row in (piece.get("beats") or piece.get("lines") or []) if isinstance(row, dict) and row.get("text")]
    quotes = [{"id": row.get("id"), "text": row.get("text"), "source": row.get("source")} for row in beats]
    sentences = []
    broken = False
    for row in beats:
        atom = row.get("atom") if isinstance(row.get("atom"), dict) and row.get("atom", {}).get("predicate") else None
        stanza = piece.get("form") == "lines" and row.get("kind") != "setting" and not broken and any(b.get("kind") == "setting" for b in beats)
        if stanza:
            broken = True
        sentences.append({
            "text": row.get("text"),
            "atom": atom,
            "verbatim": atom is None,
            "role": "creative",
            "source_id": row.get("id"),
            "break_before": stanza,
        })
    if not sentences:
        sentences = [{"text": text, "atom": None, "verbatim": True, "role": "creative"}]
    from rmc_engine_v1.band_tuning import place
    from rmc_engine_v1.world_model_v1 import _drift_for
    placed = place(text, 9)
    phase = int(placed.get("phase") or 9)
    premises = []
    for fact in piece.get("facts") or []:
        if not isinstance(fact, dict) or not fact.get("text"):
            continue
        premises.append({
            "id": str(fact.get("id") or "fact"),
            "text": str(fact.get("text") or ""),
            "source": "creative",
            "confidence": "high" if fact.get("fact") is True else "medium",
            "quarantined": fact.get("fact") is not True,
        })
    measured_drift = _drift_for(text, premises, ["Φ" + str(phase)])
    eps = float(measured_drift.get("epsilon_s") or 0.0)
    coherence = round(float(measured_drift.get("coherence_measured") or 0.0), 6)
    gate = admit_gate({
        "epsilon_s": eps,
        "coherence": coherence,
        "phase_ok": 1 <= phase <= 9,
        "phase_path": ["Φ" + str(phase)],
        "circuit_breaker": eps >= 0.8,
        "sigma_res": float(measured_drift.get("sigma_res") or 0.0),
    }, apply_to_ask=False)
    region = str(gate.get("drift_region") or "")
    hard = gate.get("disposition") in ("hard_stop", "forbidden", "quarantine", "correct") or region != "clean"
    piece = dict(piece)
    piece["taint"] = "sandbox"
    piece["stored"] = False
    piece["gate"] = gate
    return {
        "ok": True, "foundations": True, "live": True, "engine": "rmc_engine_v1", "calls_llm": False, "model_invoked": False,
        "product_reply": not hard, "reply": None if hard else text, "held": hard, "route": "creative", "answer_path": "creative",
        "coherence": coherence, "drift": {"epsilon_s": eps, "region": region, "placement": placed},
        "echo": {"score": 1.0 if piece.get("well_formed") else 0.0, "pass": bool(piece.get("well_formed")), "min": None, "method": "creative_grammar"},
        "admit": {"disposition": "creative" if not hard else gate.get("disposition"), "applied_to_ask": False, "rule": "CREATIVE-NOT-A-FACT", "gate": gate, "coherence_ok": gate.get("coherence_ok") is True},
        "creative": piece,
        "memory_write": {"committed": False, "proposed": False, "rule": "CREATIVE-NOT-A-FACT", "calls_llm": False},
        "outward": {"schema": "forge.outward/v1", "measured_text": text, "form": piece.get("form") or "prose", "sentences": sentences, "quotes": quotes[:8]},
        "world_model": {"derive": {"status": "creative", "reason": "composed from cited facts and sims", "survivor": {"how": "WM-CREATIVE", "text": text, "spoken": text}}},
        "question": question,
        "needs_libs": piece.get("needs_libs") or None,
        "taint": "sandbox",
    }


def _run_once(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = dict(payload or {})
    question = str(payload.get("question") or payload.get("text") or "").strip()
    if not question:
        return {"ok": False, "engine": "rmc_engine_v1", "error": "empty_question", "calls_llm": False, "product_reply": False}
    from rmc_engine_v1 import question_frame
    frame = question_frame.current()
    if frame and frame.get("speech_act") in ("compose", "narrate", "describe", "prefer"):
        from rmc_engine_v1.creative import compose
        piece = compose(question, frame, payload.get("memory") if isinstance(payload.get("memory"), dict) else {})
        if piece and piece.get("text"):
            return _creative_result(question, piece)
    _payload_memory = payload.get("memory") if isinstance(payload.get("memory"), dict) else {}
    from rmc_engine_v1.world_model_v1 import set_relation_overlay
    set_relation_overlay(_payload_memory.get("relation_overlay") if isinstance(_payload_memory.get("relation_overlay"), dict) else None)
    _attach_ondevice_sim(payload)
    rows = _rows(payload)
    # 4.9.216 computed tier: only the engine's own computation receipt for this question is a computed premise.
    # A row that merely claims tier "computed" from the phone's memory is not.
    rows = [r for r in rows if str(r.get("tier") or "").lower() != "computed" and not r.get("computed")]
    computed = payload.get("_computed") if isinstance(payload.get("_computed"), dict) else None
    if computed and computed.get("status") == "ok" and isinstance(computed.get("row"), dict):
        crow = dict(computed["row"])
        crow["source"] = "computation"
        rows.append(crow)
    research_rows = [r for r in rows if r.get("source") == "research_quarantine"]
    admitted_rows = [r for r in rows if r.get("source") != "research_quarantine"]
    from rmc_engine_v1.gilligan_anchor import connect_quarantine
    anchors = [connect_quarantine(question, row, admitted_rows) for row in research_rows]
    for link in anchors:
        placed = link.get("placed") if isinstance(link, dict) else None
        if link.get("gate_eligible") and isinstance(placed, dict) and placed.get("text"):
            rows.append(placed)
    with tempfile.TemporaryDirectory(prefix="rmc-core-") as tmp:
        root = Path(tmp)
        fed = _write_receipts(root, rows, question)
        live = bool(payload.get("live")) and not bool(payload.get("dry_run"))
        report = run_deep_dry_run(
            question,
            {"source": "forge-mobile-ask" if live else "forge-mobile-foundations", "retrieval_backend": "filesystem", "recall": "resonance"},
            root=str(root),
            execute_late_stages=live,
        )
        measured = _measured(report)
        memory = {
            "fed": fed,
            "active": measured["active_memory_count"],
            "sources": measured.get("recall_sources") or {},
            "nodes": measured["memory_nodes"],
            "mechanisms": list(_payload_memory.get("mechanisms") or []),
        }
        if memory["mechanisms"]:
            seen = {str(node.get("id") or "") for node in memory["nodes"] if isinstance(node, dict)}
            for row in _payload_memory.get("simulation") or []:
                if isinstance(row, dict) and str(row.get("id") or "") not in seen:
                    item = dict(row)
                    item["source"] = "sim_receipt"
                    memory["nodes"].append(item)
        artifacts = report.get("artifacts") if isinstance(report.get("artifacts"), dict) else {}
        recorded = artifacts.get("reasoning_seam") if isinstance(artifacts.get("reasoning_seam"), dict) else None
        # A learned mechanism is applied in this seam. The recorded pass did not receive those laws.
        world = recorded if recorded and recorded.get("layer") == "world_model" and not memory.get("mechanisms") else world_model_seam(memory, question)
        if memory.get("mechanisms") and isinstance(world, dict):
            from rmc_engine_v1.world_claim_measure import measure_spoken, upstream_reading
            upstream = world.get("upstream") if isinstance(world.get("upstream"), dict) else upstream_reading(artifacts.get("coherence_report") or {}, {}, {})
            try:
                observe = list(memory.get("nodes") or [])
                survivor = ((world.get("derive") or {}).get("survivor") or {}) if isinstance(world.get("derive"), dict) else {}
                for prem in survivor.get("premises") or []:
                    if isinstance(prem, dict) and prem.get("text"):
                        from rmc_engine_v1.resonance_recall import place_packet
                        packet = place_packet({"text": prem.get("text")}, quarantined=False)
                        observe.append({"id": prem.get("id"), "memory_id": prem.get("id"), "text": prem.get("text"), "content": prem.get("text"), "source": prem.get("source") or "sim_receipt", "sim": prem.get("sim"), "confidence": "high", "packet": packet, "phase_tags": ["Φ" + str(int(float(packet.get("Phi") or 7)))]})
                measured_world = measure_spoken(world, observe, ["Φ1"], upstream or {})
            except Exception:
                measured_world = None
            if isinstance(measured_world, dict):
                artifacts["world_model_measure"] = measured_world
        rendered_full = str(artifacts.get("rendered_answer") or "")
        derived = str((world.get("derived_text") or "")).strip()
        language_core = artifacts.get("language_core") if isinstance(artifacts.get("language_core"), dict) else {}
        coherence_art = artifacts.get("coherence_report") if isinstance(artifacts.get("coherence_report"), dict) else {}
        selected_preview = coherence_art.get("selected_scored_candidate_preview") if isinstance(coherence_art.get("selected_scored_candidate_preview"), dict) else {}
        meaning_preview = coherence_art.get("selected_candidate_meaning_state_preview") if isinstance(coherence_art.get("selected_candidate_meaning_state_preview"), dict) else {}
        selected_id = str(selected_preview.get("candidate_id") or "")
        # Live speech is the sentence the scorer measured. A coverage tie used
        # to speak a different sentence (photosynthesis, for "what is oxygen")
        # that only shared a token. Echo is taken on the spoken sentence.
        derive_status = str(((world.get("derive") or {}) if isinstance(world.get("derive"), dict) else {}).get("status") or "")
        rendered = derived
        scored = str(meaning_preview.get("candidate") or "").strip()
        scored_kind = str(meaning_preview.get("candidate_kind") or "")
        # A conflict speaks neither side. The scored sentence is used only when
        # Derive did not refuse both.
        # 4.9.241: a scored memory sentence that is the stored form of the world model's survivor, when the survivor is
        # spoken in another person (a self-fact in the kernel's person, a personal memory in the listener's), is not
        # spoken as stored: the survivor's spoken form is that same fact, said in the right person
        _surv = (world.get("derive") or {}).get("survivor") if isinstance(world.get("derive"), dict) else None
        _match = (_surv.get("frame_match") or {}) if isinstance(_surv, dict) else {}
        _restated = isinstance(_surv, dict) and _surv.get("perspective") in ("speaker", "listener") and _norm_sentence(scored) in {
            _norm_sentence(p.get("text")) for p in (_surv.get("premises") or []) if isinstance(p, dict)} | {_norm_sentence(_surv.get("text"))}
        # A kind-inclusion converse is "not necessarily", not the stored sentence read backwards.
        # A framed question that Derive did not support is not answered by token coverage of some other memory sentence.
        _converse = _match.get("rule") == "polar_converse"
        from rmc_engine_v1 import question_frame as _qf_cov
        _framed_hold = _qf_cov.valid(_qf_cov.current(), question) and derive_status != "supported_only"
        # A symmetric derivation already speaks the premise and the reverse. Token coverage of the premise
        # ("the blue boat is next to the dock") would replace the reverse ("the dock is next to the blue boat").
        _how = str((_surv or {}).get("how") or "") if isinstance(_surv, dict) else ""
        _derived_speech = isinstance(_surv, dict) and derive_status == "supported_only" and bool(str(_surv.get("spoken") or "").strip()) and (
            _how in ("WM-MARRIED-SYMMETRIC", "WM-NEXT-SYMMETRIC", "WM-ADJACENT-SYMMETRIC", "WM-SIBLING-SYMMETRIC", "WM-RECALL", "WM-LEXICON", "WM-WHEN")
            or _how.endswith("-ASYM") or _how.endswith("-EXCLUDES") or "_THAN-" in _how or _how == "WM-MEASURE-COMPARE")
        # 4.9.241 (Nic: natural conversation): a turn that is only conversational acts the speech-act lexicon answers is
        # answered by their expected response acts (speech_acts.turn), measured against the lexicon items they realize
        # (artifacts.speech_act_measure). A turn that opens with such acts and goes on ("Hi, who wrote Hamlet?") is
        # answered on its rest by the world model; the act responses are put before that answer only when it is spoken.
        act_measure = artifacts.get("speech_act_measure") if isinstance(artifacts.get("speech_act_measure"), dict) else None
        greeting = bool(live and derive_status != "conflicted" and act_measure and act_measure.get("pure") and act_measure.get("spoken"))
        if greeting:
            rendered = str(act_measure.get("spoken"))
        echo = echo_against_question(question, rendered if live else _candidate_text(report), rendered=live)
        # 4.9.241 (plan 229 step 10): no Echo is forced. The speech-act bypass (score 1.0 for any reply to a question
        # with no content word) is gone. A greeting reply is scored by structural Echo for speech acts: the reply is
        # re-read and must be the same act with the same concept and nothing else (structural_echo.speech_act_score).
        # The Echo line to speak (0.85) and C_min (0.87) are unchanged.
        if greeting and rendered == str(act_measure.get("spoken")):
            from rmc_engine_v1.structural_echo import speech_act_score as _act_echo
            acted = _act_echo(question, rendered)
            acted["replaced"] = {"method": echo.get("method"), "score": echo.get("score"), "note": "token coverage; logged, not used"}
            echo = acted
        # 4.9.238 (plan 229 step 9): when the reply is the world model's claim and the question compiled to a frame, Echo
        # scores the claim's kāraka structure against the question frame (structural_echo); token coverage is not a term.
        if live and rendered and derive_status != "conflicted" and _norm_sentence(rendered) == _norm_sentence(derived):
            from rmc_engine_v1 import question_frame as _qf
            from rmc_engine_v1.structural_echo import score as _structural_echo
            _q = _qf.current() if _qf.valid(_qf.current(), question) else None
            if _q is None and _how in ("WM-RECALL", "WM-LEXICON", "WM-WHEN"):
                _q = _qf.current()
            structural = _structural_echo(_q, (world.get("derive") or {}).get("survivor"), rendered) if _q else None
            if structural is not None:
                structural["replaced"] = {"method": echo.get("method"), "score": echo.get("score"), "note": "4.9.217 re-parse with token coverage; logged, not used"}
                echo = structural
        if computed is not None and live and derive_status != "conflicted" and scored and ("memory" in scored_kind or meaning_preview.get("language_core")):
            # 4.9.216: for a math question the scored sentence is checked by the recomputing Echo below, not by
            # word coverage (a sentence like "15% of 80 is 12." has no content words for coverage to read).
            rendered = scored
        if computed is not None:
            # 4.9.216: a math question's Echo re-parses the spoken sentence with the math grammar and recomputes it;
            # the sentence must state the asked quantity and its value. Unparsed or uncomputed math always fails.
            from rmc_engine_v1.computed_math import echo as computed_echo
            echo = computed_echo(question, rendered if live else _candidate_text(report), computed)
        # 4.9.234 (plan 229 step 6): the gate scores the sentence that is spoken. When that is the world model's
        # derived chain, its own kernel reading (world_claim_measure) is scored, not the orchestrator's other candidate.
        orchestrator_measured = measured
        wm_measure = artifacts.get("world_model_measure") if isinstance(artifacts.get("world_model_measure"), dict) else None
        scored_by = "orchestrator"
        # A dry run speaks nothing; the sentence it would speak is its candidate text, scored the same way.
        would_speak = rendered if rendered else _candidate_text(report)
        if wm_measure and would_speak and _norm_sentence(would_speak) == _norm_sentence(wm_measure.get("spoken")):
            measured = _measured_from_world(wm_measure, orchestrator_measured)
            scored_by = "world_model"
        act_prefix = None
        if greeting and _norm_sentence(would_speak) == _norm_sentence(act_measure.get("spoken")):
            measured = _measured_from_world(act_measure, orchestrator_measured)
            scored_by = "speech_act_lexicon"
        elif (live and act_measure and not act_measure.get("pure") and act_measure.get("spoken") and rendered
              and scored_by == "world_model" and echo.get("pass")):
            # the act responses go before the world model's answer; each part keeps its own Echo and the gate reads the
            # weaker of the two measured readings (C min, ε max), as for a chain of hops
            from rmc_engine_v1.structural_echo import speech_act_score as _act_echo
            head = str(act_measure["spoken"])
            act_echo = _act_echo(question, head)
            act_read = _measured_from_world(act_measure, orchestrator_measured)
            merged = dict(measured)
            merged.update({
                "coherence": round(min(_f(measured.get("coherence"), 0.0), _f(act_read.get("coherence"), 0.0)), 6),
                "epsilon_s": round(max(_f(measured.get("epsilon_s"), 0.0), _f(act_read.get("epsilon_s"), 0.0)), 6),
                "circuit_breaker": bool(measured.get("circuit_breaker") or act_read.get("circuit_breaker")),
                "phase_ok": bool(measured.get("phase_ok") and act_read.get("phase_ok")),
            })
            merged["coherence_component"] = merged["coherence_top_level"] = merged["coherence"]
            measured = merged
            scored_by = "speech_act_lexicon+world_model"
            act_prefix = head
            echo = dict(echo, score=min(_f(echo.get("score"), 0.0), _f(act_echo.get("score"), 0.0)),
                        **{"pass": bool(echo.get("pass") and act_echo.get("pass")), "parts": {"answer": dict(echo), "acts": act_echo}})
            rendered = head + " " + rendered
        gate = admit_gate(
            measured, apply_to_ask=bool(live and echo.get("pass") and rendered),
            history=payload.get("drift_history"), stamps_ms=payload.get("phase_stamps_ms"),
        )
        gate["scored"] = scored_by
        gate["scored_reading"] = {k: measured.get(k) for k in ("route", "coherence", "epsilon_s", "phase_ok", "circuit_breaker")}
        gate["orchestrator_reading"] = {k: orchestrator_measured.get(k) for k in ("route", "coherence", "epsilon_s", "phase_ok", "circuit_breaker")}
        stages = [s for s in (report.get("stages") or []) if isinstance(s, dict)]
        stage_rows = _stage_rows(stages)
        late = []
        for row in stage_rows:
            if row["stage_id"] in _LATE:
                late.append({
                    "n": row["n"],
                    "stage_id": row["stage_id"],
                    "status": row["status"],
                    "skipped": row["status"] == "SKIPPED",
                    "reason": row["reason"],
                })
        chain = [s.get("stage_id") for s in stages]
        spoken = bool(gate.get("applied_to_ask") and rendered)
        reply = rendered if spoken else None
        if reply:
            starters = {"a", "an", "the", "i", "you", "we", "they", "he", "she", "it", "my", "your", "his", "her", "our", "their", "no", "yes", "not", "this", "that"}
            bits = [p for p in __import__("re").split(r"(?<=[.!?])\s+", reply.strip()) if p]
            fixed = []
            for p in bits:
                first = p.split(" ", 1)[0].strip(".,").lower()
                if first in starters and p[:1].islower():
                    p = p[:1].upper() + p[1:]
                fixed.append(p)
            reply = " ".join(fixed)
        if _how == "WM-RECALL":
            answer_path = "recalled"
        elif computed is not None and spoken:
            answer_path = "computed"
        elif spoken and any(isinstance(r, dict) and r.get("source") == "sim_receipt" for r in rows):
            answer_path = "simulated"
        elif spoken:
            answer_path = "derived"
        else:
            answer_path = None
        pipeline = ["parse", "recall", "derive", "gate"] + (["compile"] if spoken else [])
        trust_trace = _trust_trace(reply, rows, anchors, act_measure if greeting else None)
        if spoken and trust_trace.get("blocks_admit"):
            spoken = False
            reply = None
            gate = dict(gate)
            gate["applied_to_ask"] = False
        hold = payload.get("_sim_hold") if isinstance(payload.get("_sim_hold"), dict) else None
        if live and not spoken and not reply and hold and hold.get("reason") in ("property_missing", "unknown_body", "unknown_fluid", "altitude_missing", "sequence_missing", "unknown_substance"):
            slot = str(hold.get("missing") or "measured property")
            if hold.get("reason") == "unknown_body" and slot in ("shape", "karma", ""):
                slot = "shape, dimensions, and mass"
            if hold.get("reason") == "unknown_body" and slot == "radius":
                slot = "radius and gravitational parameter"
            if hold.get("reason") == "unknown_substance":
                slot = "formula and structure"
            if hold.get("reason") == "unknown_fluid":
                slot = "density"
            scene = hold.get("scene") if isinstance(hold.get("scene"), dict) else {}
            named = (hold.get("fluid") if hold.get("reason") == "unknown_fluid" else None) or hold.get("body") or hold.get("substance") or scene.get("body")
            if isinstance(named, dict):
                named = named.get("noun") or named.get("phrase")
            name = str(named or "").strip()
            if slot == "scene":
                reply = ("What happened to the " + name + "?") if name else "What happened before that?"
            else:
                reply = "What is the " + slot + ((" of the " + name) if name else "") + "?"
            answer_path = "ask"
            gate["disposition"] = "held"
            gate["low_trust_block"] = trust_trace["rule"]
        if live and not spoken and not reply:
            from rmc_engine_v1 import question_frame as _qf_unknown
            frame = _qf_unknown.current() if isinstance(_qf_unknown.current(), dict) else {}
            names = [str(n).strip() for n in (frame.get("unknown_names") or []) if str(n).strip()]
            scored = str((echo or {}).get("output_text") or "").strip() if isinstance(echo, dict) else ""
            if names and not scored and str(frame.get("wh") or "") in ("what", "who"):
                name = names[0]
                reply = ("Who is " if str(frame.get("wh") or "") == "who" else "What is ") + name + "?"
                answer_path = "ask"
                gate["disposition"] = "held"
                gate["low_trust_block"] = trust_trace["rule"]
        recall_state = (((artifacts.get("trace_spine") or {}).get("memory_recall") or {}).get("memory_state") or {})
        resonance = recall_state.get("resonance") if isinstance(recall_state, dict) else None
        from rmc_engine_v1.resonance_recall import PACKET_SCHEMA, CITE as RESONANCE_CITE
        curation = []
        for link in anchors:
            curation.append({k: link.get(k) for k in (
                "ok", "rule", "writes", "gate_eligible", "band", "packet", "drift", "chi", "link", "role",
                "ancestor", "christping_initiated", "christping_owner", "ask_initiated", "calls_llm", "cite", "reason",
                "trust", "premise", "points_at", "admit_rests_on",
            )})
        memory_write = None
        if spoken:
            eps = measured["epsilon_s"]
            from rmc_engine_v1.lexicon_resonance import replaces_keyword_phase
            placed = replaces_keyword_phase(question)
            phi = int(placed["packet"]["Phi"]) if placed and placed["packet"].get("Phi") else 9
            sfe = {"Phi": phi, "eps": round(eps, 6), "mu": 1}
            packet = {
                "schema": PACKET_SCHEMA, "Phi": phi, "eps": sfe["eps"], "mu": 1, "sfe": sfe,
                "glyph": (placed or {}).get("packet", {}).get("glyph") if placed else "",
                "concept": (placed or {}).get("concept") if placed else None,
                "mu_status": "unspecified",
                "cite": RESONANCE_CITE, "placed_by": "athena", "standing": "projectable",
            }
            survivor = ((world.get("derive") or {}).get("survivor") or {})
            provenance = {
                "question": question,
                "premises": survivor.get("provenance") or [],
                "frame": ((survivor.get("debate") or {}).get("frame")),
                "source": "rmc_core.admit_gate",
                "contributor": "athena",
                "credit": "Athena placed the packet after resonance recall and the admit gate. Premise ids are the recalled rows.",
                "trust": trust_trace,
            }
            row_body = {"id": "admit-" + question[:24], "text": reply, "sfe": sfe, "packet": packet, "provenance": provenance, "contributor": "athena"}
            try:
                chi_passes = max(0, min(1, int(payload.get("chi_passes") or 0)))  # CHI_CORRECT_PASSES = 1
            except (TypeError, ValueError):
                chi_passes = 0
            wg = write_gate(question, reply, measured, gate, echo, packet, rows, chi_passes)
            row_body["write_gate"] = wg
            # 4.9.209 (Nic plan, Release A item 2): an admitted answer does NOT write lasting or
            # shared memory. The engine returns the row as a proposal. Only an explicit user
            # request ("remember …" or the Remember tap) writes it; Athena's curation writes go
            # through the locked writer. Nothing is banked here and nothing is sent.
            memory_write = {
                "committed": False,
                # 4.9.211 (DRIFT-SPEC D12 + D8): a lasting write needs the write gate: clean at theta_admit,
                # Φ6 correction then Φ7 naming, Echo >= 0.97 plus the categorical classes, C >= 0.87.
                "proposed": bool(wg["ok"]),
                "write_gate": wg,
                "rule": "ASK-NO-AUTO-WRITE" if wg["ok"] else "MEMORY-WRITE-GATE-" + str(wg["failed"][0]).upper().replace(":", "-").replace("_", "-"),
                "requires": "an explicit user request: 'remember …' or the Remember tap",
                "calls_llm": False,
                "text": reply,
                "packet": packet,
                "provenance": provenance,
                "proposal": row_body,
                # Decision only (pure, nothing is stored): would a "remember" add anything new, or is
                # the sentence already in memory? The Remember step uses it to avoid duplicates.
                "bank": bank_admitted(payload.get("memory") or {}, row_body),
                "supabase": {"attempted": False, "written": False, "verified": False, "rule": "ASK-NO-AUTO-WRITE", "calls_llm": False},
                "gilligan": {"christping_initiated": False, "reason": "Ask does not start ChristPing. Only Gilligan initiates it, and only above a hard stop."},
            }
        from rmc_engine_v1.language_core_engines import run_engines
        from rmc_engine_v1.lexicon_resonance import question_phase
        shown = question_phase(question)
        engines = run_engines(
            measured.get("epsilon_s"),
            int(shown["packet"]["Phi"]) if shown and shown.get("packet") and shown["packet"].get("Phi") else None,
            [r for r in (payload.get("memory") or {}).get("hosted") or [] if isinstance(r, dict) and r.get("unsourced")],
            question=question,
        )
        kind = "rendered_answer" if spoken else ("held_trace" if live else "foundation_trace")
        trace = {
            "input": question,
            "memory": memory,
            "world_model": {k: world[k] for k in (
                "layer", "slot", "status", "schema", "applied", "sits_after", "sits_before",
                "input_memory_count", "output_memory_count", "calls_llm", "writes_memory",
                "writes_durable_memory", "christping_initiated", "model_invoked",
                "derived_text", "world_root", "parent_root", "world", "observe", "self_facts",
                "derive", "debate", "proofs", "checker", "simulate", "limits", "effects", "cites", "upstream",
            ) if k in world},
            "world_model_measure": wm_measure,
            "admit": gate,
            "phase": {"primary": measured["phase_primary"], "path": measured["phase_path"], "ok": measured["phase_ok"],
                      "glyph": (shown or {}).get("packet", {}).get("glyph") if shown else "",
                      "concept": (shown or {}).get("concept") if shown else None,
                      "lexicon": (shown or {}).get("packet") if shown else None},
            "engines": engines,
            "operator_chain": chain,
            "stages": stage_rows,
            "late_stages": late,
            "drift": {"epsilon_s": measured["epsilon_s"], "sigma_res": measured["sigma_res"], "circuit_breaker": measured["circuit_breaker"],
                      "theta_w": engines.get("theta_w"), "chi_hardening": engines.get("chi_hardening")},
            "echo": echo,
            "resonance": resonance,
            "language_core": language_core,
            "quarantine_curation": curation,
            "trust": trust_trace,
            "memory_write": memory_write,
            "output": {
                "kind": kind,
                "product_reply": spoken,
                "reply": reply,
                "route": measured["route"],
                "status": report.get("status"),
                "admit_disposition": gate["disposition"],
                "echo_score": echo["score"],
                "live": live,
            },
        }
        return {
            "ok": True,
            "foundations": True,
            "live": live,
            "engine": "rmc_engine_v1",
            "entry": "deep_dry_run_orchestrator.run_deep_dry_run",
            "module": "rmc_engine_v1.rmc_core",
            "product_reply": spoken,
            "reply": reply,
            "answer_path": answer_path,
            "pipeline": {"stages": pipeline, "answer_path": answer_path, "omitted": ((world.get("derive") or {}).get("omitted") if isinstance(world.get("derive"), dict) else 0) or 0, "gap": not spoken},
            "outward": _outward_plan_acts(reply, world, act_measure if (greeting or act_prefix) else None),
            "claim": str((artifacts.get("admitted_claim") or {}).get("text") or "")[:500],
            "held": bool(live and not spoken),
            "calls_llm": False,
            "model_invoked": False,
            "route": measured["route"],
            "drift": measured["epsilon_s"],
            "coherence": measured["coherence"],
            "coherence_components": measured.get("score_components") or {},
            "active_memory_count": measured["active_memory_count"],
            "memory_fed": fed,
            "world_model": trace["world_model"],
            "world_model_measure": wm_measure,
            "admit": gate,
            "echo": echo,
            "resonance": resonance,
            "language_core": language_core,
            "quarantine_curation": curation,
            "trust": trust_trace,
            "memory_write": memory_write,
            "engines": engines,
            "lexicon": (shown or {}).get("packet") if shown else None,
            "stages": stage_rows,
            "late_stages": late,
            "recall_sources": measured.get("recall_sources") or {},
            "ok_stages": [s.get("stage_id") for s in stages if s.get("status") == "OK"],
            "stage_count": len(stages),
            "trace": trace,
            "status": report.get("status"),
            "computed": _computed_public(computed),
        }


def _answer_signals(result: dict[str, Any]) -> dict[str, Any]:
    """4.9.239 (Nic 2026-11-05: "phase is a retrieval discriminator, not a substitute for semantic evidence"). Three
    measurements kept apart on every answer, held or spoken, so each can be studied on its own:
    semantic_support (does the memory support the answer: the premise and recall weights, which no longer carry ΔΦ),
    structural_coherence (does the answer satisfy the asked frame: the structural Echo checks, or the frame match),
    phase_compatibility (ΔΦ of each supporting memory to the retrieval operation, A = (1 + cos ΔΦ)/2; a tie-breaker,
    never a veto, never in C). C is reported as measured, unchanged."""
    res = result.get("resonance") if isinstance(result.get("resonance"), dict) else {}
    wm = result.get("world_model_measure") if isinstance(result.get("world_model_measure"), dict) else {}
    echo = result.get("echo") if isinstance(result.get("echo"), dict) else {}
    derive = ((result.get("world_model") or {}).get("derive") or {}) if isinstance(result.get("world_model"), dict) else {}
    premises = [p for p in (wm.get("premises") or []) if isinstance(p, dict)]
    active = [a for a in (res.get("active") or res.get("active_signals") or []) if isinstance(a, dict)]
    if premises:
        support = [{"memory_id": p.get("memory_id"), "weight": p.get("retrieval_weight"), "basis": p.get("retrieval_weight_basis")} for p in premises]
        phase = [dict(p.get("phase_compatibility") or {}, memory_id=p.get("memory_id")) for p in premises]
        source = "world_model_measure.premises"
    else:
        support = [{"memory_id": a.get("memory_id"), "weight": a.get("retrieval_weight"), "basis": (a.get("signals") or {}).get("semantic_basis")} for a in active]
        phase = [dict((a.get("signals") or {}).get("phase_compatibility") or {}, memory_id=a.get("memory_id")) for a in active]
        source = "resonance.active"
    weights = [float(x["weight"]) for x in support if isinstance(x.get("weight"), (int, float))]
    As = [float(x["A"]) for x in phase if isinstance(x.get("A"), (int, float))]
    st = echo.get("structure") if isinstance(echo.get("structure"), dict) else None
    gate = (derive.get("survivor") or {}).get("gate") if isinstance(derive.get("survivor"), dict) else None
    structural = {"method": echo.get("method"), "score": (round(st["held"] / st["made"], 6) if st and st.get("made") else None),
                  "held": (st or {}).get("held"), "made": (st or {}).get("made"), "rule": (st or {}).get("rule"),
                  "frame_match": bool((gate or {}).get("S")) if gate else None, "derive_status": derive.get("status")}
    return {
        "schema": "forge.answer_signals/v1",
        "rule": "4.9.239 phase is a retrieval discriminator, not a substitute for semantic evidence; three measurements, none folded into another",
        "semantic_support": {"min": min(weights) if weights else None, "rows": support[:12], "source": source},
        "structural_coherence": structural,
        "phase_compatibility": {"phi_query": res.get("question_phi") or 7, "min_A": min(As) if As else None, "max_delta_phi_deg": max((x.get("delta_phi_deg") or 0) for x in phase) if phase else None,
                                "rows": phase[:12], "role": "tie_breaker", "veto": False, "in_C": False},
        "C": result.get("coherence"),
        "echo": echo.get("score"),
        "spoken": bool(result.get("product_reply")),
        "calls_llm": False,
    }


def _computed_public(computed: dict[str, Any] | None) -> dict[str, Any] | None:
    if not computed:
        return None
    keep = ("status", "kind", "rule", "reason", "clarify", "options", "unit", "sentence", "receipt", "understood", "needs_libs")
    out = {k: computed[k] for k in keep if k in computed}
    out["tier"] = "computed"
    out["calls_llm"] = False
    return out


def _fallback_eligible(result: dict[str, Any]) -> bool:
    if not result.get("live") or result.get("product_reply"):
        return False
    admit = result.get("admit") or {}
    if admit.get("hard_stop") or admit.get("disposition") == "hard_stop":
        return False
    derive = ((result.get("world_model") or {}).get("derive") or {})
    if str(derive.get("status") or "") == "conflicted":
        # A conflict speaks neither side. Dropping one side would hide it.
        return False
    return True


def _failed_candidate(result: dict[str, Any]) -> str:
    echo = result.get("echo") or {}
    for text in (echo.get("output_text"), (result.get("world_model") or {}).get("derived_text")):
        if str(text or "").strip():
            return str(text).strip()
    return ""


def _rows_for(payload: dict[str, Any], candidate: str) -> list[tuple[str, int]]:
    """Memory rows (not quarantined research) whose sentence is the failed candidate."""
    want = _norm_sentence(candidate).rstrip(".")
    memory = payload.get("memory") if isinstance(payload.get("memory"), dict) else {}
    hits = []
    if not want:
        return hits
    for key in ("receipts", "phone", "hosted", "anchors", "self"):
        for i, row in enumerate(memory.get(key) or []):
            if not isinstance(row, dict):
                continue
            text = _norm_sentence(row.get("text") or row.get("content")).rstrip(".")
            if text and (text == want or text in want or want in text):
                hits.append((key, i))
    return hits


def _without(payload: dict[str, Any], hits: list[tuple[str, int]]) -> dict[str, Any]:
    out = dict(payload)
    memory = dict(payload.get("memory") or {})
    drop: dict[str, set[int]] = {}
    for key, i in hits:
        drop.setdefault(key, set()).add(i)
    for key, idx in drop.items():
        memory[key] = [row for j, row in enumerate(memory.get(key) or []) if j not in idx]
    out["memory"] = memory
    return out


POOL_CAPS = {"anchors": 16, "confirmed_shared": 12, "kb_contributions": 16}


def preselect_pools(payload: dict[str, Any]) -> dict[str, Any]:
    """4.9.209: candidate selection for the large phone pools happens here, in the engine.

    memory.pools = [{"name", "into", "rows"}]. A row is a candidate when its resonance
    packet concepts (its own packet concepts plus the concept lexicon the packets are
    placed from, the same lookup rank_memory uses) meet the question's concepts. Order:
    trust, then (4.9.217) whether the row defines the asked subject, then the number of
    specific (A.*) concepts met, then id. Capped per pool.
    No token-overlap score and no substring match; phase alignment, the resonance rank,
    the gate and Echo then run on the kept rows exactly as on every other row.
    """
    from rmc_engine_v1.resonance_recall import question_concepts, row_concepts, _trusted

    memory = dict(payload.get("memory") or {})
    pools = memory.pop("pools", None)
    if not isinstance(pools, list) or not pools:
        return payload
    question = str(payload.get("question") or "")
    known: set[str] = set()
    for pool in pools:
        for r in (pool.get("rows") if isinstance(pool, dict) else None) or []:
            if isinstance(r, dict) and isinstance(r.get("concepts"), list):
                known |= {str(c) for c in r["concepts"] if c}
    # The question's packet concepts (compound names first, then words), read against the
    # concepts the pools actually carry. A row's concepts are its own curated packet
    # concepts plus words outside proper-name compounds (row_concepts).
    asked = question_concepts(question, known)
    # 4.9.226: after "which meaning do you mean?" the phone sends the chosen sense. Its concept (when the sense has a
    # curated one) is asked for; the concepts of the meanings the user did NOT choose are dropped. No other change to recall.
    sense = payload.get("sense")
    picked_sense = str(sense.get("sense") or "") if isinstance(sense, dict) else ""
    if isinstance(sense, dict):
        keep = str(sense.get("concept") or "")
        drop = {str(c) for c in (sense.get("exclude_concepts") or []) if c}
        asked = {c for c in asked if c not in drop or c == keep}
        if keep and keep in known:
            asked = set(asked) | {keep}
    # 4.9.217: within a trust level, a row that defines the asked subject is kept before one that only mentions it
    # (relation_echo.define_rank, the same re-parse rank_memory and Echo use), so the cap never drops the definition.
    from rmc_engine_v1.relation_echo import asked as _asked_relation, define_rank as _define_rank
    ask_rel = _asked_relation(question)
    reads_definition = ask_rel.get("relation") in {"definition", "identify"}
    # 4.9.229 (Nic t151u): the same off-sense rule for rows already in memory (not only the pools): after a pick, a row filed
    # under another meaning_id never reaches recall.
    pre_off: list[str] = []
    if picked_sense:
        for key in ("anchors", "hosted", "phone"):
            kept_rows = []
            for r in memory.get(key) or []:
                mid = r.get("meaning_id") if isinstance(r, dict) else None
                if isinstance(mid, str) and mid and mid != picked_sense:
                    pre_off.append(str(r.get("id") or ""))
                    continue
                kept_rows.append(r)
            if key in memory:
                memory[key] = kept_rows
    seen_ids = {str(r.get("id") or "") for key in ("anchors", "hosted", "phone") for r in (memory.get(key) or []) if isinstance(r, dict)}
    record = []
    for pool in pools:
        if not isinstance(pool, dict):
            continue
        name = str(pool.get("name") or "")
        into = pool.get("into") if pool.get("into") in ("hosted", "phone", "anchors") else "hosted"
        cap = int(POOL_CAPS.get(name, 12))
        rows = [r for r in (pool.get("rows") or []) if isinstance(r, dict) and str(r.get("text") or "").strip() and str(r.get("id") or "") not in seen_ids]
        hits = []
        off_sense = []
        for row in rows:
            # 4.9.229: after the user picked a meaning, a fact filed under a different meaning (its meaning_id) is off-sense for
            # this question; it is not a candidate (the god is not answered with the planet). Rows without a meaning id are unchanged.
            mid = row.get("meaning_id")
            if picked_sense and isinstance(mid, str) and mid and mid != picked_sense:
                off_sense.append(str(row.get("id") or ""))
                continue
            if into == "anchors" and isinstance(row.get("concepts"), list) and row.get("concepts"):
                # an anchor is matched by its own curated concepts (its class), not by stray words
                rc = {str(c) for c in row["concepts"] if c}
            else:
                rc = row_concepts(row, str(row.get("text") or ""))
            met = asked & rc
            # A definition question can name a subject the concept lexicon does not
            # cover. The row still defines that subject when the same re-parse Echo
            # uses ranks it as the asked subject's copula. Concept intersection stays
            # the path for every other question.
            defines = int(_define_rank(ask_rel, str(row.get("text") or "")).get("rank") or 0) if reads_definition else 0
            if met or (defines and not asked):
                specific = sum(1 for c in met if c.startswith("A."))
                hits.append(((_trusted(row), specific, defines), str(row.get("id") or ""), row, sorted(met)))
        hits.sort(key=lambda h: (-h[0][0], -h[0][2], -h[0][1], h[1]))
        kept = hits[:cap]
        seen_ids.update(h[1] for h in kept)
        memory[into] = list(memory.get(into) or []) + [h[2] for h in kept]
        rec = {"name": name, "into": into, "pool": len(rows), "kept": [h[1] for h in kept],
               "concepts": {h[1]: h[3] for h in kept}, "cap": cap}
        if off_sense:
            rec["off_sense"] = sorted(off_sense)
        record.append(rec)
    out = dict(payload)
    out["memory"] = memory
    out["_preselect"] = {"rule": "ENGINE-POOL-PRESELECT", "method": "resonance_packet_concepts", "question_concepts": sorted(asked),
                         "uses_token_overlap": False, "calls_llm": False, "pools": record}
    if pre_off:
        out["_preselect"]["off_sense_memory"] = sorted(pre_off)
    return out


def _with_preselect(result: dict[str, Any], pre: dict[str, Any] | None) -> dict[str, Any]:
    if pre:
        result["preselect"] = pre
        if isinstance(result.get("trace"), dict):
            result["trace"]["preselect"] = pre
    return result


def _definition_gap(payload: dict[str, Any], result: dict[str, Any]) -> dict[str, Any] | None:
    """A held definition whose only defining rows are unsourced shared rows is an Athena gap."""
    if result.get("product_reply"):
        return None
    from rmc_engine_v1.relation_echo import asked, define_rank
    question = str(payload.get("question") or payload.get("text") or "")
    ask = asked(question)
    if ask.get("relation") not in {"definition", "identify"}:
        return None
    memory = payload.get("memory") if isinstance(payload.get("memory"), dict) else {}
    rows: list[dict[str, Any]] = []
    for key in ("hosted", "phone", "anchors", "receipts"):
        rows.extend(row for row in (memory.get(key) or []) if isinstance(row, dict))
    for pool in memory.get("pools") or []:
        if isinstance(pool, dict):
            rows.extend(row for row in (pool.get("rows") or []) if isinstance(row, dict))
    defining = []
    for row in rows:
        text = str(row.get("text") or "")
        if text and int(define_rank(ask, text).get("rank") or 0) >= 1:
            defining.append(row)
    if not defining:
        return None
    sourced = [row for row in defining if shared_sourced(row)]
    unsourced = [row for row in defining if not shared_sourced(row)]
    if not unsourced or sourced:
        return None
    subject = " ".join(str(part) for part in (ask.get("subject") or []) if str(part).strip())
    if not subject:
        return None
    return {
        "rule": "ATHENA-DEFINITION-GAP",
        "reason": "unsourced_shared",
        "subject": subject,
        "rows": [str(row.get("id") or "") for row in unsourced[:6]],
        "calls_llm": False,
    }


def run(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """One Ask turn. When the top candidate fails Echo or the gate, the next-ranked
    candidates are tried (at most FALLBACK_MAX, in rank order) before holding.

    Each try removes the failed candidate's own row and runs the same engine and
    the same gate again, so every number on a fallback answer is measured, not
    carried over. A hard stop and a conflict do not fall back. Deterministic.
    """
    payload = dict(payload or {})
    payload.pop("_computed", None)  # only the engine sets this
    # 4.9.230 (plan 229 step 2): the phone's kāraka frame is held for this turn so every layer that
    # reads the question reads the same frame; the trace records which layers used it.
    from rmc_engine_v1 import question_frame
    q0 = str(payload.get("question") or payload.get("text") or "").strip()
    frame0 = payload.get("frame")
    tokens = question_frame.begin(frame0, q0)
    # 4.9.231 (plan 229 step 3): the clauses the phone parsed for its memory rows are held for this turn too.
    from rmc_engine_v1 import memory_clauses
    mtok = memory_clauses.begin(payload)
    try:
        result = _run_turn(payload)
        qf = question_frame.summary(frame0, q0)
        mc = memory_clauses.summary()
    finally:
        memory_clauses.end(mtok)
        question_frame.end(tokens)
    if isinstance(result, dict):
        result["qframe"] = qf
        result["memory_clauses"] = mc
        gap = _definition_gap(payload, result)
        if gap:
            result["definition_gap"] = gap
        result["signals"] = _answer_signals(result)
        if isinstance(result.get("trace"), dict):
            result["trace"]["qframe"] = qf
            result["trace"]["memory_clauses"] = mc
    return result


def _run_turn(payload: dict[str, Any]) -> dict[str, Any]:
    payload.pop("frame", None)
    from rmc_engine_v1 import computed_math
    question = str(payload.get("question") or payload.get("text") or "").strip()
    understood = computed_math.understand(question) if question else None
    if understood is not None:
        computed = computed_math.compute(question, understood)
        payload["_computed"] = computed
    payload = preselect_pools(payload)
    pre = payload.pop("_preselect", None)
    first = _with_preselect(_run_once(payload), pre)
    computed = payload.get("_computed")
    if computed is not None and computed.get("status") != "ok":
        # 4.9.216: unparsed, ambiguous, undefined or not-yet-loaded math holds with its reason. No other row may
        # answer a math question, so there is no fallback. needs_libs tells the phone which pinned wheels to load
        # (data/forge_libs.json) before it asks again; nothing is guessed meanwhile.
        if computed.get("status") == "needs_libs":
            first["needs_libs"] = computed.get("needs_libs")
        first["fallback"] = {"rule": "ENGINE-CANDIDATE-NO-FALLBACK-COMPUTED", "max": FALLBACK_MAX, "tried": [], "spoken_after": None, "calls_llm": False}
        if isinstance(first.get("trace"), dict):
            first["trace"]["fallback"] = first["fallback"]
        return first
    if not _fallback_eligible(first):
        return first
    tried = []
    current, cur_payload = first, payload
    for _ in range(FALLBACK_MAX):
        candidate = _failed_candidate(current)
        hits = _rows_for(cur_payload, candidate)
        if not hits:
            break
        tried.append({
            "candidate": candidate,
            "echo": (current.get("echo") or {}).get("score"),
            "disposition": (current.get("admit") or {}).get("disposition"),
            "excluded": sorted({str(((cur_payload.get("memory") or {}).get(k) or [])[i].get("id") or "") for k, i in hits}),
        })
        cur_payload = _without(cur_payload, hits)
        nxt = _with_preselect(_run_once(cur_payload), pre)
        if nxt.get("product_reply"):
            nxt["fallback"] = {"rule": "ENGINE-CANDIDATE-FALLBACK", "max": FALLBACK_MAX, "tried": tried, "spoken_after": len(tried), "calls_llm": False}
            nxt["trace"]["fallback"] = nxt["fallback"]
            return nxt
        if not _fallback_eligible(nxt):
            break
        current = nxt
    first["fallback"] = {"rule": "ENGINE-CANDIDATE-FALLBACK-EXHAUSTED" if tried else "ENGINE-CANDIDATE-NO-NEXT", "max": FALLBACK_MAX, "tried": tried, "spoken_after": None, "calls_llm": False}
    first["trace"]["fallback"] = first["fallback"]
    return first


def main() -> int:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        payload = {"question": raw.strip()}
    if not isinstance(payload, dict):
        payload = {"question": str(payload)}
    print(json.dumps(run(payload), default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
