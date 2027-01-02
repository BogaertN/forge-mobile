/* 4.9.308: a short plural definition covers its clause, and a quarantined unsourced definition is an Athena gap. */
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
function ask(q, memory) {
  const f = forge();
  const frame = Q.compile(q, f);
  const payload = CORE.withClauses({ question: q, frame, live: true, memory }, Q, f);
  const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(ROOT, 'engine'), ROOT, path.join(ROOT, '_mathlibs')].join(path.delimiter) });
  const proc = cp.spawnSync('python3', ['-m', 'rmc_engine_v1.rmc_core'], { cwd: path.join(ROOT, 'engine'), input: JSON.stringify(payload), env, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  expect(proc.status === 0, (proc.stderr || '').slice(-400));
  return JSON.parse(proc.stdout);
}
function pack(text, extra) {
  const f = forge();
  const sentence = /[.!?]$/.test(text) ? text : text + '.';
  return Object.assign({ id: 'pack', text: sentence, clause: Q.clause(sentence, f), tier: 'confirmed_shared' }, extra || {});
}

T('a sourced plural definition speaks after the clause covers the short plural', () => {
  const row = ask('What is an ant?', { pools: [{ name: 'confirmed_shared', into: 'hosted', rows: [pack('Ants are insects', { source_url: 'https://example.test/ant' })] }] });
  expect(row.product_reply === true && /insects/i.test(row.reply || ''), JSON.stringify({ reply: row.reply, echo: row.echo && row.echo.score }));
  expect(row.echo && row.echo.score >= 0.85 && row.echo.pass === true, JSON.stringify(row.echo));
});

T('an unsourced defining pack row stays quarantined and becomes a definition gap', () => {
  const row = ask('What is a heron?', { pools: [{ name: 'confirmed_shared', into: 'hosted', rows: [pack('Herons are long-legged wading birds')] }] });
  expect(row.product_reply !== true, 'unsourced pack must not speak');
  expect(row.definition_gap && row.definition_gap.reason === 'unsourced_shared' && row.definition_gap.subject === 'heron', JSON.stringify(row.definition_gap));
});

T('two agreeing publishers admit a definition and one publisher does not', () => {
  const out = cp.spawnSync('python3', ['-c', `
import json, sys
sys.path[:0] = ["engine", "."]
from rmc_engine_v1.athena_gather import admit_documents
docs = json.load(sys.stdin)
print(json.dumps(admit_documents("heron", docs)))
`], { cwd: ROOT, input: JSON.stringify([
    { text: 'A heron is a bird.', publisher: 'Wikimedia', source_id: 'wikipedia', lineage: 'wikimedia', counts: false, url: 'https://en.wikipedia.org/wiki/Heron', asked: 'What is a heron?' },
    { text: 'A heron is a bird.', publisher: 'Open English WordNet', source_id: 'oewn', lineage: 'oewn', counts: true, url: 'https://wordnet.princeton.edu/', asked: 'What is a heron?' }
  ]), encoding: 'utf8' });
  expect(out.status === 0, out.stderr.slice(-300));
  const rows = JSON.parse(out.stdout);
  const hit = rows.find(r => r.admitted);
  expect(hit && hit.source_count >= 2 && hit.source_url === 'https://wordnet.princeton.edu/', JSON.stringify(rows));
  const one = cp.spawnSync('python3', ['-c', `
import json, sys
sys.path[:0] = ["engine", "."]
from rmc_engine_v1.athena_gather import admit_documents
print(json.dumps(admit_documents("heron", json.load(sys.stdin))))
`], { cwd: ROOT, input: JSON.stringify([
    { text: 'A heron is a bird.', publisher: 'Wikimedia', source_id: 'wikipedia', lineage: 'wikimedia', counts: false, url: 'https://en.wikipedia.org/wiki/Heron', asked: 'What is a heron?' }
  ]), encoding: 'utf8' });
  const single = JSON.parse(one.stdout);
  expect(single.every(r => r.admitted !== true), JSON.stringify(single));
});

T('a sourced admitted definition speaks while the unsourced pack row stays out', () => {
  const f = forge();
  const sourced = 'A heron is a bird.';
  const row = ask('What is a heron?', {
    hosted: [{ id: 'athena-def-0', text: sourced, clause: Q.clause(sourced, f), tier: 'confirmed_shared', source_url: 'https://wordnet.princeton.edu/' }],
    pools: [{ name: 'confirmed_shared', into: 'hosted', rows: [pack('Herons are long-legged wading birds')] }]
  });
  expect(row.product_reply === true && row.reply === 'A heron is a bird.', JSON.stringify({ reply: row.reply, echo: row.echo && row.echo.score, C: row.coherence }));
  expect(row.echo && row.echo.score >= 0.85 && row.coherence >= 0.87, JSON.stringify({ echo: row.echo && row.echo.score, C: row.coherence }));
});

T('a non-copula pack sentence is not treated as a definition gap', () => {
  const row = ask('What is an ambassador?', { pools: [{ name: 'confirmed_shared', into: 'hosted', rows: [pack('An ambassador represents a country abroad')] }] });
  expect(row.product_reply !== true && !row.definition_gap, JSON.stringify({ reply: row.reply, gap: row.definition_gap, echo: row.echo && row.echo.score }));
});

T('the ask path fetches a definition gap and keeps only a two-publisher clause', () => {
  const app = read('src/app.js');
  const sim = read('src/sim_device.js');
  expect(/definition_gap/.test(app) && /gatherDefinition/.test(app) && /c\.admitted === true && c\.fact === true/.test(app), 'ask re-runs from an admitted gather clause');
  expect(/function gatherDefinition/.test(sim) && /Open English WordNet/.test(sim), 'definition gather uses the open fan-out and WordNet');
  expect(read('VERSION').trim() === '4.9.308', 'VERSION');
});

if (require.main === module) {
  const rows = [];
  for (const t of tests) {
    try { t.fn(); rows.push({ cls: 'R4311', name: t.name, ok: true, why: '' }); }
    catch (e) { rows.push({ cls: 'R4311', name: t.name, ok: false, why: String(e && e.message || e) }); }
  }
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
