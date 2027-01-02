/* 4.9.310: held-out gaps are filled from the parse, the clock, handbook density, and an ask. */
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
const CORE = require(ROOT + '/src/rmc_core.js');

function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-26T00:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function ask(q) {
  const f = forge();
  const frame = Q.compile(q, f);
  const payload = CORE.withClauses({ question: q, frame, live: true, memory: { phone: [], pools: [] } }, Q, f);
  const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT, path.join(ROOT, '_mathlibs')].join(path.delimiter) });
  const proc = cp.spawnSync('python3', ['-m', 'rmc_engine_v1.rmc_core'], { cwd: path.join(ROOT, 'engine'), input: JSON.stringify(payload), env, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  expect(proc.status === 0, (proc.stderr || '').slice(-400));
  return { frame, row: JSON.parse(proc.stdout) };
}

T('a how-old question about Forge speaks the years from the clock and the creation date', () => {
  const { frame, row } = ask('How old are you?');
  expect(frame.parsed && frame.degree === 'old' && frame.kartr && frame.kartr.kernel, JSON.stringify(frame));
  expect(row.product_reply === true && /years old/.test(row.reply || '') && /computer program/.test(row.reply || ''), JSON.stringify({ reply: row.reply, echo: row.echo && row.echo.score }));
});
T('a how-tall question about Forge does not invent a height', () => {
  const { row } = ask('How tall are you?');
  expect(row.product_reply !== true && !/years old/.test(row.reply || ''), JSON.stringify(row.reply));
});
T('a density from the handbook table is not used, and a missing density asks', () => {
  const env = Object.assign({}, process.env, { PYTHONPATH: path.join(ROOT, 'engine') });
  const proc = cp.spawnSync('python3', ['-c', 'import json\nfrom rmc_engine_v1.sim_device import plan\np=plan("What happens if I drop a cork in water?")\nprint(json.dumps({"ok":p.get("ok"),"reason":p.get("reason"),"missing":p.get("missing")}))'], { cwd: ROOT, env, encoding: 'utf8' });
  expect(proc.status === 0, proc.stderr);
  const out = JSON.parse(proc.stdout);
  expect(out.ok !== true && (out.reason === 'unknown_fluid' || out.missing === 'density'), JSON.stringify(out));
  const asked = ask('What happens if I drop a cork in water?');
  expect(/density/.test(asked.row.reply || ''), JSON.stringify(asked.row.reply));
});
T('self-age is measured from the first recorded commit, not a fixed date string', () => {
  expect(!/2026-10-11/.test(read('src/selfmodel.js')), 'fixed creation string');
  const { row } = ask('How old are you?');
  expect(row.product_reply === true && /years old/.test(row.reply || ''), JSON.stringify(row.reply));
});
T('a missing depth is asked, and a scale with no prior scene asks what happened', () => {
  const depth = ask('What happens if I push a crate that is 0.5 meters tall and 0.3 meters wide at the top?');
  expect(/depth of the crate/.test(depth.row.reply || ''), JSON.stringify(depth.row.reply));
  const prior = ask('What if the vase had been half as tall?');
  expect(/What happened to the vase/.test(prior.row.reply || ''), JSON.stringify(prior.row.reply));
});
T('an unknown name is asked rather than held in silence', () => {
  const { frame, row } = ask('What is the capital of Nareth?');
  expect((frame.unknown_names || []).indexOf('Nareth') >= 0, JSON.stringify(frame.unknown_names));
  expect(row.answer_path === 'ask' && /What is Nareth/.test(row.reply || ''), JSON.stringify({ reply: row.reply, path: row.answer_path }));
  expect(read('VERSION').trim() === '4.9.310', 'VERSION');
});

if (require.main === module) {
  const rows = [];
  for (const t of tests) {
    try { t.fn(); rows.push({ cls: 'R4314', name: t.name, ok: true, why: '' }); }
    catch (e) { rows.push({ cls: 'R4314', name: t.name, ok: false, why: String(e && e.message || e) }); }
  }
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
