/* 4.9.295: a story is a scored sandbox branch, and an imagined density stays tainted. */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const B = require(ROOT + '/src/dream_branch.js');
const WF = require(ROOT + '/src/world_facts.js');
const M = require(ROOT + '/src/mechanisms.js');
const Q = require(ROOT + '/src/qframe.js');
function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-27T08:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function register(C, expect) {
  C('R4303', 'a narrated branch is several linked sentences from gathered facts', () => {
    const f = forge();
    const plan = B.eventPlan('loon', [{ text: 'fish-eating diving bird having webbed feet' }, { text: 'Common loons live on lakes.' }, { text: 'Common loons eat a variety of animal prey including fish.' }], f);
    const text = plan.sentences.join(' ');
    expect(plan.sentences.length >= 4 && /was on the lake/.test(text) && /dived/.test(text) && /ate a fish/.test(text) && !/\b(idler|imagined|branch|template)\b/i.test(text), text);
    expect(Array.isArray(plan.paragraphs) && plan.paragraphs.length >= 2, JSON.stringify(plan.paragraphs));
    const told = B.prose('loon', [], [], 'narrate', plan.sentences);
    expect(/\n\n/.test(told) && /dived/.test(told) && /ate a fish/.test(told), told);
    const next = B.continueStory('loon', [{ text: 'Common loons live on lakes.' }], f);
    expect(next.sentences.length >= plan.sentences.length, JSON.stringify(next.sentences));
    const frame = Q.compile('What happens next?', f);
    expect(frame.continuation === true && frame.expressive === 'prose', JSON.stringify(frame));
  });
  C('R4303', 'an imagined sandbox density cannot reach memory, facts, or mechanisms', () => {
    WF.clear();
    M.clear();
    const atom = { taint: 'sandbox', imagined: true, fact: false, may_store_as_fact: false, text: 'The imagined density of the auk is 200 to 800 kilograms per cubic meter.' };
    const fact = WF.upsert({ text: atom.text, taint: 'sandbox', atom: atom });
    expect(fact.ok === false && WF.rows().length === 0, JSON.stringify(fact));
    M.save({ mechanisms: [{ id: 'law-clean', status: 'admitted', fact: false, solver: 'buoyancy_ondevice', expression: 'rho' }] });
    M.save({ mechanisms: M.list().concat([atom]) });
    expect(!JSON.stringify(M.list()).includes('imagined density'), JSON.stringify(M.list()));
    const sim = fs.readFileSync(path.join(ROOT, 'src/sim_device.js'), 'utf8');
    expect(sim.includes("taint: 'sandbox'") && sim.includes('may_store_as_fact: false') && sim.includes('creative_act'), 'creative density stays in the sandbox');
    WF.clear();
    M.clear();
  });
}
module.exports = register;
if (require.main === module) {
  const results = [];
  register((cls, name, fn) => { let ok = false, why = ''; try { fn(); ok = true; } catch (e) { why = String(e.message || e).slice(0, 900); } results.push({ cls, name, ok, why }); }, (c, m) => { if (!c) throw new Error(m || 'fail'); });
  console.log(JSON.stringify(results, null, 1));
  if (results.some(r => !r.ok)) process.exit(1);
}
