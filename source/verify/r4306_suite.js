/* 4.9.300: a creative scene is built from gathered karaka frames, and a continuation takes the next unused frame. */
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
  C('R4306', 'gathered sentences become karaka frames and a three-paragraph scene', () => {
    const f = forge();
    const clauses = [
      { text: 'Storks live in wetlands and marshes.', single_source: true, fact: false },
      { text: 'Storks feed on fish, frogs and insects.', single_source: true, fact: false },
      { text: 'Storks nest in trees during spring.', single_source: true, fact: false },
      { text: 'Foxes and eagles prey on young storks.', single_source: true, fact: false },
      { text: 'The white stork migrates to Africa in winter.', single_source: true, fact: false },
      { text: 'Storks dwell in marshes.', single_source: true, fact: false },
      { text: 'Storks eat frogs.', single_source: true, fact: false },
      { text: 'Storks breed during spring.', single_source: true, fact: false },
      { text: 'Storks wade through water.', single_source: true, fact: false }
    ];
    const frames = B.framesOf('stork', clauses, f);
    expect(frames.length >= 4 && frames.every(frame => frame.action && frame.imagery === true && frame.fact === false), JSON.stringify(frames));
    expect(frames.some(frame => frame.kind === 'habitat' && frame.location) && frames.some(frame => frame.kind === 'diet' && frame.patient), JSON.stringify(frames));
    const plan = B.scenePlan('stork', clauses, f, frames);
    const told = B.prose('stork', [], [], 'narrate', plan.sentences, f);
    expect(plan.sentences.length >= 3 && Array.isArray(plan.paragraphs) && plan.paragraphs.length >= 3, JSON.stringify(plan));
    expect(/\n\n/.test(told) && /stork/i.test(told) && (/fed on fish/.test(told) || /ate frogs/.test(told) || /preyed on the stork/.test(told)) && !/fed a fish on the fish/.test(told) && !/fed on the insect/.test(told) && !/\b(imagined|template|skeleton|branch)\b/i.test(told), told);
    const next = B.continueStory('stork', clauses, f, []);
    expect(next.sentences.length > plan.sentences.length, JSON.stringify(next.sentences));
    expect(/preyed on the stork/.test(B.prose('stork', [], [], 'narrate', next.sentences, f)), JSON.stringify(next.sentences));
    const alias = B.aliasOf('lapwing', ["In Europe's Anglophone countries, lapwing refers specifically to the northern lapwing, the only member of this group."], f);
    expect(alias.toLowerCase() === 'northern lapwing', alias);
    const sim = fs.readFileSync(path.join(ROOT, 'src/sim_device.js'), 'utf8');
    expect(sim.includes('traitSentences') && sim.includes('sectionWanted') && sim.includes('aliasOf') && sim.includes('wikidataAlias') && !sim.includes('refers specifically') && !sim.includes('exintro=1'), 'creative gather reads full article sections and follows a structural alias');
  });
  C('R4306', 'a single-source scene frame cannot reach memory, facts, or mechanisms', () => {
    WF.clear();
    M.clear();
    const atom = { taint: 'sandbox', imagined: true, fact: false, may_store_as_fact: false, text: 'The stork lived in the marsh.' };
    const fact = WF.upsert({ text: atom.text, taint: 'sandbox', atom: atom });
    expect(fact.ok === false && WF.rows().length === 0, JSON.stringify(fact));
    M.save({ mechanisms: [{ id: 'law-clean', status: 'admitted', fact: false, solver: 'buoyancy_ondevice', expression: 'rho' }] });
    M.save({ mechanisms: M.list().concat([atom]) });
    expect(!JSON.stringify(M.list()).includes('lived in the marsh'), JSON.stringify(M.list()));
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
