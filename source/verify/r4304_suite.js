/* 4.9.295: a continuation keeps the last story topic, and a story sim is asked with that turn's memory. */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const B = require(ROOT + '/src/dream_branch.js');
const Q = require(ROOT + '/src/qframe.js');
function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-27T08:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function register(C, expect) {
  C('R4304', 'what happens next keeps the last story topic', () => {
    const f = forge();
    const plan = B.eventPlan('heron', [{ text: 'a long-necked wading bird' }, { text: 'Herons live near water.' }], f);
    expect(plan.sentences.length >= 2 && B.storyTopic() === 'heron', JSON.stringify(plan));
    const frame = Q.compile('What happens next?', f);
    expect(frame.continuation === true && frame.speech_act === 'narrate', JSON.stringify(frame));
    const next = B.continueStory(B.storyTopic(), [{ text: 'Herons live near water.' }], f);
    expect(next.sentences.length > plan.sentences.length && next.sentences.join(' ').indexOf('heron') >= 0, JSON.stringify(next.sentences));
    const sim = fs.readFileSync(path.join(ROOT, 'src/sim_device.js'), 'utf8');
    const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
    expect(sim.includes("head !== 'something'") && sim.includes('KDreamBranch.storyTopic'), 'continuation topic is the last story');
    expect(app.includes('KSimDevice.simulate(plan.question, memory)'), 'story sim receives the turn memory');
    expect(sim.includes("String(question || '')") && sim.includes('wade|waded'), 'sandbox density reads the sim question');
  });
  C('R4304', 'an imagined sandbox density still cannot reach memory, facts, or mechanisms', () => {
    const WF = require(ROOT + '/src/world_facts.js');
    const M = require(ROOT + '/src/mechanisms.js');
    WF.clear();
    M.clear();
    const atom = { taint: 'sandbox', imagined: true, fact: false, may_store_as_fact: false, text: 'The imagined density of the heron is 200 to 800 kilograms per cubic meter.' };
    const fact = WF.upsert({ text: atom.text, taint: 'sandbox', atom: atom });
    expect(fact.ok === false && WF.rows().length === 0, JSON.stringify(fact));
    M.save({ mechanisms: [{ id: 'law-clean', status: 'admitted', fact: false, solver: 'buoyancy_ondevice', expression: 'rho' }] });
    M.save({ mechanisms: M.list().concat([atom]) });
    expect(!JSON.stringify(M.list()).includes('imagined density'), JSON.stringify(M.list()));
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
