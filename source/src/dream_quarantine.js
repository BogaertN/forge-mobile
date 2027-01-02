/* Node bridge to dream_state_quarantine.preview_dream_record. The browser defers the same preview.
 * This file does not write, admit, or project. No model. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  function preview(scored) {
    scored = scored || {};
    if (!isNode) {
      return { status: 'PREVIEW_DEFERRED', engine: 'dream_state_quarantine', candidate_id: scored.candidate_id || 'unknown', truth_support_allowed: false, memory_write_allowed: false, calls_llm: false };
    }
    try {
      const cp = require('child_process');
      const path = require('path');
      const rootDir = path.join(__dirname, '..');
      const py = 'import json,sys\nfrom rmc_engine_v1.dream_state_quarantine import preview_dream_record\nprint(json.dumps(preview_dream_record(json.load(sys.stdin))))';
      const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(rootDir, 'engine'), rootDir, path.join(rootDir, '_mathlibs')].join(path.delimiter) });
      const proc = cp.spawnSync('python3', ['-c', py], { input: JSON.stringify(scored), cwd: rootDir, env: env, encoding: 'utf8', timeout: 20000 });
      if (proc.status !== 0) return { status: 'PREVIEW_FAILED', engine: 'dream_state_quarantine', reason: String(proc.stderr || '').slice(-160), calls_llm: false };
      const row = JSON.parse(String(proc.stdout || '').trim().split('\n').pop());
      row.calls_llm = false;
      return row;
    } catch (e) {
      return { status: 'PREVIEW_FAILED', engine: 'dream_state_quarantine', reason: String(e && e.message || e).slice(0, 160), calls_llm: false };
    }
  }
  const api = { preview: preview };
  if (isNode) module.exports = api; else root.KDreamQuarantine = api;
})(typeof self !== 'undefined' ? self : this);
