/* 4.9.302: sandbox writes stay out of learning and receipts, and a quarantined dream is previewed. */
const L = require('../src/learning.js');
const R = require('../src/sim_receipts.js');
const SB = require('../src/sandbox.js');
const D = require('../src/dream_idle.js');
function register(C, expect) {
  C('R4309', 'a sandbox-tainted learning row and receipt are refused', () => {
    L.clear();
    R.clear();
    L.noteAdmitted({ question: 'q', reply: 'clean reply', coherence: 0.9, echo: { score: 1 }, drift: 0.1 });
    const denied = L.noteAdmitted(SB.tag({ question: 'q', reply: 'sandbox reply' }));
    expect(denied && denied.rule === 'SANDBOX-WRITE-BARRIER' && L.load().pending.reply === 'clean reply', JSON.stringify(denied));
    const receipt = R.record(SB.tag({ ok: true, may_store_as_fact: false, id: 'sandbox-receipt' }));
    expect(receipt && receipt.rule === 'SANDBOX-WRITE-BARRIER' && R.list().length === 0, JSON.stringify(receipt));
    L.clear();
    R.clear();
  });
  C('R4309', 'retiring a quarantined helper previews dream_state_quarantine and writes nothing', () => {
    const idle = D.createIdleDream({});
    const spawned = idle.spawnHelper({ task: 'research', packet: { schema: 'FORGE-IDLE-DREAM/v1', calls_llm: false, task: 'research' } });
    idle.athena.run(spawned.agent.id, { question: 'What is a zorbling?' });
    idle.retireHelper(spawned.agent.id);
    const cold = idle.coldBank().slice(-1)[0];
    expect(cold && cold.route === 'dream_state_quarantine_candidate' && cold.quarantine && cold.quarantine.status === 'PREVIEW_OK' && cold.quarantine.memory_write_allowed === false && cold.quarantine.truth_support_allowed === false, JSON.stringify(cold && cold.quarantine));
  });
}
if (require.main === module) {
  const rows = [];
  const C = (cls, name, fn) => { try { fn(); rows.push({ cls, name, ok: true, why: '' }); } catch (e) { rows.push({ cls, name, ok: false, why: String(e && e.message || e) }); } };
  const expect = (ok, why) => { if (!ok) throw new Error(why || 'failed'); };
  register(C, expect);
  console.log(JSON.stringify(rows, null, 1));
  if (rows.some(r => !r.ok)) process.exit(1);
}
module.exports = { register };
