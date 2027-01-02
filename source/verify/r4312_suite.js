/* 4.9.312: a mechanism receipt is phase-placed and weighed by its gate, and a story keeps its pronoun. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const tests = [];
const T = (name, fn) => tests.push({ name, fn });
const expect = (c, why) => { if (!c) throw new Error(why || 'expectation failed'); };
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const Q = require(ROOT + '/src/qframe.js');
const B = require(ROOT + '/src/dream_branch.js');
const Gate = require(ROOT + '/src/learned_gate.js');

function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-26T00:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function ask(q, memory) {
  const f = forge();
  const payload = { question: q, frame: Q.compile(q, f), live: true, memory };
  const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT, path.join(ROOT, '_mathlibs')].join(path.delimiter) });
  const proc = cp.spawnSync('python3', ['-m', 'rmc_engine_v1.rmc_core'], { cwd: path.join(ROOT, 'engine'), input: JSON.stringify(payload), env, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  expect(proc.status === 0, (proc.stderr || '').slice(-400));
  return JSON.parse(proc.stdout);
}

T('a gated mechanism receipt clears coherence without lowering the gate', () => {
  const q = 'What happens if you push a cylinder?';
  const scene = { action: 'push', body: { noun: 'cylinder', shape: 'cylinder', height: 0.3, radius: 0.045, mass: 0.5 }, surface: { name: 'table', mu: 0.35 }, point: { fraction: 0.9 }, gravity: 9.80665 };
  const law = { id: 'law1', status: 'admitted', fact: false, expression: '(fraction*height*mu)/radius', variables: ['fraction', 'height', 'mu', 'radius'], range: { fraction: { min: 0.2, max: 0.9 }, height: { min: 0.2, max: 0.4 }, mu: { min: 0.2, max: 0.5 }, radius: { min: 0.03, max: 0.06 } }, threshold: 1, above: 'topple', below: 'slide', gate: { ok: true }, causes: { topple: { predicate: 'exceed', args: ['the torque about the edge', 'the restoring torque'], polarity: 'pos' } }, assumptions: ['a', 'b', 'c', 'd'], solver: 'mujoco_wasm' };
  const row = ask(q, { mechanisms: [law], simulation: [{ id: 'sim-test', text: 'The cylinder slides.', sim: { sha256: 'a'.repeat(64), effect_text: 'The cylinder slides.', outcome: 'slide', solver: 'mujoco_wasm', scene, problem: { solver: 'mujoco_wasm', scene, family: 'mechanics', question: q } } }] });
  const measure = row.world_model_measure || {};
  const premise = (measure.premises || [])[0] || {};
  const parts = measure.weakest_components || {};
  expect(row.product_reply === true && /topples/.test(row.reply || ''), JSON.stringify({ reply: row.reply, C: row.coherence }));
  expect(row.coherence >= 0.87 && row.echo && row.echo.score === 1, JSON.stringify({ C: row.coherence, echo: row.echo && row.echo.score }));
  expect(premise.retrieval_weight === 1 && premise.retrieval_weight_basis === 'derive.gate.S·C' && premise.phase_tags && premise.phase_tags.length, JSON.stringify(premise));
  expect(parts.memory_fit > 0.8 && parts.source_confidence > 0.8, JSON.stringify(parts));
  expect(row.world_model.derive.survivor.mechanism && row.world_model.derive.survivor.mechanism.outcome === 'topple', JSON.stringify(row.world_model.derive.survivor.mechanism));
});

T('a circuit receipt with no scene uses the admitted V/R law', () => {
  const q = 'What happens if you put 7 volts across a 160 ohm resistor?';
  const law = { id: 'q1', status: 'admitted', fact: false, kind: 'quantitative', solver: 'circuits_wasm', output: 'source_current_a', expression: 'V/R', scale: 1, form: 'scale', terms: [{ name: 'V', exp: 1 }, { name: 'R', exp: -1 }], variables: ['V', 'R'], range: { V: { min: 4, max: 12 }, R: { min: 100, max: 330 } }, gate: { ok: true }, unit: 'A' };
  const row = ask(q, { mechanisms: [law], simulation: [{ id: 'sim-ohm', text: 'The current is 10 milliamps through 160 ohms.', sim: { sha256: 'b'.repeat(64), effect_text: 'The current is 10 milliamps through 160 ohms.', outcome: 'solve', solver: 'circuits_wasm', problem: { solver: 'circuits_wasm', topology: 'single', V: 7, R: 160, question: q, family: 'circuits' } } }] });
  const mech = row.world_model.derive.survivor && row.world_model.derive.survivor.mechanism;
  expect(row.product_reply === true && /43\.75 milliamps/.test(row.reply || ''), JSON.stringify({ reply: row.reply, C: row.coherence }));
  expect(mech && Math.abs(mech.value - 7 / 160) < 1e-9 && row.coherence >= 0.87, JSON.stringify(mech));
});

T('a scene plan keeps later mentions as pronouns and more than one event', () => {
  const f = forge();
  const clauses = [
    { text: 'A redshank lives on the coast.', open: true },
    { text: 'A redshank nests in wetlands.', open: true },
    { text: 'A redshank winters in Ireland.', open: true },
    { text: 'A redshank feeds on insects.', open: true }
  ];
  const plan = B.scenePlan('redshank', clauses, f, B.framesOf('redshank', clauses, f));
  expect(plan.sentences.length >= 3, JSON.stringify(plan.sentences));
  expect(/^The redshank\b/.test(plan.sentences[0]) && plan.sentences.slice(1).every(line => /^It\b/.test(line)), JSON.stringify(plan.sentences));
});

T('a learned row is admitted only through the RSOC and MEA gate', () => {
  const ok = Gate.admit({ id: 'law-clean', expression: 'V/R' }, { support: true, counterexample: false });
  const held = Gate.admit({ id: 'law-held', expression: 'V/R' }, { support: false, counterexample: false });
  expect(ok.ok === true && ok.packet && ok.rsoc && ok.rsoc.selected === 'admit' && ok.mea && ok.mea.hard_gate_passed === true && ok.fact === false, JSON.stringify({ ok: ok.ok, selected: ok.rsoc && ok.rsoc.selected }));
  expect(held.ok === false, JSON.stringify(held));
  expect(read('VERSION').trim() === '4.9.312', 'VERSION');
});

if (require.main === module) {
  const rows = [];
  for (const t of tests) {
    try { t.fn(); rows.push({ cls: 'R4312', name: t.name, ok: true, why: '' }); }
    catch (e) { rows.push({ cls: 'R4312', name: t.name, ok: false, why: String(e && e.message || e) }); }
  }
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
