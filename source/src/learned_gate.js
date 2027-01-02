/* Learned rules and mechanisms are placed, drift-measured, and admitted only when
 * RSOC locks the admit reading and the MEA gate passes. A failed gate holds the row.
 * The row stays evidence. It is not a fact. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const KM = isNode ? require('./kmath.js') : root.KMATH;
  const Band = isNode ? require('./band_tuning.js') : root.KBandTuning;

  function meaCandidate(id, replay, drift) {
    return {
      candidate_id: String(id || 'learned'),
      claim_status: 'hypothesis',
      replay_report: { replay_confirmed: replay === true, tamper_detected: false },
      verification_passed: replay === true,
      proof_debt: 0.2,
      score_bundle: { proof_debt: { proof_debt: 0.2 }, information_gain: { information_gain: 0.4 }, convergence: { omega: 0.9 } },
      draft_hash: 'learned-draft',
      parent_hash: 'learned-parent',
      gates: { check_drift: { observed: Number(drift) || 0 } }
    };
  }

  function meaLocal(candidate) {
    const replay = candidate.replay_report || {};
    const drift = Number(((candidate.gates || {}).check_drift || {}).observed || 0);
    const proof = Number((((candidate.score_bundle || {}).proof_debt) || {}).proof_debt || 1);
    const gain = Number((((candidate.score_bundle || {}).information_gain) || {}).information_gain || 0);
    const omega = Number((((candidate.score_bundle || {}).convergence) || {}).omega || 0);
    const changed = !!(candidate.draft_hash && candidate.parent_hash && candidate.draft_hash !== candidate.parent_hash);
    const failed = [];
    if (replay.replay_confirmed !== true) failed.push('replay_gate');
    if (replay.tamper_detected === true) failed.push('tamper_hash_gate');
    if (!(proof <= 0.95)) failed.push('proof_debt_gate');
    if (!(omega >= 0.10 || changed)) failed.push('convergence_gate');
    if (!(gain > 0 || changed)) failed.push('information_gain_gate');
    if (!(drift <= 0.35)) failed.push('drift_gate');
    if (candidate.claim_status !== 'hypothesis') failed.push('claim_status_gate');
    return { hard_gate_passed: failed.length === 0, decision: failed.length ? 'REJECTED' : 'PASS_PREVIEW_ONLY', failed: failed, source: 'mea_gate_engine_local' };
  }

  function meaPython(candidate) {
    if (!isNode) return null;
    const cp = require('child_process');
    const path = require('path');
    const engine = path.join(__dirname, '..', 'engine');
    const code = 'import json,sys\nfrom rmc_engine_v1.mea.gate_engine import evaluate_candidate_gate\nr=evaluate_candidate_gate(json.load(sys.stdin))\nprint(json.dumps({"hard_gate_passed": r.hard_gate_passed, "decision": r.decision, "rejection_reason": r.rejection_reason}))';
    const proc = cp.spawnSync('python3', ['-c', code], { input: JSON.stringify(candidate), encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONPATH: engine }), timeout: 15000 });
    if (proc.status !== 0) return { hard_gate_passed: false, decision: 'REJECTED', rejection_reason: String(proc.stderr || 'gate_engine').slice(-180), source: 'mea_gate_engine' };
    try { return Object.assign(JSON.parse(proc.stdout), { source: 'mea_gate_engine' }); }
    catch (e) { return { hard_gate_passed: false, decision: 'REJECTED', rejection_reason: 'gate_engine_json', source: 'mea_gate_engine' }; }
  }

  function admit(row, evidence) {
    evidence = evidence || {};
    const text = String((row && (row.success || row.expression || row.id)) || '');
    const placed = Band && Band.place ? Band.place(text, 7) : null;
    const phase = placed && placed.phase ? placed.phase : 7;
    const measured = KM.driftMeasure({ phaseHistory: [phase], transition: { from: phase, to: phase }, depth: 1 });
    const region = KM.classifyDrift({ eps: measured.eps, path: [phase], forbidden: measured.forbidden });
    const support = evidence.support === true;
    const clean = region.region === 'clean';
    const clear = evidence.counterexample !== true;
    let rsoc = null;
    try {
      rsoc = KM.rsocSelect(
        { support: support, clean: clean, clear: clear },
        [
          { id: 'admit', expect: { support: true, clean: true, clear: true } },
          { id: 'hold', expect: { support: false, clean: false, clear: false } }
        ],
        0
      );
    } catch (e) { rsoc = { selected: null, error: String(e && e.message || e) }; }
    const candidate = meaCandidate(row && row.id, support && clear, measured.eps);
    const mea = meaPython(candidate) || meaLocal(candidate);
    const ok = !!(rsoc && rsoc.selected === 'admit' && clean && mea.hard_gate_passed === true);
    return {
      ok: ok,
      packet: placed,
      drift: { epsilon_s: measured.eps, region: region.region },
      rsoc: rsoc,
      mea: mea,
      fact: false,
      calls_llm: false
    };
  }

  const api = { admit, meaCandidate, meaLocal };
  if (isNode) module.exports = api; else root.KLearnedGate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
