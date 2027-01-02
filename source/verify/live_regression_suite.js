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

T('a bottle push asks for the missing shape instead of a default size', () => {
  const p = plan('What happens if you push a bottle near the top?');
  expect(p.ok !== true && p.reason === 'property_missing', JSON.stringify({ ok: p.ok, reason: p.reason, missing: p.missing }));
});
T('a bare bottle push asks rather than using a default body', () => {
  const p = plan('What happens if you push a bottle?');
  expect(p.ok !== true && p.reason === 'property_missing', JSON.stringify({ ok: p.ok, reason: p.reason, missing: p.missing }));
});
T('a cylinder push asks for the missing shape instead of a default size', () => {
  const p = plan('What happens if you push a cylinder near the top?');
  expect(p.ok !== true && p.reason === 'property_missing', JSON.stringify({ ok: p.ok, reason: p.reason, missing: p.missing }));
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
T('a satellite orbit asks for the body parameters instead of an in-code table', () => {
  const p = plan('What happens if a satellite orbits Earth at 400 km?');
  expect(p.ok !== true && p.reason === 'unknown_body', JSON.stringify({ ok: p.ok, reason: p.reason, solver: p.solver }));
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
T('the phone ask path asks Zorland, the crate depth, and what happened to the crate', () => {
  const f = forge();
  const Senses = require(ROOT + '/src/senses.js');
  const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  expect(/answer_path === 'ask'/.test(app) && /admitted \|\| askedBack/.test(app), 'the page shows an ask reply that is not an admitted fact');
  const zorQ = 'What is the capital of Zorland?';
  const zorFrame = Q.compile(zorQ, f);
  const zorPayload = require(ROOT + '/src/rmc_core.js').withClauses({ question: zorQ, frame: zorFrame, live: true, memory: { phone: [], pools: [] } }, Q, f);
  const zor = runBundle('import json,sys\nfrom rmc_engine_v1.rmc_core import run\nprint(json.dumps(run(json.load(sys.stdin))))', JSON.stringify(zorPayload));
  expect(zor.answer_path === 'ask' && /What is Zorland/.test(zor.reply || '') && zor.product_reply !== true, JSON.stringify({ reply: zor.reply, path: zor.answer_path }));
  function phoneAsk(q) {
    const frame = Q.compile(q, f);
    const planned = runBundle('import json,sys\nfrom rmc_engine_v1.sim_device import plan\nrow=json.load(sys.stdin)\nprint(json.dumps(plan(row["q"], row["frame"])))', JSON.stringify({ q, frame }));
    const part = frame.conditional && frame.cond ? frame.cond : frame;
    const word = (part && part.karma && part.karma.head) || planned.body || '';
    const ask = { kind: 'sim', missing: planned.missing, word: word };
    return { planned, text: Senses.askText(ask, false), karma: part && part.karma && part.karma.text };
  }
  const crate = phoneAsk('What happens if I push a crate that is 0.5 meters tall and 0.3 meters wide at the top?');
  expect(crate.karma === 'a crate' && crate.text === 'What is the depth of the crate?', JSON.stringify(crate));
  const counter = phoneAsk('What if the crate had been half as tall?');
  expect(counter.planned.missing === 'scene' && counter.text === 'What happened to the crate?', JSON.stringify(counter));
});
T('a push point comes from the lexicon, and a cabinet mass is not invented', () => {
  const scene = runBundle('import json\nfrom rmc_engine_v1.sim_scene import scene_from_reading\nreading={"question":"push","kind":"push","verb":"push","patient":"crate","point":"top","surface":"table","props":{"shape":"box","height":0.5,"width":0.3,"depth":0.4,"mass":2,"mu":0.3},"part":{}}\nprint(json.dumps(scene_from_reading(reading)))');
  expect(scene.ok === true && scene.point && scene.point.fraction === 1 && scene.point.source === 'lexicon' && scene.gravity === 9.80665, JSON.stringify(scene.point || scene));
  const src = fs.readFileSync(path.join(ROOT, 'engine/rmc_engine_v1/sim_scene.py'), 'utf8') + fs.readFileSync(path.join(ROOT, 'engine/rmc_engine_v1/athena_props.py'), 'utf8');
  expect(src.indexOf('physical_defaults.json') < 0, 'answer path still names the defaults file');
  const mass = runBundle('import json\nfrom rmc_engine_v1.athena_props import resolve_objects\ndef side(sid):\n    return {"id": sid, "url": "https://"+sid+".example/x", "records": [{"title":"cabinet","objectType":"cabinet","materials":["oak"],"dimensions":[{"dimension":"Height","value":100,"unit":"cm","part":""},{"dimension":"Width","value":80,"unit":"cm","part":""},{"dimension":"Depth","value":40,"unit":"cm","part":""}]}]}\nout = resolve_objects("cabinet", [side("vam"), side("cleveland")], "cabinet", True)\nprint(json.dumps({"mass": [r.get("property") for r in out.get("ok") or [] if r.get("property")=="mass"], "held": (out.get("held") or [{}])[0].get("property")}))');
  expect(mass.mass.length === 0 && mass.held === 'mass', JSON.stringify(mass));
});
T('shared packs are pulled only after the extended lexicon can parse them', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  const boot = app.slice(app.indexOf("loadTier('lexicon'"));
  const ext = boot.indexOf("loadTier('lexicon-ext'");
  const pro = boot.indexOf("loadTier('lexicon-pro'");
  const packs = boot.indexOf('ensureConfirmedShared()');
  expect(ext >= 0 && pro > ext && packs > pro, 'packs pulled before the lexicon can parse heron rows');
  expect(/!sharedReady/.test(app), 'Ask can run before the shared packs finish');
  const core = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, clock: () => '2026-11-26T00:00:00Z' });
  const early = core.pullHostedSharedPack(fs.readFileSync(path.join(ROOT, 'packs/confirmed_shared/h.json'), 'utf8'));
  expect(!((early.view && early.view.admitted) || []).some(r => /heron/i.test(r.text || '')), 'core lexicon unexpectedly kept a heron row');
  const full = forge();
  const late = full.pullHostedSharedPack(fs.readFileSync(path.join(ROOT, 'packs/confirmed_shared/h.json'), 'utf8'));
  expect(((late.view && late.view.admitted) || []).some(r => /herons are long-legged wading birds/i.test(r.text || '')), 'extended lexicon dropped the heron row');
});
T('a stored crate measurement answers when that scene was measured', () => {
  const store = {};
  const saved = { self: global.self, window: global.window, localStorage: global.localStorage, KSimDevice: global.KSimDevice };
  global.self = global;
  global.window = global;
  global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); } };
  delete require.cache[require.resolve(ROOT + '/src/sim_device.js')];
  require(ROOT + '/src/sim_device.js');
  const device = global.KSimDevice;
  expect(device.sceneWhen('When did I push the crate?') === '', 'a missing scene answered');
  device.writeScene('push the crate', { body: { noun: 'crate' } });
  const said = device.sceneWhen('When did I push the crate?');
  expect(/^The crate scene was measured at \d{4}-\d{2}-\d{2}T/.test(said), said);
  expect(device.sceneWhen('When did I push the bottle?') === '', 'a different noun used the crate time');
  global.self = saved.self; global.window = saved.window; global.localStorage = saved.localStorage; global.KSimDevice = saved.KSimDevice;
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
