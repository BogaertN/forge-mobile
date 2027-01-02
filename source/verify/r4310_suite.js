/* 4.9.306: etymology and naming frames stay out of a story, an infinitive keeps its to, and wintering keeps its location role. */
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LEX = require(ROOT + '/data/lexicon.json');
const EXT = require(ROOT + '/data/lexicon-ext.json');
const PRO = require(ROOT + '/data/lexicon-pro.json');
const K = require(ROOT + '/src/kernel.js');
const FK = require(ROOT + '/src/forge.js');
const B = require(ROOT + '/src/dream_branch.js');
function forge() {
  const f = FK.ForgeKernel({ store: K.MemoryStore(), lexicon: LEX, lexiconExt: EXT, clock: () => '2026-11-27T08:00:00Z' });
  f.lexicon.attach(PRO, 'pro');
  return f;
}
function register(C, expect) {
  C('R4310', 'an etymology sentence is not a story event, and start to fly keeps its infinitive', () => {
    const f = forge();
    const clauses = [
      { text: 'It derives from dun, "dull brown", with the suffix -ling, meaning a person or thing with the given quality.', section: 'lead', open: true },
      { text: 'They start to fly at approximately three weeks of age.', section: 'breeding', open: true },
      { text: 'A dunlin lives on the coast.', open: true },
      { text: 'A dunlin feeds on insects.', open: true },
      { text: 'The name dunlin comes from a dialect word.', section: 'etymology', open: true }
    ];
    const frames = B.framesOf('dunlin', clauses, f);
    expect(!frames.some(frame => frame.action === 'mean' || frame.action === 'derive' || frame.action === 'name'), JSON.stringify(frames));
    const plan = B.scenePlan('dunlin', clauses, f, frames);
    const told = (plan.sentences || []).join(' ');
    expect(!/meant a person/.test(told) && !/started fly\b/.test(told), told);
    expect(/started to fly/.test(told), told);
  });
  C('R4310', 'wintering keeps the location role and does not take from as the place', () => {
    const f = forge();
    const clauses = [
      { text: 'It is a migratory species, wintering on coasts around the Mediterranean, on the Atlantic coast of Europe from Ireland and Great Britain southwards, and in South Asia.', section: 'lead', open: true },
      { text: 'A redshank lives on the coast.', open: true },
      { text: 'A redshank winters in Ireland.', open: true }
    ];
    const frames = B.framesOf('redshank', clauses, f);
    expect(frames.some(frame => frame.action === 'winter' && frame.prep !== 'from' && (frame.location === 'coast' || frame.location === 'Ireland')), JSON.stringify(frames));
    expect(!frames.some(frame => frame.action === 'winter' && frame.prep === 'from'), JSON.stringify(frames));
    const plan = B.scenePlan('redshank', clauses, f, frames);
    const told = (plan.sentences || []).join(' ');
    expect(!/wintered from/.test(told), told);
    expect(/wintered (on|in|to) /.test(told), told);
  });
}
if (require.main === module) {
  const rows = [];
  const C = (cls, name, fn) => { try { fn(); rows.push({ cls, name, ok: true, why: '' }); } catch (e) { rows.push({ cls, name, ok: false, why: String(e && e.message || e) }); } };
  const expect = (ok, why) => { if (!ok) throw new Error(why || 'failed'); };
  register(C, expect);
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(row => !row.ok)) process.exit(1);
}
module.exports = { register };
