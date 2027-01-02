/* 4.9.298: sandbox density is grounded, wading does not float, and prose uses a pronoun after the first mention. */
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
function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-27T08:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function register(C, expect) {
  C('R4305', 'a wading story does not float, and later lines use a pronoun', () => {
    const f = forge();
    const plan = B.eventPlan('stork', [{ text: 'large mostly white wading bird' }, { text: 'Storks wade through water.' }], f);
    const sim = { outcome: 'float', measurements: { fluid: 'water', patient: 'stork', rho_lo: 900, rho_hi: 940 }, problem: { fluid: 'water', patient: 'stork' } };
    const told = B.prose('stork', [], [sim], 'narrate', plan.sentences, f);
    expect(/waded/.test(told) && !/\bfloated\b/.test(told) && !/out of the water/.test(told) && !/was in the water/.test(told), told);
    expect(/\bIt\b/.test(told) || /\bit\b/.test(told), told);
    const simSrc = fs.readFileSync(path.join(ROOT, 'src/sim_device.js'), 'utf8');
    expect(!/lo: 200, hi: 800/.test(simSrc) && !/lo: 1100, hi: 1400/.test(simSrc) && simSrc.includes('neighbourDensity'), 'sandbox density is not a fixed interval');
  });
  C('R4305', 'what happens next adds a new consequence', () => {
    const f = forge();
    const plan = B.eventPlan('heron', [{ text: 'a long-necked wading bird' }, { text: 'Herons live near water.' }], f);
    const next = B.continueStory('heron', [{ text: 'Herons live near water.' }], f, []);
    expect(next.sentences.length > plan.sentences.length, JSON.stringify(next.sentences));
    const added = next.sentences.slice(plan.sentences.length).join(' ');
    expect(added && added !== plan.sentences.join(' '), added);
    const told = B.prose('heron', [], [], 'narrate', next.sentences, f);
    expect(/stood in the water/.test(told), told);
  });
  C('R4305', 'a grounded sandbox density still cannot reach memory, facts, or mechanisms', () => {
    WF.clear();
    M.clear();
    const atom = { taint: 'sandbox', imagined: true, fact: false, may_store_as_fact: false, text: 'The neighbour density of the stork is 900 to 940 kilograms per cubic meter.' };
    const fact = WF.upsert({ text: atom.text, taint: 'sandbox', atom: atom });
    expect(fact.ok === false && WF.rows().length === 0, JSON.stringify(fact));
    M.save({ mechanisms: [{ id: 'law-clean', status: 'admitted', fact: false, solver: 'buoyancy_ondevice', expression: 'rho' }] });
    M.save({ mechanisms: M.list().concat([atom]) });
    expect(!JSON.stringify(M.list()).includes('neighbour density'), JSON.stringify(M.list()));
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
