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
const Q = require(ROOT + '/src/qframe.js');

function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-26T00:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
const BUNDLE = path.join(ROOT, 'data/py/rmc_engine_bundle.json');
const ENGINE = path.join(ROOT, 'engine/rmc_engine_v1');
let unpacked = null;
function phoneEngine() {
  if (unpacked) return unpacked;
  const files = JSON.parse(fs.readFileSync(BUNDLE, 'utf8')).files || {};
  unpacked = fs.mkdtempSync(path.join(require('os').tmpdir(), 'forge-phone-bundle-'));
  for (const rel of Object.keys(files)) {
    const dest = path.join(unpacked, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[rel]);
  }
  return unpacked;
}
function runBundle(script, input) {
  const root = phoneEngine();
  const out = cp.spawnSync('python3', ['-c', script], {
    cwd: ROOT,
    input: input || '',
    encoding: 'utf8',
    timeout: 30000,
    env: Object.assign({}, process.env, { PYTHONPATH: root + path.delimiter + ROOT, PYTHONDONTWRITEBYTECODE: '1' })
  });
  expect(out.status === 0, (out.stderr || '').slice(-400));
  return JSON.parse(out.stdout);
}
function plan(question) {
  const frame = Q.compile(question, forge());
  return runBundle('import json,sys\nfrom rmc_engine_v1.sim_device import plan\npayload = json.load(sys.stdin)\nprint(json.dumps(plan(payload["question"], payload["frame"])))', JSON.stringify({ question, frame }));
}
function sourceFiles(dir, prefix) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix + '/' + name;
    if (fs.statSync(full).isDirectory()) {
      if (name !== '__pycache__') out.push.apply(out, sourceFiles(full, rel));
    } else if (/\.(py|json|jsonl)$/.test(name)) out.push(rel);
  }
  return out;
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
T('a wooden block in water holds until two publishers admit the densities', () => {
  const p = plan('What happens if I place a wooden block in water?');
  expect(p.ok !== true && (p.reason === 'unknown_fluid' || p.missing === 'density'), JSON.stringify({ ok: p.ok, reason: p.reason, missing: p.missing }));
});
T('a satellite orbit plans the astronomy solver', () => {
  const p = plan('What happens if a satellite orbits Earth at 400 km?');
  expect(p.ok === true && p.solver === 'astronomy_ondevice', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
});
T('the phone Python bundle is the engine the page loads, and it matches source', () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE, 'utf8')).files || {};
  const stale = [];
  for (const rel of sourceFiles(ENGINE, 'rmc_engine_v1')) {
    const disk = fs.readFileSync(path.join(ROOT, 'engine', rel), 'utf8');
    if (bundle[rel] !== disk) stale.push(rel);
  }
  expect(stale.length === 0, 'bundle out of date: ' + stale.slice(0, 8).join(', '));
  const sri = 'sha384-' + require('crypto').createHash('sha384').update(fs.readFileSync(BUNDLE)).digest('base64');
  expect(fs.readFileSync(path.join(ROOT, 'src/rmc_client.js'), 'utf8').indexOf(sri) >= 0, sri);
  const loaded = runBundle('import rmc_engine_v1.sim_device as S, inspect, json\nprint(json.dumps({"file": inspect.getfile(S)}))');
  expect(String(loaded.file || '').indexOf(phoneEngine()) === 0, loaded.file);
});
T('a planned story speaks even when no clause was admitted', () => {
  const row = runBundle('import json\nfrom rmc_engine_v1.creative import compose\nframe={"speech_act":"narrate","adj":[{"np":{"head":"godwit"}}]}\nprint(json.dumps(compose("Tell me a story about a godwit", frame, {"creative_act":"narrate","creative_events":["The godwit frequented tidal shorelines.","It migrated south in winter."]})))');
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
