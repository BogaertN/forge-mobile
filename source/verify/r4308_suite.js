/* 4.9.301: dream branches and Athena claims use measured drift, recall, parse, and Gilligan. */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const B = require(ROOT + '/src/dream_branch.js');
function law() {
  return {
    id: 'quant:circuits_wasm:source_current_a:V/R', status: 'admitted', fact: false, kind: 'quantitative',
    solver: 'circuits_wasm', output: 'source_current_a', expression: 'V/R', scale: 1, form: 'product', factors: 2,
    unit: 'A', variables: ['V', 'R'],
    terms: [{ name: 'V', exp: 1 }, { name: 'R', exp: -1 }],
    range: { V: { min: 4, max: 12, unit: 'V' }, R: { min: 100, max: 200, unit: 'ohm' } }
  };
}
function py(code) {
  const ran = spawnSync('python3', ['-c', code], { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT, path.join(ROOT, '_mathlibs')].join(path.delimiter) }) });
  if (ran.status !== 0) throw new Error(ran.stderr || 'python');
  return JSON.parse(ran.stdout);
}
function register(C, expect) {
  C('R4308', 'a dream branch is ranked by measured drift and the explorer sees that measurement', () => {
    const found = B.search([law()]);
    const src = fs.readFileSync(path.join(ROOT, 'src/dream_branch.js'), 'utf8');
    expect(found.best && found.best.drift && typeof found.best.drift.eps_s === 'number' && found.best.recall > 0, JSON.stringify(found.best && found.best.drift));
    expect(found.explorer && found.explorer.ok === true && found.explorer.bounded >= 1, JSON.stringify(found.explorer));
    expect(found.scenes && found.scenes.explorer && found.scenes.explorer.ok === true, JSON.stringify(found.scenes && found.scenes.explorer));
    expect(src.includes('driftFunctional') && src.includes('rpmWeight') && !src.includes('applied ? 0.1 : 0.5') && !src.includes('applied ? 2 :'), 'dummy branch metrics are gone');
  });
  C('R4308', 'an Athena claim is admitted only after parse, placement, drift, and Gilligan', () => {
    const row = py(`
import json
from rmc_engine_v1.athena_gather import admit_documents
docs = [
  {"text": "A heron is a bird.", "publisher": "Open English WordNet", "source_id": "oewn", "counts": True, "asked": "What is a heron?"},
  {"text": "A heron is a bird.", "publisher": "NLM", "source_id": "nlm_mesh", "counts": True, "asked": "What is a heron?"}
]
print(json.dumps(admit_documents("heron", docs)))
`);
    const hit = row.find(c => c.text === 'A heron is a bird.');
    const src = fs.readFileSync(path.join(ROOT, 'engine/rmc_engine_v1/athena_gather.py'), 'utf8');
    expect(hit && hit.admitted === true && hit.gilligan === 'ATHENA-RESONANCE-PLACE' && hit.drift === 'clean' && hit.packet && hit.packet.Phi, JSON.stringify(hit));
    expect(!src.includes('_drift_clean') && !src.includes('GILLIGAN-STRUCTURE-OK') && src.includes('gate_claim'), 'gather uses the real gate');
  });
}
if (require.main === module) {
  const rows = [];
  const C = (cls, name, fn) => { try { fn(); rows.push({ cls, name, ok: true, why: '' }); } catch (e) { rows.push({ cls, name, ok: false, why: String(e && e.message || e) }); } };
  const expect = (ok, why) => { if (!ok) throw new Error(why || 'failed'); };
  register(C, expect);
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
module.exports = { register };
