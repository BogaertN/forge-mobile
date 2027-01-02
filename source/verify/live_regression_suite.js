/* Pre-merge regression: the live bottle, cylinder, both resistor wordings, buoyancy, orbit, and a godwit story. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const tests = [];
const T = (name, fn) => tests.push({ name, fn });
const expect = (c, why) => { if (!c) throw new Error(why || 'expectation failed'); };
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const B = require(ROOT + '/src/dream_branch.js');

function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-26T00:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function plan(question) {
  const out = cp.spawnSync('python3', ['-c', 'import json,sys\nsys.path[:0]=["engine","."]\nfrom rmc_engine_v1.sim_device import plan\nprint(json.dumps(plan(sys.stdin.read())))'], {
    cwd: ROOT, input: question, encoding: 'utf8', timeout: 30000
  });
  expect(out.status === 0, (out.stderr || '').slice(-300));
  return JSON.parse(out.stdout);
}

T('a bottle push near the top plans a MuJoCo scene', () => {
  const p = plan('What happens if you push a bottle near the top?');
  expect(p.ok === true && p.solver === 'mujoco_wasm', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
});
T('a bare bottle push is decided by the tip law', () => {
  const p = plan('What happens if you push a bottle?');
  const outcomes = (((p.scene || {}).tip_law || {}).outcomes) || [];
  expect(p.ok === true && p.solver === 'statics_ondevice' && outcomes.indexOf('slide') >= 0 && outcomes.indexOf('topple') >= 0, JSON.stringify({ ok: p.ok, solver: p.solver, outcomes }));
});
T('a cylinder push near the top plans a MuJoCo scene', () => {
  const p = plan('What happens if you push a cylinder near the top?');
  expect(p.ok === true && p.solver === 'mujoco_wasm', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
});
T('both resistor wordings plan the same circuit solver', () => {
  const applied = plan('What happens if 7 volts is applied across a 160 ohm resistor?');
  const current = plan('What is the current through a 160 ohm resistor at 7 volts?');
  expect(applied.ok === true && applied.solver === 'circuits_wasm', JSON.stringify(applied));
  expect(current.ok === true && current.solver === 'circuits_wasm', JSON.stringify({ ok: current.ok, reason: current.reason, solver: current.solver }));
});
T('a wooden block in water plans the buoyancy solver', () => {
  const p = plan('What happens if I place a wooden block in water?');
  expect(p.ok === true && p.solver === 'buoyancy_ondevice', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
});
T('a satellite orbit plans the astronomy solver', () => {
  const p = plan('What happens if a satellite orbits Earth at 400 km?');
  expect(p.ok === true && p.solver === 'astronomy_ondevice', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
});
T('the phone Python bundle carries this engine', () => {
  const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/py/rmc_engine_bundle.json'), 'utf8')).files;
  for (const file of ['sim_device.py', 'sim_karaka.py', 'sim_scene.py', 'athena_gate.py', 'source_trust.py']) {
    expect(bundle['rmc_engine_v1/' + file] === fs.readFileSync(path.join(ROOT, 'engine/rmc_engine_v1/' + file), 'utf8'), file);
  }
  const sri = 'sha384-' + require('crypto').createHash('sha384').update(fs.readFileSync(path.join(ROOT, 'data/py/rmc_engine_bundle.json'))).digest('base64');
  expect(fs.readFileSync(path.join(ROOT, 'src/rmc_client.js'), 'utf8').indexOf(sri) >= 0, sri);
});
T('a planned story speaks even when no clause was admitted', () => {
  const out = cp.spawnSync('python3', ['-c', 'import json,sys\nsys.path[:0]=["engine","."]\nfrom rmc_engine_v1.creative import compose\nframe={"speech_act":"narrate","adj":[{"np":{"head":"godwit"}}]}\nprint(json.dumps(compose("Tell me a story about a godwit", frame, {"creative_act":"narrate","creative_events":["The godwit frequented tidal shorelines.","It migrated south in winter."]})))'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000
  });
  expect(out.status === 0, (out.stderr || '').slice(-300));
  const row = JSON.parse(out.stdout);
  expect(row && /frequented tidal shorelines/.test(row.text || '') && !/do not have a fact/.test(row.text || ''), JSON.stringify(row && (row.text || row)));
});
T('a godwit story keeps more than one parsed event', () => {
  const f = forge();
  const lines = [
    { text: 'They frequent tidal shorelines.', open: true },
    { text: 'They migrate south in winter.', open: true }
  ];
  const frames = B.framesOf('godwit', lines, f);
  const planStory = B.scenePlan('godwit', lines, f, frames);
  expect((planStory.sentences || []).length >= 2, JSON.stringify(planStory.sentences || frames));
});

if (require.main === module) {
  const rows = [];
  for (const t of tests) {
    try { t.fn(); rows.push({ cls: 'LIVE', name: t.name, ok: true, why: '' }); }
    catch (e) { rows.push({ cls: 'LIVE', name: t.name, ok: false, why: String(e && e.message || e) }); }
  }
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
