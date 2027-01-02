/* 4.9.300: a story prefers a habitat class, keeps the source noun phrase, and links a causal arc. */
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
  C('R4307', 'a scene prefers a habitat class and keeps the source noun phrase', () => {
    const f = forge();
    const clauses = [
      { text: 'Lapwings live in Gajoldoba.', single_source: true, fact: false },
      { text: 'Lapwings live in wetlands.', single_source: true, fact: false },
      { text: 'Lapwings nest on the ground.', single_source: true, fact: false },
      { text: 'Lapwings feed on insects.', single_source: true, fact: false },
      { text: 'Foxes prey on young lapwings.', single_source: true, fact: false },
      { text: 'Lapwings migrate south in winter.', single_source: true, fact: false }
    ];
    const frames = B.framesOf('lapwing', clauses, f);
    expect(frames.some(frame => frame.kind === 'habitat' && frame.location === 'wetland'), JSON.stringify(frames));
    expect(frames.some(frame => frame.kind === 'range' && frame.location === 'Gajoldoba'), JSON.stringify(frames));
    const plan = B.scenePlan('lapwing', clauses, f, frames);
    const told = B.prose('lapwing', [], [], 'narrate', plan.sentences, f);
    expect(/lived in wetlands/.test(told) && !/^The lapwing lived in Gajoldoba/.test(told), told);
    expect(/fed on insects/.test(told) && !/fed on the insect\b/.test(told), told);
    expect(/preyed on the lapwing/.test(told) && /migrated to the south/.test(told), told);
    expect(plan.paragraphs.length >= 3, JSON.stringify(plan.paragraphs));
  });
  C('R4307', 'a purpose clause is realized with the verb that licenses from', () => {
    const f = forge();
    const clauses = [
      { text: 'Snipe can be found in various types of wet marshy settings, including bogs, swamps, wet meadows, and along rivers, coast lines, and ponds.', single_source: true, fact: false },
      { text: 'Snipe species feed mainly on insect larvae.', single_source: true, fact: false },
      { text: 'They settle in both areas with dense vegetation and marshy areas with patchy cover to hide from predators.', single_source: true, fact: false },
      { text: 'Foxes prey on young snipes.', single_source: true, fact: false }
    ];
    const frames = B.framesOf('snipe', clauses, f);
    expect(frames.some(frame => frame.action === 'hide' && frame.prep === 'from'), JSON.stringify(frames));
    expect(!frames.some(frame => frame.action === 'settle' && frame.location === 'predator'), JSON.stringify(frames));
    const plan = B.scenePlan('snipe', clauses, f, frames);
    const told = B.prose('snipe', [], [], 'narrate', plan.sentences, f);
    expect(/lived in bogs/.test(told) && /fed on insect larvae/.test(told), told);
    expect(/hid from predators/.test(told) && /because/.test(told) && !/settled from/.test(told), told);
    const next = B.continueStory('snipe', clauses, f, []);
    expect(next.sentences.length > plan.sentences.length, JSON.stringify(next.sentences));
  });
  C('R4307', 'a single-source arc frame cannot reach memory, facts, or mechanisms', () => {
    WF.clear();
    M.clear();
    const atom = { taint: 'sandbox', imagined: true, fact: false, may_store_as_fact: false, text: 'The lapwing fed on insects.' };
    const fact = WF.upsert({ text: atom.text, taint: 'sandbox', atom: atom });
    expect(fact.ok === false && WF.rows().length === 0, JSON.stringify(fact));
    M.save({ mechanisms: [{ id: 'law-clean', status: 'admitted', fact: false, solver: 'buoyancy_ondevice', expression: 'rho' }] });
    M.save({ mechanisms: M.list().concat([atom]) });
    expect(!JSON.stringify(M.list()).includes('fed on insects'), JSON.stringify(M.list()));
    WF.clear();
    M.clear();
    const src = fs.readFileSync(path.join(ROOT, 'src/dream_branch.js'), 'utf8');
    expect(src.includes('habitatClass') && src.includes('namedPlace') && src.includes('splitPurpose') && src.includes('fleeVerb'), 'scene planning reads habitat class, source noun phrases, and verb valency');
    const f = forge();
    const alias = B.aliasOf('curlew', ['In Europe, "curlew" usually refers to one species, the Eurasian curlew.'], f);
    expect(alias.toLowerCase() === 'eurasian curlew', alias);
    const dry = B.framesOf('greenshank', [{ text: 'The greenshank breeds on dry ground.', single_source: true }], f);
    const plan = B.scenePlan('greenshank', [{ text: 'The greenshank lives in wetlands.', single_source: true }, { text: 'The greenshank breeds on dry ground.', single_source: true }, { text: 'The greenshank lays about four eggs.', single_source: true }, { text: 'The greenshank feeds on insects.', single_source: true }], f);
    const told = B.prose('greenshank', [], [], 'compose', plan.sentences, f);
    const laid = B.framesOf('greenshank', [{ text: 'The greenshank lays about four eggs.', single_source: true }], f);
    expect(dry.length && laid.some(frame => frame.action === 'lay' && frame.patient === 'egg') && /dry ground/.test(told) && !/dry dry/.test(told) && !/four four/.test(told), told + ' ' + JSON.stringify(laid));
    const sim = fs.readFileSync(path.join(ROOT, 'src/sim_device.js'), 'utf8');
    expect(sim.includes('disambiguationTarget') && sim.includes('pageprops'), 'a disambiguation page follows a linked species title');
  });
}
module.exports = register;
if (require.main === module) {
  const results = [];
  register((cls, name, fn) => { let ok = false, why = ''; try { fn(); ok = true; } catch (e) { why = String(e.message || e).slice(0, 900); } results.push({ cls, name, ok, why }); }, (c, m) => { if (!c) throw new Error(m || 'fail'); });
  console.log(JSON.stringify(results, null, 1));
  if (results.some(r => !r.ok)) process.exit(1);
}
