/* 4.9.310: clause splits and simulator plans read words, and a sense is chosen by resonance. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const tests = [];
const T = (name, fn) => tests.push({ name, fn });
const expect = (c, why) => { if (!c) throw new Error(why || 'expectation failed'); };
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const Q = require(ROOT + '/src/qframe.js');
const Fit = require(ROOT + '/src/clause_fit.js');
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');

function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-26T00:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}

T('a concessive sentence splits by its words, the same on the phone and in the engine', () => {
  const sentence = 'Even though violet is scattered more than blue, the sky looks blue to us because our eyes are more sensitive to blue light.';
  const js = Q.splitClauses(sentence);
  const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT].join(path.delimiter) });
  const proc = cp.spawnSync('python3', ['-c', 'import json,sys\nfrom rmc_engine_v1.clause_split import split_clauses\nprint(json.dumps(split_clauses(sys.argv[1])))', sentence], { env, encoding: 'utf8' });
  expect(proc.status === 0, proc.stderr || 'python');
  const py = JSON.parse(proc.stdout);
  expect(JSON.stringify(js) === JSON.stringify(py), JSON.stringify({ js, py }));
  expect(js.map(p => p.link).join(',') === 'concessive,main,hetu', JSON.stringify(js));
  expect(!/\bre\./.test(read('engine/rmc_engine_v1/clause_split.py')) && !/match\(r\.re\)/.test(read('src/qframe.js')), 'the split reads words');
});

T('a simulator plan reads the frame, and a fused kilo token stays a resistance', () => {
  const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT, path.join(ROOT, '_mathlibs')].join(path.delimiter) });
  const proc = cp.spawnSync('python3', ['-c', 'import json\nfrom rmc_engine_v1.sim_device import plan\np=plan("What happens if you put 10 volts across a 1k and 1k voltage divider?")\nprint(json.dumps({"ok": p.get("ok"), "topology": p.get("topology"), "V": p.get("V")}))'], { env, encoding: 'utf8' });
  expect(proc.status === 0, proc.stderr || 'python');
  const row = JSON.parse(proc.stdout);
  expect(row.ok === true && row.topology === 'divider' && row.V === 10, JSON.stringify(row));
  expect(!/\bre\./.test(read('engine/rmc_engine_v1/sim_device.py')) && !/\bre\./.test(read('engine/rmc_engine_v1/sim_karaka.py')), 'the plan reads the frame');
});

T('a copula sense is chosen by resonance with the clause', () => {
  const f = forge();
  const kept = Fit.judge('snipe', 'A snipe is a game bird.', f, null);
  expect(kept.keep === true && kept.relation === 'be', JSON.stringify(kept));
  expect(/senseScore/.test(read('src/clause_fit.js')) && /ResonanceLexicon/.test(read('src/clause_fit.js')), 'sense choice uses resonance');
  expect(read('VERSION').trim() === '4.9.310', 'VERSION');
});

if (require.main === module) {
  const rows = [];
  for (const t of tests) {
    try { t.fn(); rows.push({ cls: 'R4313', name: t.name, ok: true, why: '' }); }
    catch (e) { rows.push({ cls: 'R4313', name: t.name, ok: false, why: String(e && e.message || e) }); }
  }
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
