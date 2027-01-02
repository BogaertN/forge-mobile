/* Idle imagination. Bounded variations of an admitted law are scored together,
 * inside the sandbox. evolve.js, ede.js, and the RMC explorer all see the same
 * branches. The best is kept. Nothing here is a fact, and nothing is written. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  function mods() {
    return {
      Mech: isNode ? require('./mechanisms.js') : root.KMechanisms,
      Evo: isNode ? require('./evolve.js') : root.KEvolve,
      Ede: isNode ? require('./ede.js') : root.KEDE,
      Box: isNode ? require('./sandbox.js') : root.KSandbox
    };
  }
  function num(row) { return row && typeof row === 'object' ? row.value : row; }
  function points(law) {
    const span = law && law.range || {};
    const names = Object.keys(span).filter(name => span[name] && span[name].max > span[name].min);
    if (!names.length) return [];
    const mid = {};
    names.forEach(name => { mid[name] = (span[name].min + span[name].max) / 2; });
    const out = [{ values: Object.assign({}, mid), varied: null, outside: false }];
    names.forEach(name => {
      const row = span[name];
      const past = row.max + (row.max - row.min) * 0.25;
      [row.min, mid[name], row.max, past].forEach(value => {
        const values = Object.assign({}, mid);
        values[name] = value;
        out.push({ values: values, varied: name, outside: value === past });
      });
    });
    const seen = {};
    return out.filter(row => {
      const key = Object.keys(row.values).sort().map(name => name + '=' + row.values[name]).join('|');
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    }).slice(0, 8);
  }
  function judge(Mech, law, point) {
    const values = {};
    Object.keys(point.values).forEach(name => { values[name] = { value: point.values[name], unit: law.range && law.range[name] && law.range[name].unit || null }; });
    if (law.kind === 'quantitative' && Mech.applyQuant) return Mech.applyQuant(law, values);
    if (Mech.apply) return Mech.apply(law, values);
    return { applied: false, reason: 'no_evaluator', fact: false };
  }
  function edgesOf(law) {
    const names = Object.keys(law.range || {});
    return names.map((name, i) => ({ id: 'e' + i, a: String(law.output || law.expression || 'law'), b: name, rel: 'depends', phi: 9 }));
  }
  function factsOf(branches) {
    return branches.filter(b => b.applied && typeof b.value === 'number').map(b => ({
      id: b.id,
      atom: { polarity: 'pos', predicate: 'predicts', args: [String(b.output || 'value'), String(b.value)] }
    }));
  }
  function math() { return isNode ? require('./kmath.js') : root.KMath; }
  function bands() { return isNode ? require('./band_tuning.js') : root.KBandTuning; }
  function placeText(text, phi) {
    const BT = bands();
    if (BT && BT.place) return BT.place(String(text || ''), phi || 9);
    return { Phi: phi || 9, phase: phi || 9 };
  }
  function measureRow(row, anchorText) {
    const KM = math();
    const placed = placeText(row.expression || row.question || row.id || '', 9);
    const anchor = placeText(anchorText || row.expression || '', 9);
    const from = Math.max(1, Math.min(9, Math.round(Number(anchor.phase) || 9)));
    const to = Math.max(1, Math.min(9, Math.round(Number(placed.phase) || 9)));
    const transition = from === to ? null : { from: from, to: to, expected: (from % 9) + 1 };
    const drift = KM && KM.driftFunctional ? KM.driftFunctional({ phaseHistory: [from, to], transition: transition, depth: 2 }) : { eps_s: 1, sigma_res: 1, D_score: 1, dPhi: 1 };
    const recall = KM && KM.rpmWeight ? KM.rpmWeight({ mu: 1, eps: drift.eps_s }) : 0;
    const bounded = drift.eps_s <= 0.35 && drift.D_score === 0;
    return {
      placement: placed,
      drift: drift,
      recall: recall,
      measurement_kernel: {
        measurement_kernel_version: 'dream-branch/v2',
        epsilon_s: drift.eps_s,
        novelty_delta: row.outside ? 0.4 : 0.2,
        novelty_budget: 0.75,
        bounded_evolutionary_drift: bounded,
        circuit_breaker: drift.eps_s >= 0.8 || drift.forbidden_transition === true,
        D_score: drift.D_score,
        sigma_res: drift.sigma_res,
        semantic_distance: drift.dPhi,
        memory_fit: recall,
        phase_metrics: { phase_path_legal: drift.forbidden_transition !== true, max_delta_phi: drift.dPhi }
      }
    };
  }
  function candidateOf(row) {
    return {
      candidate_id: row.id,
      candidate_kind: 'bounded_evolutionary_candidate',
      allowed_to_continue_to_scoring: row.applied === true && row.measurement && row.measurement.bounded_evolutionary_drift === true,
      overextended: row.outside === true && !(row.measurement && row.measurement.bounded_evolutionary_drift),
      text: row.expression || row.question || row.id,
      phase_path: ['Φ' + String((row.placement && row.placement.phase) || 9)],
      measurement_kernel: row.measurement
    };
  }
  function pickBest(rows, ranked) {
    const allowed = {};
    ((ranked && ranked.branches) || []).forEach(branch => {
      if (branch && branch.allowed) allowed[branch.id] = branch.eps;
    });
    const explorerRan = ranked && ranked.ok === true && ranked.branches && ranked.branches.length;
    const pool = (rows || []).filter(row => explorerRan ? Object.prototype.hasOwnProperty.call(allowed, row.id) : (row.applied === true && row.measurement && row.measurement.bounded_evolutionary_drift));
    const use = pool.length ? pool : (rows || []).filter(row => row.applied === true);
    use.sort((a, b) => {
      const ae = a.drift ? a.drift.eps_s : 1;
      const be = b.drift ? b.drift.eps_s : 1;
      if (ae !== be) return ae - be;
      const ar = typeof a.recall === 'number' ? a.recall : 0;
      const br = typeof b.recall === 'number' ? b.recall : 0;
      if (ar !== br) return br - ar;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return use[0] || null;
  }
  function explorer(report) {
    if (!isNode) return { ok: false, reason: 'browser_defers', calls_llm: false };
    try {
      const cp = require('child_process');
      const path = require('path');
      const rootDir = path.join(__dirname, '..');
      const py = 'import json,sys\nfrom rmc_engine_v1.evolutionary_drift_explorer import explore_evolutionary_drift\nprint(json.dumps(explore_evolutionary_drift(json.load(sys.stdin), max_branches=8)))';
      const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(rootDir, 'engine'), rootDir, path.join(rootDir, '_mathlibs')].join(path.delimiter) });
      const proc = cp.spawnSync('python3', ['-c', py], { input: JSON.stringify(report), cwd: rootDir, env: env, encoding: 'utf8', maxBuffer: 1 << 22, timeout: 60000 });
      if (proc.status !== 0) return { ok: false, reason: String(proc.stderr || 'explorer').slice(-180), calls_llm: false };
      const row = JSON.parse(String(proc.stdout || '').trim().split('\n').pop());
      const branches = ((row && row.evolutionary_branches) || []).map(branch => ({
        id: branch.candidate_id,
        allowed: branch.branch_allowed_to_score === true,
        eps: branch.measured_evolutionary_drift && branch.measured_evolutionary_drift.epsilon_s
      }));
      return { ok: true, calls_llm: false, memory_write_allowed: false, projection_allowed: false, branch_count: row && row.E_t && row.E_t.branch_count, bounded: row && row.E_t && row.E_t.bounded_branch_count, id: row && row.exploration_id, branches: branches };
    } catch (e) { return { ok: false, reason: String(e && e.message || e).slice(0, 180), calls_llm: false }; }
  }
  function search(laws, opts) {
    const { Mech, Evo, Ede, Box } = mods();
    const box = Box && Box.open ? Box.open() : { tag: x => x, atom: x => x };
    const admitted = (laws || []).filter(law => law && law.status === 'admitted' && law.fact === false);
    const branches = [];
    admitted.forEach(law => {
      points(law).forEach((point, i) => {
        const got = Mech ? judge(Mech, law, point) : { applied: false };
        const id = String(law.id || law.expression || 'law') + '#' + i;
        const row = {
          id: id, law: law.id || null, expression: law.expression || null, output: law.output || null,
          values: point.values, varied: point.varied, outside: point.outside === true,
          applied: got.applied === true, reason: got.reason || null, value: typeof got.value === 'number' ? got.value : null,
          unit: got.unit || law.unit || null, fact: false, may_store_as_fact: false
        };
        branches.push(box.tag(row));
      });
    });
    const edgeGroups = admitted.map(edgesOf).filter(rows => rows.length > 1);
    const ede = Ede && Ede.explore ? edgeGroups.map(edges => Ede.explore(edges, { seed: 1, budget: 8 })) : [];
    const facts = factsOf(branches);
    const evolved = Evo && Evo.evolve && facts.length >= 2 ? Evo.evolve(facts, { seed: 1, generations: 1, budget: 8 }) : null;
    const lawText = {};
    admitted.forEach(law => { lawText[String(law.id || law.expression || 'law')] = String(law.expression || law.id || ''); });
    branches.forEach(row => {
      const measured = measureRow(row, lawText[String(row.law || '')] || row.expression);
      row.placement = measured.placement;
      row.drift = measured.drift;
      row.recall = measured.recall;
      row.measurement = measured.measurement_kernel;
      row.score = measured.recall;
    });
    const report = {
      candidate_set_id: 'dream-branch',
      candidate_generation_status: { candidate_generation_allowed: true },
      candidate_set: branches.slice(0, 8).map(candidateOf)
    };
    const ranked = report.candidate_set.length ? explorer(report) : { ok: false, reason: 'no_branch', calls_llm: false };
    const chosen = pickBest(branches, ranked);
    branches.sort((a, b) => {
      const ae = a.drift ? a.drift.eps_s : 1;
      const be = b.drift ? b.drift.eps_s : 1;
      if (ae !== be) return ae - be;
      return (b.recall || 0) - (a.recall || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    const scenes = sceneSearch(admitted, box, opts || {});
    const best = chosen ? box.tag(Object.assign({}, chosen, { kept: true })) : null;
    const hypotheses = ((evolved && evolved.population) || []).slice(0, 4).map(row => box.tag({
      id: row.id, text: row.text, status: 'HYPOTHESIS', op: row.op, fact: false, may_store_as_fact: false
    }));
    return box.tag({
      branches: branches, best: best, hypotheses: hypotheses, scenes: scenes, report: report,
      ede: ede.map(r => ({ retained: (r.retained || []).length, archived: (r.archived || []).length })),
      evolved: evolved ? { explored: evolved.explored, population: (evolved.population || []).length } : null,
      explorer: ranked, calls_llm: false, fact: false, may_store_as_fact: false, dice: false
    });
  }
  const BANNED = { mechanism: 1, mechanisms: 1, scene: 1, branch: 1, chained: 1, imagined: 1, sandbox: 1, untested: 1 };
  function wordsOf(name) {
    const words = String(name || '').replace(/_/g, ' ').split(/[^A-Za-z0-9]+/).filter(Boolean);
    if (words.length > 1 && words[words.length - 1].length === 1) words.pop();
    return words.filter(w => !BANNED[w.toLowerCase()]);
  }
  function grammar() { return isNode ? require('./grammar.js') : root.KGrammar; }
  function say(clause, mark, persp) {
    const G = grammar();
    if (!G || typeof G.clauseText !== 'function') return '';
    let text = '';
    try { text = String(G.clauseText(clause, persp || 'user') || '').replace(/\s+/g, ' ').trim(); } catch (e) { text = ''; }
    text = text.replace(/\ba ([aeiou])/gi, 'an $1');
    if (!text || forbidden(text)) return '';
    if (mark === 'raw') return text;
    text = text.charAt(0).toUpperCase() + text.slice(1);
    return mark === '?' ? text + '?' : (/[.!?]$/.test(text) ? text : text + '.');
  }
  function forbidden(text) {
    return String(text || '').toLowerCase().split(/[^a-z]+/).some(w => BANNED[w]);
  }
  function numText(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    const digits = Math.abs(n) >= 1 ? 1000 : 10000;
    const rounded = Math.round(n * digits) / digits;
    return String(rounded);
  }
  function speakUnit(unit) {
    const u = String(unit || '').toLowerCase();
    if (u === 'v' || u === 'volt' || u === 'volts') return 'volts';
    if (u === 'ohm' || u === 'ohms') return 'ohms';
    if (u === 'a' || u === 'amp' || u === 'amps' || u === 'ampere' || u === 'amperes') return 'amperes';
    if (u === 'kg') return 'kilograms';
    if (u === 'm') return 'meters';
    return u;
  }
  function quantityWords(name, unit) {
    const u = String(unit || '').toLowerCase();
    if (u === 'v' || u === 'volt' || u === 'volts') return ['voltage'];
    if (u === 'ohm' || u === 'ohms') return ['resistance'];
    if (u === 'a' || u === 'amp' || u === 'amps' || u === 'ampere' || u === 'amperes') return ['current'];
    if (name === 'density' || u.indexOf('kg/m') === 0) return ['density'];
    return wordsOf(name);
  }
  function isVolt(unit) { const u = String(unit || '').toLowerCase(); return u === 'v' || u === 'volt' || u === 'volts'; }
  function isOhm(unit) { const u = String(unit || '').toLowerCase(); return u === 'ohm' || u === 'ohms'; }
  function circuitQuestion(voltage, resistance) {
    const cond = say({
      subj: { pron: 'user' },
      verb: { lemma: 'put', tense: 'present', pol: 'pos', mod: 'asserted' },
      roles: { karma: { head: [numText(voltage), Number(numText(voltage)) === 1 ? 'volt' : 'volts'] } },
      adj: [{ prep: 'across', np: { det: 'a', head: [numText(resistance), 'ohm', 'resistor'] } }]
    }, 'raw', 'kernel');
    if (!cond) return '';
    return 'What happens if ' + cond + '?';
  }
  function whenQuestion(outputWords, pairs) {
    const parts = pairs.filter(p => p && p.words && p.words.length && p.num).map(p => ({
      subj: { det: 'the', head: p.words }, verb: BE,
      pred: { type: 'measure', num: p.num, unit: p.unit }
    }));
    if (!parts.length || !outputWords.length) return '';
    const when = parts.length === 1 ? parts[0] : { coord: parts, op: 'and', comma: false };
    return say({
      subj: { head: ['what'] }, verb: BE,
      pred: { type: 'np', np: { det: 'the', head: outputWords } },
      sub: { conj: 'when', clause: when }
    }, '?');
  }
  function resultSentence(outputWords, value, unit) {
    let n = value, u = speakUnit(unit);
    if (u === 'amperes' && typeof value === 'number' && Math.abs(value) < 1) { n = value * 1000; u = 'milliamps'; }
    return say({
      subj: { det: 'the', head: outputWords }, verb: BE,
      pred: { type: 'measure', num: numText(n), unit: u }
    });
  }
  const BE = { lemma: 'be', tense: 'present', pol: 'pos', mod: 'asserted' };
  const WAS = { lemma: 'be', tense: 'past', pol: 'pos', mod: 'asserted' };
  function formula(law, nums) {
    if (!law || law.form === 'exponential' || !Array.isArray(law.terms) || !law.terms.length) return null;
    let f = 1;
    for (let i = 0; i < law.terms.length; i++) {
      const x = nums[law.terms[i].name];
      if (typeof x !== 'number' || !isFinite(x)) return null;
      f *= Math.pow(x, law.terms[i].exp);
    }
    return law.scale == null ? f : law.scale * f;
  }
  function namedNoun(opts, circuit) {
    const nouns = (opts && opts.nouns) || [];
    const topic = wordsOf(opts && opts.object);
    const picked = nouns.map(n => String(n || '').toLowerCase().trim()).find(n => n && n !== 'object' && !BANNED[n]);
    if (picked) return wordsOf(picked);
    if (topic.length && topic.join(' ') !== 'object') return topic;
    if (circuit) return ['resistor'];
    return [];
  }
  function sceneSearch(admitted, box, opts) {
    const { Mech } = mods();
    const scenes = [];
    (admitted || []).forEach(law => {
      const span = law.range || {};
      const names = Object.keys(span).filter(name => span[name] && span[name].max > span[name].min);
      const circuit = names.some(name => isVolt(span[name].unit)) && names.some(name => isOhm(span[name].unit));
      const noun = namedNoun(opts, circuit);
      names.forEach(name => {
        const row = span[name];
        const past = Math.ceil(row.max + (row.max - row.min) * 0.25);
        const below = Math.floor(row.min - (row.max - row.min) * 0.25);
        [past, below].forEach(point => {
          if (!(point > 0) || point === row.min || point === row.max) return;
          const values = {};
          names.forEach(key => {
            if (key === name) values[key] = point;
            else {
              const mid = (span[key].min + span[key].max) / 2;
              const rounded = Math.round(mid);
              values[key] = rounded > span[key].min && rounded < span[key].max ? rounded : mid;
            }
          });
          const mech = Mech ? judge(Mech, law, { values: values }) : { applied: false };
          const sim = formula(law, values);
          const disagree = mech.reason === 'out_of_range' && typeof sim === 'number' && isFinite(sim);
          const volt = names.filter(isName => isVolt(span[isName].unit))[0];
          const ohm = names.filter(isName => isOhm(span[isName].unit))[0];
          const pairs = names.map(key => ({ words: quantityWords(key, span[key].unit), num: numText(values[key]), unit: speakUnit(span[key].unit) }));
          const output = quantityWords(law.output, law.unit);
          const question = circuit && volt && ohm
            ? circuitQuestion(values[volt], values[ohm])
            : whenQuestion(output, pairs);
          if (!question) return;
          scenes.push(box.tag({
            id: 'range:' + String(law.id || law.expression || 'law') + ':' + name + ':' + numText(point),
            axis: 'range', name: name, object: noun.join(' '), solver: law.solver || null,
            expression: law.expression || null, outside: point > row.max || point < row.min, missing: null,
            values: values, unit: law.unit || null,
            mechanism: mech.reason || (mech.applied ? 'applied' : 'silent'), simulator: sim,
            disagree: disagree, question: question,
            probe: { kind: circuit ? 'circuit' : 'quant', ask: question, value: sim, output: output, unit: law.unit || null, values: values },
            fact: false, may_store_as_fact: false
          }));
        });
      });
    });
    scenes.forEach(scene => {
      const measured = measureRow(scene, scene.expression || '');
      scene.placement = measured.placement;
      scene.drift = measured.drift;
      scene.recall = measured.recall;
      scene.measurement = measured.measurement_kernel;
      scene.applied = scene.mechanism === 'applied' || scene.disagree === true;
      scene.score = measured.recall;
    });
    const sceneReport = {
      candidate_set_id: 'dream-scene',
      candidate_generation_status: { candidate_generation_allowed: true },
      candidate_set: scenes.slice(0, 8).map(candidateOf)
    };
    const sceneRank = sceneReport.candidate_set.length ? explorer(sceneReport) : { ok: false, reason: 'no_scene', calls_llm: false };
    const sceneBest = pickBest(scenes, sceneRank);
    scenes.sort((a, b) => {
      if (sceneBest && a.id === sceneBest.id) return -1;
      if (sceneBest && b.id === sceneBest.id) return 1;
      const ae = a.drift ? a.drift.eps_s : 1;
      const be = b.drift ? b.drift.eps_s : 1;
      if (ae !== be) return ae - be;
      return (b.recall || 0) - (a.recall || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    scenes.explorer = sceneRank;
    return scenes;
  }
  function questions(found) {
    const rows = (found && found.scenes) || [];
    const seen = {};
    const picked = [];
    function take(pred) {
      const row = rows.find(r => r && r.question && !seen[r.question] && pred(r));
      if (!row) return;
      seen[row.question] = 1;
      picked.push(row);
    }
    take(r => r.axis === 'range' && r.name && (found.scenes || []).some(s => s && s.expression === r.expression && (s.values && Object.prototype.hasOwnProperty.call(s.values, r.name))));
    take(r => r.axis === 'range');
    take(r => r.axis === 'range');
    take(r => r.axis === 'range');
    rows.forEach(r => { if (picked.length < 4 && r && r.question && !seen[r.question]) { seen[r.question] = 1; picked.push(r); } });
    return picked.slice(0, 4).map(row => ({
      kind: 'dream_hypothesis', question: row.question, axis: row.axis, name: row.name, score: row.score,
      hypothesis: true, experiment: row.axis === 'range', athena_gap: row.missing != null,
      probe: row.probe ? { kind: row.probe.kind, ask: row.probe.ask, value: row.probe.value, output: row.probe.output, unit: row.probe.unit, noun: row.probe.noun || null, values: row.probe.values } : null,
      fact: false, may_store_as_fact: false, truth_support_allowed: false, stable_memory_allowed: false,
      projection_allowed: false, calls_llm: false
    }));
  }
  function clauseSentences(topic, clauses) {
    const lines = [];
    const seen = {};
    const head = String(topic || '').toLowerCase();
    (clauses || []).forEach(row => {
      let text = String(row && row.text || row || '').replace(/\s+/g, ' ').trim();
      if (!text || forbidden(text)) return;
      if (head && text.toLowerCase().indexOf(head) < 0) return;
      const words = text.replace(/[.!?]+$/, '').split(/\s+/);
      if (words.length <= 4 && BANNED[words[words.length - 1].toLowerCase()]) return;
      if (/^a\s+\S+\s+is\s+any\.?$/i.test(text)) return;
      if (!/[.!?]$/.test(text)) text += '.';
      const key = text.toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      lines.push(text.charAt(0).toUpperCase() + text.slice(1));
    });
    return lines;
  }
  function simSentences(sims) {
    const lines = [];
    (sims || []).forEach(sim => {
      const atoms = (sim && sim.spoken_atoms) || (sim && sim.sim && sim.sim.spoken_atoms) || [];
      atoms.forEach(atom => { if (atom && atom.text && !forbidden(atom.text)) lines.push(String(atom.text).trim()); });
      ['effect_text', 'causal_reason'].forEach(key => {
        if (sim && sim[key] && !forbidden(sim[key])) lines.push(String(sim[key]).trim());
      });
    });
    return lines;
  }
  function coveredWords(text, topic) {
    const stop = { a: 1, an: 1, the: 1, is: 1, was: 1, were: 1, are: 1, be: 1, and: 1, of: 1, with: 1, has: 1, have: 1, had: 1 };
    const head = String(topic || '').toLowerCase();
    return String(text || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(w => w && w !== head && !stop[w] && w.length > 2);
  }
  function withoutRepeat(topic, lines) {
    const seen = {};
    const covered = {};
    return lines.filter(text => {
      const key = String(text || '').toLowerCase();
      if (!text || seen[key] || forbidden(text)) return false;
      const words = coveredWords(text, topic);
      if (words.length && words.every(w => covered[w])) return false;
      seen[key] = 1;
      words.forEach(w => { covered[w] = 1; });
      return true;
    });
  }
  function withPronouns(topic, sentences, forge) {
    return (sentences || []).map((text, index) => pronounLine(topic, text, forge, index === 0));
  }
  function pronounLine(topic, text, forge, first) {
    if (first) return text;
    const name = String(topic || '').toLowerCase();
    if (!name) return text;
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    let clause = null;
    try { clause = Q && Q.clause ? Q.clause(String(text || '').replace(/[.]$/, ''), forge || (isNode ? null : root.forge)) : null; } catch (e) { clause = null; }
    const head = clause && clause.subj && (Array.isArray(clause.subj.head) ? clause.subj.head[0] : clause.subj.head);
    if (clause && String(head || '').toLowerCase() === name) {
      clause.subj = { pron3: 'it', feats: { p: 3, n: 'sg', g: 'n' } };
      const said = say(clause);
      if (said) return said;
    }
    return String(text || '').replace(new RegExp('^The ' + name + '\\b', 'i'), 'It');
  }
  function consistentLines(lines, lex) {
    const text = (lines || []).join(' ').toLowerCase();
    const wading = /\bwaded\b/.test(text);
    return (lines || []).filter(line => {
      const low = String(line || '').toLowerCase();
      if (wading && /\bfloated\b/.test(low)) return false;
      if (wading && /\bout of the water\b/.test(low)) return false;
      if (wading && /\bwas in the water\b/.test(low)) return false;
      return true;
    });
  }
  function prose(topic, clauses, sims, act, events, forge) {
    const facts = withoutRepeat(topic, clauseSentences(topic, clauses));
    const lex = (forge && forge.lexicon) || (!isNode && root.forge && root.forge.lexicon) || null;
    if (act === 'narrate' || act === 'compose') {
      const told = withoutRepeat(topic, events || []);
      const consequences = [];
      let setting = '';
      (sims || []).forEach(sim => {
        const built = storySim(sim, told, lex);
        if (built) {
          if (built.before && !setting) setting = built.before;
          built.lines.forEach(text => { if (text && consequences.indexOf(text) < 0) consequences.push(text); });
          return;
        }
        simSentences([sim]).forEach(text => { if (text && consequences.indexOf(text) < 0) consequences.push(text); });
      });
      const lines = [];
      const seen = {};
      [setting].concat(told).concat(consequences).forEach(text => {
        if (!text || seen[text] || forbidden(text)) return;
        seen[text] = 1;
        lines.push(text);
      });
      const causal = consequences.some(text => /\bbecause\b/.test(text));
      if (causal) {
        for (let i = lines.length - 1; i >= 0; i--) {
          if (/\b(floated|sank|stood) in the\b/.test(lines[i]) && !/\bbecause\b/.test(lines[i])) lines.splice(i, 1);
        }
      }
      const kept = consistentLines(lines.length ? lines : withoutRepeat(topic, facts), lex);
      const body = kept.map((text, index) => pronounLine(topic, text, forge, index === 0));
      if (act === 'compose') return body.join('\n');
      const paras = paragraphOf(body);
      return paras.length > 1 ? paras.join('\n\n') : body.join(' ');
    }
    return withoutRepeat(topic, facts.concat(simSentences(sims))).join(' ');
  }
  function ingStem(word, lex) {
    const w = String(word || '');
    if (!w.endsWith('ing') || w.length < 6 || !lex || !lex.hasPos) return '';
    const known = lex.exc && lex.exc(w);
    if (known && lex.hasPos(known, 'v')) return known;
    const base = w.slice(0, -3);
    const restored = base + 'e';
    const cands = [];
    if (lex.hasPos(restored, 'v')) cands.push(restored);
    if (lex.hasPos(base, 'v')) cands.push(base);
    if (base.length > 2 && base.charAt(base.length - 1) === base.charAt(base.length - 2)) {
      const undoubled = base.slice(0, -1);
      if (lex.hasPos(undoubled, 'v')) cands.push(undoubled);
    }
    const uniq = cands.filter((item, i) => cands.indexOf(item) === i);
    uniq.sort((a, b) => {
      const klass = item => { const s = (lex.senses(item) || []).find(x => x && x.pos === 'v'); return s && s.lexname || ''; };
      const rank = item => klass(item) === 'verb.motion' ? 0 : 1;
      return rank(a) - rank(b) || a.length - b.length;
    });
    return uniq[0] || '';
  }
  function wnHyp(lex, id) {
    const banks = (lex && lex.wn) || {};
    for (const tier of ['core', 'ext', 'pro']) {
      const table = banks[tier] && banks[tier].H;
      if (table && Object.prototype.hasOwnProperty.call(table, id)) return table[id];
    }
    return [];
  }
  function wnName(lex, id) {
    const banks = (lex && lex.wn) || {};
    for (const tier of ['core', 'ext', 'pro']) {
      const table = banks[tier] && banks[tier].N;
      if (table && Object.prototype.hasOwnProperty.call(table, id)) return String(table[id] || '').replace(/_/g, ' ');
    }
    return '';
  }
  function oneSister(lex, topic) {
    const senses = ((lex && lex.senses && lex.senses(topic)) || []).filter(s => s && s.pos === 'n' && s.lexname === 'noun.animal');
    const sense = senses[0];
    const id = String((sense && (sense.sid || sense.id)) || '').replace(/^wn30:/, '');
    const parent = (wnHyp(lex, id) || [])[0];
    if (!parent) return '';
    const names = [];
    for (const tier of ['core', 'ext', 'pro']) {
      const table = lex.wn[tier] && lex.wn[tier].H;
      if (!table) continue;
      for (const child in table) {
        if (child !== id && table[child] && table[child][0] === parent) {
          const name = wnName(lex, child);
          if (name && name.indexOf(' ') < 0 && name.indexOf('-') < 0 && name !== topic) names.push(name);
          if (names.length >= 1) return names[0];
        }
      }
    }
    return '';
  }
  function sisters(lex, topic, limit) {
    const senses = ((lex && lex.senses && lex.senses(topic)) || []).filter(s => s && s.pos === 'n');
    const sense = senses.find(s => s.lexname === 'noun.animal') || senses[0];
    const id = String((sense && (sense.sid || sense.id)) || '').replace(/^wn30:/, '');
    const parent = (wnHyp(lex, id) || [])[0];
    if (!parent) return [];
    const names = [];
    for (const tier of ['core', 'ext', 'pro']) {
      const table = lex.wn[tier] && lex.wn[tier].H;
      if (!table) continue;
      for (const child in table) {
        if (child === id || !table[child] || table[child][0] !== parent) continue;
        const name = wnName(lex, child);
        if (name && name.indexOf(' ') < 0 && name.indexOf('-') < 0 && name !== topic && names.indexOf(name) < 0) names.push(name);
        if (names.length >= (limit || 4)) return names;
      }
    }
    return names;
  }
  function kindOf(lex, topic) {
    const senses = ((lex && lex.senses && lex.senses(topic)) || []).filter(s => s && s.pos === 'n' && s.gloss);
    const sense = senses.find(s => s.lexname === 'noun.animal') || senses.find(s => s.lexname !== 'noun.person') || senses[0];
    if (!sense) return '';
    const id = String((sense.sid || sense.id) || '').replace(/^wn30:/, '');
    const parent = (wnHyp(lex, id) || [])[0];
    const name = parent ? wnName(lex, parent) : '';
    if (!name || name === topic || name.indexOf(' ') >= 0) return '';
    const parentSense = ((lex.senses(name) || []).find(s => s && s.pos === 'n'));
    if (sense.lexname === 'noun.animal' && parentSense && parentSense.lexname && parentSense.lexname !== 'noun.animal') return '';
    return name;
  }
  function mediumOf(lex, lemma, depth) {
    if (!lex || !lex.senses || depth > 1) return null;
    const sense = (lex.senses(lemma) || []).find(s => s && s.pos === 'v' && s.gloss);
    if (!sense) return null;
    const preps = { in: 1, through: 1, on: 1, into: 1, over: 1 };
    const skipName = { cognition: 1, attribute: 1, act: 1, communication: 1, feeling: 1, time: 1, event: 1, state: 1 };
    const rank = { 'noun.substance': 0, 'noun.object': 1, 'noun.body': 2, 'noun.location': 3, 'noun.animal': 4, 'noun.artifact': 5, 'noun.plant': 6 };
    let prep = '';
    const found = [];
    const words = String(sense.gloss || '').toLowerCase().match(/[a-z]+/g) || [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (preps[w]) { prep = w; continue; }
      const stem = ingStem(w, lex);
      if (stem && stem !== lemma) {
        const inner = mediumOf(lex, stem, depth + 1);
        if (inner) found.push(inner);
        continue;
      }
      if (!lex.hasPos || !lex.hasPos(w, 'n') || w === lemma || w.length < 3) continue;
      if ({ habitat: 1, region: 1, area: 1, place: 1, part: 1, order: 1, family: 1, group: 1, species: 1, member: 1, kind: 1, form: 1, name: 1, type: 1, class: 1 }[w]) continue;
      const kind = lex.lexnameOf ? String(lex.lexnameOf(w) || '') : '';
      const leaf = kind.split('.').pop();
      if (skipName[leaf]) continue;
      const stuff = kind === 'noun.substance' || kind === 'noun.object';
      if (lex.hasPos(w, 'a') && kind !== 'noun.substance' && kind !== 'noun.location') continue;
      if (lex.hasPos(w, 'v') && !stuff) continue;
      found.push({ prep: prep, noun: w, kind: kind });
    }
    found.sort((a, b) => {
      const liquid = row => {
        const gloss = String((((lex.senses(row.noun) || []).find(s => s && s.pos === 'n' && s.gloss)) || {}).gloss || '');
        return /\bliquid\b/.test(gloss) ? 0 : 1;
      };
      return liquid(a) - liquid(b) || (rank[a.kind] == null ? 9 : rank[a.kind]) - (rank[b.kind] == null ? 9 : rank[b.kind]);
    });
    return found[0] || null;
  }
  function instrumentFrom(texts, forge) {
    const G = grammar();
    if (!G || !G.Parser || !G.tokenize || !forge || !forge.grammarLex) return null;
    for (let n = 0; n < (texts || []).length; n++) {
      const toks = G.tokenize(String(texts[n] || ''));
      for (let i = 0; i < toks.length; i++) {
        if (toks[i].w !== 'with' && toks[i].w !== 'having') continue;
        let best = null;
        G.Parser(toks, forge.grammarLex).np(i + 1).forEach(hit => {
          const node = hit.node && hit.node.head && hit.node.head.length ? hit.node : (hit.node && hit.node.conj && hit.node.conj[0] && hit.node.conj[0].head ? hit.node.conj[0] : null);
          const span = hit.i - (i + 1);
          const head = node && node.head && node.head[0];
          const meta = { habitat: 1, region: 1, area: 1, place: 1, part: 1, order: 1, family: 1, group: 1, species: 1, member: 1, kind: 1, form: 1, name: 1, type: 1, class: 1 };
          if (node && head && !meta[head] && (!best || span > best.span)) best = { span: span, node: node };
        });
        if (best) return best.node.det || best.node.plural ? best.node : Object.assign({ det: 'a' }, best.node);
      }
    }
    return null;
  }
  function havePhrase(text, forge) {
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    let clause = null;
    try { clause = Q && Q.clause ? Q.clause(text, forge) : null; } catch (e) { clause = null; }
    const verb = clause && ((clause.verb && clause.verb.lemma) || clause.kriya);
    if (verb !== 'have') return null;
    const karma = clause.roles && clause.roles.karma;
    const head = karma && (Array.isArray(karma.head) ? karma.head : (karma.head ? [karma.head] : []));
    if (!head || !head.length) return null;
    const meta = { habitat: 1, region: 1, area: 1, place: 1, part: 1, order: 1, family: 1, group: 1, species: 1, member: 1, kind: 1, form: 1, name: 1, type: 1, class: 1 };
    if (meta[String(head[0] || '').toLowerCase()]) return null;
    return karma;
  }
  function verbMotion(lex, lemma) {
    const sense = ((lex && lex.senses && lex.senses(lemma)) || []).find(s => s && s.pos === 'v');
    return !!(sense && (sense.lexname === 'verb.motion' || sense.lexname === 'verb.contact'));
  }
  function actionsOf(texts, forge) {
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    const lex = forge && forge.lexicon;
    const motion = [];
    const other = [];
    function add(stem, onlyMotion) {
      if (!stem || stem === 'be' || stem === 'have' || stem === 'do' || stem === 'include' || stem === 'consist' || stem === 'use' || stem === 'follow') return;
      const moves = verbMotion(lex, stem);
      if (onlyMotion && !moves) return;
      const list = moves ? motion : other;
      if (motion.indexOf(stem) < 0 && other.indexOf(stem) < 0) list.push(stem);
    }
    const meta = { habitat: 1, region: 1, area: 1, place: 1, part: 1, order: 1, family: 1, group: 1, species: 1, member: 1, kind: 1, form: 1, name: 1, type: 1, class: 1 };
    function physical(head) {
      if (!head || meta[head] || !lex || !lex.hasPos || !lex.hasPos(head, 'n')) return '';
      const kind = lex.lexnameOf ? String(lex.lexnameOf(head) || '') : '';
      return (kind === 'noun.substance' || kind === 'noun.location' || kind === 'noun.object' || kind === 'noun.body' || kind === 'noun.food' || kind === 'noun.animal') ? kind : '';
    }
    (texts || []).forEach(text => {
      const words = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
      words.forEach((w, index) => {
        const stem = ingStem(w, lex);
        let next = words[index + 1] || '';
        if (next.endsWith('s') && lex && lex.hasPos && !lex.hasPos(next, 'n') && lex.hasPos(next.slice(0, -1), 'n')) next = next.slice(0, -1);
        const nextNoun = next && ((lex.senses(next) || []).find(s => s && s.pos === 'n'));
        const modifiesAnimal = !!(nextNoun && nextNoun.lexname === 'noun.animal');
        if (stem && verbMotion(lex, stem) && modifiesAnimal) add(stem, false);
        else if (stem && index > 0 && physical(words[index - 1])) add(stem, false);
        else if (!stem && lex && lex.hasPos && lex.hasPos(w, 'v') && verbMotion(lex, w)) {
          const first = (lex.senses(w) || [])[0];
          if (first && first.pos === 'n') return;
          const medium = mediumOf(lex, w, 0);
          if (medium && (medium.kind === 'noun.substance' || medium.kind === 'noun.object')) add(w, true);
        }
      });
      let clause = null;
      try { clause = Q && Q.clause ? Q.clause(text, forge) : null; } catch (e) { clause = null; }
      const verb = clause && ((clause.verb && clause.verb.lemma) || clause.kriya);
      if (!verb || !verbMotion(lex, verb)) return;
      const karma = clause.roles && clause.roles.karma;
      const khead = karma && (Array.isArray(karma.head) ? karma.head[0] : karma.head);
      const adjunct = (clause.adj || []).some(a => a && a.np && physical(Array.isArray(a.np.head) ? a.np.head[0] : a.np.head));
      if (physical(khead) || adjunct || mediumOf(lex, verb, 0)) add(verb, true);
    });
    return motion.concat(other).slice(0, 3);
  }
  function modifierVerbs(texts, forge) {
    const lex = forge && forge.lexicon;
    const found = [];
    (texts || []).forEach(text => {
      const words = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
      words.forEach((w, index) => {
        const stem = ingStem(w, lex);
        if (!stem || !verbMotion(lex, stem) || found.indexOf(stem) >= 0) return;
        let next = words[index + 1] || '';
        if (next.endsWith('s') && lex && lex.hasPos && !lex.hasPos(next, 'n') && lex.hasPos(next.slice(0, -1), 'n')) next = next.slice(0, -1);
        const noun = next && ((lex.senses(next) || []).find(s => s && s.pos === 'n'));
        if (noun && noun.lexname === 'noun.animal') found.push(stem);
      });
    });
    return found;
  }
  function nounHead(text) {
    return String(text || '').toLowerCase().replace(/^(?:a|an|the)\s+/, '').split(/[^a-z0-9.]+/).filter(Boolean);
  }
  function verbStance(lex, lemma) {
    const sense = ((lex && lex.senses && lex.senses(lemma)) || []).find(s => s && s.pos === 'v' && s.gloss);
    const gloss = String(sense && sense.gloss || '').toLowerCase();
    if (/\bwalk\b/.test(gloss) && /\b(shallow|bottom)\b/.test(gloss)) return 'bottom';
    if (/\bafloat\b/.test(gloss) || /\bnot sink\b/.test(gloss)) return 'surface';
    if (/\bplunge\b/.test(gloss) || /\bdrop steeply\b/.test(gloss)) return 'under';
    return '';
  }
  function storySim(sim, events, lex) {
    const outcome = sim && (sim.outcome || (sim.run && sim.run.outcome));
    if (outcome !== 'float' && outcome !== 'sink' && outcome !== 'suspend') return null;
    const ms = (sim && (sim.measurements || (sim.run && sim.run.measurements))) || {};
    const problem = (sim && sim.problem) || {};
    const fluid = nounHead(ms.fluid || problem.fluid || '');
    const who = nounHead(ms.patient || problem.patient || '');
    if (!fluid.length || !who.length) return null;
    const past = { tense: 'past', pol: 'pos', mod: 'asserted' };
    const where = { det: 'the', head: fluid };
    const blob = (events || []).join(' ').toLowerCase();
    const wading = /\bwaded\b/.test(blob);
    const before = wading ? '' : say({ subj: { det: 'the', head: who }, verb: Object.assign({ lemma: 'be' }, past), pred: { prep: 'out of', np: where } });
    const effect = say({
      subj: { det: 'the', head: who },
      verb: Object.assign({ lemma: wading ? 'stand' : (outcome === 'suspend' ? 'hang' : outcome) }, past),
      adj: [{ prep: 'in', np: where }]
    });
    const side = outcome === 'float' ? 'below' : outcome === 'sink' ? 'above' : '';
    const whyClause = side ? {
      subj: { det: 'the', head: ['density'], of: { det: 'the', head: who } },
      verb: Object.assign({ lemma: 'be' }, past),
      pred: { prep: side, np: { det: 'the', head: ['density'], of: { det: 'the', head: fluid } } }
    } : null;
    const why = whyClause ? say({
      subj: { det: 'the', head: who },
      verb: Object.assign({ lemma: wading ? 'stand' : (outcome === 'suspend' ? 'hang' : outcome) }, past),
      adj: [{ prep: 'in', np: where }],
      sub: { conj: 'because', clause: whyClause }
    }) : effect;
    let figure = '';
    if (typeof ms.rho_lo === 'number' && typeof ms.rho_hi === 'number') {
      figure = say({
        subj: { det: 'the', head: who },
        verb: Object.assign({ lemma: 'have' }, past),
        roles: { karma: { det: 'a', head: ['density'] } },
        adj: [{ prep: 'from', np: { head: [String(ms.rho_lo)] } }, { prep: 'to', np: { head: [String(ms.rho_hi), 'kilograms'] } }, { prep: 'per', np: { head: ['cubic', 'meter'] } }]
      });
    } else if (typeof ms.rho_body === 'number') {
      figure = say({
        subj: { det: 'the', head: who },
        verb: Object.assign({ lemma: 'have' }, past),
        roles: { karma: { det: 'a', head: ['density', 'of', String(ms.rho_body), 'kilograms', 'per', 'cubic', 'meter'] } }
      });
    }
    const depth = (ms.depth_vs_leg === 'below' || ms.depth_vs_leg === 'above') ? say({
      subj: { det: 'the', head: ['depth'] },
      verb: Object.assign({ lemma: 'be' }, past),
      pred: { prep: ms.depth_vs_leg, np: { det: 'the', head: ['length'], of: { det: 'the', head: ['leg'] } } }
    }) : '';
    const frac = ms.submerged_fraction;
    const after = wading ? '' : ((typeof frac === 'number' && frac > 0 && frac < 1)
      ? say({ subj: { head: [String(frac)], of: { det: 'the', head: who } }, verb: Object.assign({ lemma: 'be' }, past), pred: { prep: 'in', np: where } })
      : '');
    const lines = wading ? [depth].filter(Boolean) : [why || effect, figure, depth, after].filter(Boolean);
    return { before: before, lines: lines, cause: wading ? null : whyClause };
  }
  function liquidNoun(lex, noun) {
    if (!lex || !lex.senses || !noun) return '';
    const gloss = String((((lex.senses(noun) || []).find(s => s && s.pos === 'n' && s.gloss)) || {}).gloss || '');
    if (/\bliquid\b/.test(gloss)) return noun;
    const words = gloss.toLowerCase().match(/[a-z]+/g) || [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (!lex.hasPos || !lex.hasPos(w, 'n') || w === noun) continue;
      const inner = String((((lex.senses(w) || []).find(s => s && s.pos === 'n' && s.gloss)) || {}).gloss || '');
      if (/\bliquid\b/.test(inner)) return w;
    }
    return '';
  }
  function argumentOf(texts, verb, forge) {
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    const lex = forge && forge.lexicon;
    let compound = null;
    let place = null;
    (texts || []).forEach(text => {
      const words = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
      for (let i = 1; i < words.length; i++) {
        if (ingStem(words[i], lex) !== verb || !lex || !lex.hasPos || !lex.hasPos(words[i - 1], 'n')) continue;
        const kind = lex.lexnameOf ? String(lex.lexnameOf(words[i - 1]) || '') : '';
        if (kind !== 'noun.food' && kind !== 'noun.animal' && kind !== 'noun.substance' && kind !== 'noun.object' && kind !== 'noun.body') continue;
        compound = { det: 'a', head: [words[i - 1]] };
      }
      let clause = null;
      try { clause = Q && Q.clause ? Q.clause(text, forge) : null; } catch (e) { clause = null; }
      const preps = { in: 1, on: 1, into: 1, through: 1, over: 1 };
      ((clause && clause.parsed !== false && clause.adj) || []).forEach(adj => {
        if (!adj || !preps[adj.prep] || !adj.np) return;
        const head = Array.isArray(adj.np.head) ? adj.np.head[0] : adj.np.head;
        if (!head || !lex || !lex.hasPos || !lex.hasPos(head, 'n')) return;
        if ({ habitat: 1, region: 1, area: 1, place: 1, part: 1, order: 1, family: 1, group: 1, species: 1, member: 1, kind: 1, form: 1, name: 1, type: 1, class: 1 }[head]) return;
        const kind = lex.lexnameOf ? String(lex.lexnameOf(head) || '') : '';
        if (kind !== 'noun.substance' && kind !== 'noun.location' && kind !== 'noun.object' && kind !== 'noun.body') return;
        if (!place || kind === 'noun.substance') place = { prep: adj.prep, kind: kind, np: { det: adj.np.det || 'the', head: [head], plural: !!adj.np.plural } };
      });
      const karma = clause && clause.roles && clause.roles.karma;
      const khead = karma && (Array.isArray(karma.head) ? karma.head[0] : karma.head);
      const kverb = clause && ((clause.verb && clause.verb.lemma) || clause.kriya);
      if (kverb === verb && khead && lex && lex.hasPos && lex.hasPos(khead, 'n') && !compound) {
        const kind = lex.lexnameOf ? String(lex.lexnameOf(khead) || '') : '';
        if (kind === 'noun.food' || kind === 'noun.animal' || kind === 'noun.substance' || kind === 'noun.object' || kind === 'noun.body') compound = karma.det ? karma : Object.assign({ det: 'a' }, karma);
      }
    });
    return { compound: compound, place: place };
  }
  function eventPlan(topic, clauses, forge) {
    const lex = forge && forge.lexicon;
    const head = wordsOf(topic);
    if (!head.length) return { sentences: [], question: '' };
    const rows = clauses || [];
    const glossTexts = rows.filter(row => !(row && row.open)).map(row => String(row && row.text || row || ''));
    const openTexts = rows.filter(row => row && row.open).map(row => String(row.text || ''));
    const texts = glossTexts.concat(openTexts);
    const verbs = actionsOf(glossTexts, forge).concat(modifierVerbs(openTexts, forge)).filter((verb, index, all) => all.indexOf(verb) === index).slice(0, 5);
    let instrument = null;
    texts.forEach(text => { if (!instrument) instrument = havePhrase(text, forge); });
    if (!instrument) instrument = instrumentFrom(texts, forge);
    const held = instrument ? say({
      subj: { det: 'the', head: head },
      verb: { lemma: 'have', tense: 'past', pol: 'pos', mod: 'asserted' },
      roles: { karma: instrument }
    }) : '';
    let question = '';
    const shared = argumentOf(texts, '', forge).place;
    const settingPrep = shared && (shared.prep === 'through' || shared.prep === 'into') ? 'in' : (shared && shared.prep);
    const setting = shared ? say({ subj: { det: 'the', head: head }, verb: { lemma: 'be', tense: 'past', pol: 'pos', mod: 'asserted' }, pred: { prep: settingPrep, np: shared.np } }) : '';
    function actionLine(verb, neighbour) {
      const moves = verbMotion(lex, verb);
      const medium = moves ? mediumOf(lex, verb, 0) : null;
      const arg = argumentOf(texts, verb, forge);
      const place = arg.place || (moves ? shared : null);
      const clause = {
        subj: { det: 'the', head: head },
        verb: { lemma: verb, tense: 'past', pol: 'pos', mod: 'asserted' }
      };
      if (medium && medium.noun) {
        const np = { det: 'the', head: [medium.noun] };
        if (medium.prep) clause.adj = [{ prep: medium.prep, np: np }];
        else clause.roles = { karma: np };
      } else if (!moves && arg.compound) {
        clause.roles = { karma: arg.compound };
      } else if (place) {
        clause.adj = [{ prep: place.prep, np: place.np }];
      } else if (arg.compound) {
        clause.roles = { karma: arg.compound };
      } else if (neighbour) {
        clause.adj = [{ prep: 'near', np: { det: 'the', head: [neighbour] } }];
      }
      const named = (medium && medium.noun) || (place && place.np && place.np.head && place.np.head[0]) || '';
      const fluid = liquidNoun(lex, named);
      if (!question && fluid) question = 'What happens if I put the ' + head.join(' ') + ' in the ' + fluid + '?';
      return say(clause);
    }
    const neighbours = sisters(lex, head[0], 4);
    const kind = kindOf(lex, head[0]);
    const branches = [];
    const orders = [verbs.slice()];
    if (verbs.length > 1) orders.push(verbs.slice().reverse());
    if (verbs.length > 2) orders.push(verbs.slice(1).concat(verbs.slice(0, 1)));
    orders.forEach((order, oi) => {
      (neighbours.length ? neighbours : ['']).forEach((neighbour, ni) => {
        if (ni > 2) return;
        const kindLine = kind ? say({ subj: { det: 'the', head: head }, verb: { lemma: 'be', tense: 'past', pol: 'pos', mod: 'asserted' }, pred: { type: 'np', np: { det: 'a', head: wordsOf(kind) } } }) : '';
        const meet = neighbour ? say({ subj: { det: 'the', head: head }, verb: { lemma: 'meet', tense: 'past', pol: 'pos', mod: 'asserted' }, roles: { karma: { det: 'a', head: [neighbour] } } }) : '';
        const turn = neighbour && order.length > 1 ? say({
          subj: { det: 'the', head: [neighbour] },
          verb: { lemma: order[order.length - 1], tense: 'past', pol: 'pos', mod: 'asserted' },
          adj: shared ? [{ prep: shared.prep, np: shared.np }] : undefined
        }) : '';
        const ending = shared && setting ? '' : (shared ? say({ subj: { det: 'the', head: head }, verb: { lemma: 'be', tense: 'past', pol: 'pos', mod: 'asserted' }, pred: { prep: shared.prep, np: shared.np } }) : '');
        const actions = order.map(verb => actionLine(verb, neighbour)).filter(Boolean);
        const sentences = [setting, kindLine, held, meet].concat(actions).concat([turn, ending]).filter(Boolean);
        const kept = consistentLines(sentences, lex);
        if (!kept.length) return;
        const grounded = kept.filter(text => /\b(in|on|near|with|through|a|the)\b/.test(text)).length;
        const verbsGrounded = order.filter(verb => kept.some(text => text.toLowerCase().indexOf(verb.replace(/e$/, '')) >= 0 || text.toLowerCase().indexOf(verb) >= 0)).length;
        const score = verbsGrounded * 4 + grounded + (question ? 3 : 0) + (neighbour ? 1 : 0);
        branches.push({ id: 'b' + oi + '-' + ni, sentences: kept, question: question, verb: order[0] || '', neighbour: neighbour, score: score, used: order.slice() });
      });
    });
    branches.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const best = branches[0] || { sentences: [setting, held].filter(Boolean), question: question, verb: verbs[0] || '', used: verbs.slice(), neighbour: '' };
    lastStory = { topic: topic, clauses: rows, forge: forge, branch: Object.assign({}, best, { neighboursUsed: best.neighbour ? [best.neighbour] : [] }), verbs: verbs, neighbours: neighbours };
    const told = withPronouns(topic, best.sentences, forge);
    return { sentences: told, question: best.question || question, verb: best.verb || '', medium: null, branch: best.id, score: best.score, paragraphs: paragraphOf(told) };
  }
  let lastStory = null;
  function headOf(np) {
    if (!np) return '';
    if (np.head) return Array.isArray(np.head) ? String(np.head[np.head.length - 1] || np.head[0] || '') : String(np.head);
    if (np.conj && np.conj[0]) return headOf(np.conj[0]);
    return String(np.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)[0] || '';
  }
  function npKeep(np) {
    if (!np) return null;
    if (np.conj && np.conj.length) {
      return { conj: np.conj.map(npKeep).filter(Boolean), op: np.op || 'and', plural: true, text: np.text || '' };
    }
    const head = Array.isArray(np.head) ? np.head.map(String) : String(np.head || '').split(/\s+/).filter(Boolean);
    const text = String(np.text || '').replace(/^(the|a|an)\s+/i, '').trim();
    const rawSurface = Array.isArray(np.surface) ? np.surface.slice() : (text ? text.split(/\s+/).filter(Boolean) : head.slice());
    const skip = {};
    (np.adjs || []).forEach(adj => { skip[String(adj).toLowerCase()] = 1; });
    let cut = 0;
    while (cut < rawSurface.length - 1 && skip[String(rawSurface[cut]).toLowerCase()]) cut++;
    const surface = rawSurface.slice(cut);
    return {
      det: np.det || null,
      plural: !!np.plural,
      adjs: (np.adjs || []).slice(),
      head: head,
      surface: surface,
      propn: np.propn || null,
      text: np.text || '',
      quant: np.quant || null,
      infinitive: np.infinitive === true
    };
  }
  function grammarNp(np) {
    if (!np) return null;
    if (np.conj && np.conj.length) return { conj: np.conj.map(grammarNp).filter(Boolean), op: np.op || 'and', plural: true };
    if (np.propn) {
      const surface = Array.isArray(np.surface) ? np.surface.filter(Boolean) : [];
      if (surface.length > 1) return { head: surface.map(String), surface: surface.map(String) };
      return { propn: np.propn };
    }
    const head = (np.head && np.head.length) ? np.head.slice() : String(np.text || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!head.length) return null;
    const out = { head: head };
    if (np.adjs && np.adjs.length) out.adjs = np.adjs.slice();
    if (np.plural) {
      out.plural = true;
      out.surface = (np.surface && np.surface.length) ? np.surface.slice() : head.slice();
    } else if (np.surface && np.surface.length) out.surface = np.surface.slice();
    if (np.det) out.det = np.det;
    return out;
  }
  function lexOf(forge) {
    return (forge && forge.lexicon) || (!isNode && root.forge && root.forge.lexicon) || null;
  }
  function knownNoun(lex, noun) {
    const name = String(noun || '').toLowerCase();
    return !!(name && lex && lex.hasPos && lex.hasPos(name, 'n'));
  }
  function nounClass(lex, noun) {
    return lex && lex.lexnameOf ? String(lex.lexnameOf(String(noun || '').toLowerCase()) || '') : '';
  }
  function namedPlace(np, lex) {
    if (!np) return false;
    if (np.propn) return true;
    const noun = headOf(np);
    if (!noun) return false;
    if (/^[A-Z]/.test(String(np.propn || np.head || np.text || ''))) return true;
    return !knownNoun(lex, noun);
  }
  function habitatClass(np, lex) {
    if (!np || namedPlace(np, lex)) return false;
    if (np.conj && np.conj.length) return np.conj.some(part => habitatClass(part, lex));
    const noun = headOf(np).toLowerCase();
    const klass = nounClass(lex, noun);
    if (!noun || klass === 'noun.animal' || klass === 'noun.person' || klass === 'noun.food' || klass === 'noun.artifact') return false;
    return klass === 'noun.location' || klass === 'noun.object' || klass === 'noun.plant' || klass === 'noun.substance' || knownNoun(lex, noun);
  }
  function threatNoun(np, lex) {
    const noun = headOf(np).toLowerCase();
    const klass = nounClass(lex, noun);
    return noun === 'predator' || klass === 'noun.animal' || klass === 'noun.person';
  }
  function verbSenses(lex, lemma) {
    return ((lex && lex.senses && lex.senses(lemma)) || []).filter(s => s && s.pos === 'v');
  }
  function verbFrames(lex, lemma) {
    const FR = lex && lex.wn && lex.wn.core && lex.wn.core.meta && lex.wn.core.meta.verb_frames;
    if (!FR) return [];
    const seen = {};
    const out = [];
    verbSenses(lex, lemma).forEach(sense => {
      (sense.frames || []).forEach(id => {
        const text = FR[id];
        if (text && !seen[text]) { seen[text] = 1; out.push(text); }
      });
    });
    return out;
  }
  function glossWords(lex, lemma) {
    const words = {};
    verbSenses(lex, lemma).forEach(sense => {
      String(sense.gloss || '').toLowerCase().split(/[^a-z]+/).filter(Boolean).forEach(word => { words[word] = 1; });
    });
    return words;
  }
  function namingVerb(lemma) {
    const name = String(lemma || '').toLowerCase();
    return name === 'mean' || name === 'name' || name === 'call' || name === 'derive' || name === 'denote' || name === 'term' || name === 'dub' || name === 'refer';
  }
  function namingSection(section) {
    return /etymolog|nomenclat|^(names?)$/.test(String(section || '').toLowerCase());
  }
  function fleeVerb(lex, lemma) {
    const name = String(lemma || '').toLowerCase();
    if (name === 'flee' || name === 'hide' || name === 'escape') return true;
    const words = glossWords(lex, name);
    return !!(words.flee || words.hide || words.hiding || words.escape || words.away);
  }
  function purposeVerb(adj, lex) {
    if (!adj || adj.prep !== 'to' || !adj.np) return '';
    const lemma = headOf(adj.np).toLowerCase();
    if (!lemma) return '';
    if (adj.np.infinitive) return lemma;
    return lex && lex.hasPos && lex.hasPos(lemma, 'v') && !(lex.hasPos(lemma, 'n') && !adj.np.infinitive) ? lemma : (lex && lex.hasPos && lex.hasPos(lemma, 'v') ? lemma : '');
  }
  function splitPurpose(adjuncts, lex) {
    const own = [];
    let purpose = null;
    (adjuncts || []).forEach(adj => {
      if (!adj) return;
      const verb = purposeVerb(adj, lex);
      if (verb) { purpose = { action: verb, adjuncts: [] }; return; }
      if (purpose) purpose.adjuncts.push(adj);
      else own.push(adj);
    });
    return { own: own, purpose: purpose };
  }
  function complementOk(lex, verb, prep, np) {
    if (!prep || !np) return true;
    if (prep === 'from' && threatNoun(np, lex) && !fleeVerb(lex, verb)) return false;
    const frames = verbFrames(lex, verb);
    if (!frames.length) return true;
    if (prep === 'from' || prep === 'to' || prep === 'in' || prep === 'on' || prep === 'into' || prep === 'through') {
      return frames.some(frame => frame.indexOf('PP') >= 0 || frame.indexOf('something') >= 0 || frame.indexOf('somebody') >= 0) || fleeVerb(lex, verb);
    }
    return true;
  }
  function frameFromClause(topic, text, clause, row, forge) {
    const lex = lexOf(forge);
    const verb = String((clause && ((clause.verb && clause.verb.lemma) || clause.kriya)) || '').toLowerCase();
    if (!verb || namingVerb(verb)) return null;
    let agent = headOf(clause.kartr || clause.subj) || String(topic || '');
    if (agent === 'they' || agent === 'it' || agent === 'these' || agent === 'those') agent = String(topic || agent);
    const patientNp = npKeep(clause.karma || (clause.roles && clause.roles.karma));
    const patient = headOf(patientNp);
    const split = splitPurpose((clause.adj || clause.adjuncts || []).filter(Boolean), lex);
    const adjuncts = split.own;
    let location = '';
    let locationNp = null;
    let time = '';
    let prep = '';
    let placeRank = 0;
    adjuncts.forEach(adj => {
      const role = String(adj.role || '');
      const noun = headOf(adj.np);
      if (!noun || noun === 'non-stop' || noun === 'about' || noun === 'nonstop') return;
      if (role === 'kala' || adj.prep === 'during' || noun === 'spring' || noun === 'summer' || noun === 'autumn' || noun === 'winter' || noun === 'night' || noun === 'day' || noun === 'morning' || noun === 'evening') { time = noun; return; }
      const prepNow = String(adj.prep || '');
      let rank = 0;
      if (role === 'adhikarana' || prepNow === 'in' || prepNow === 'on' || prepNow === 'at' || prepNow === 'into' || prepNow === 'through') rank = 3;
      else if (prepNow === 'to') rank = 2;
      else if (prepNow === 'from' || role === 'apadana') rank = (verb === 'migrate' || verb === 'move' || verb === 'flee' || verb === 'come') ? 1 : 0;
      else if (prepNow) rank = 1;
      if (rank > placeRank) {
        placeRank = rank;
        location = noun;
        locationNp = npKeep(adj.np);
        prep = prepNow || 'in';
      }
    });
    const on = adjuncts.find(adj => adj && (adj.prep === 'on' || adj.prep === 'of' || adj.prep === 'for') && headOf(adj.np));
    let foodNp = (!patientNp && on && (verb === 'feed' || verb === 'eat' || verb === 'prey' || verb === 'hunt')) ? npKeep(on.np) : patientNp;
    if (!foodNp && (verb === 'feed' || verb === 'eat')) foodNp = foodFromText(text, forge);
    if (!foodNp && verb === 'lay') {
      const eggs = adjuncts.find(adj => adj && headOf(adj.np) === 'egg');
      if (eggs) foodNp = npKeep(eggs.np);
    }
    const food = headOf(foodNp) || patient;
    if (!location && (verb === 'live' || verb === 'dwell' || verb === 'inhabit' || verb === 'frequent') && (food || patient)) {
      location = food || patient;
      locationNp = foodNp || patientNp;
      prep = 'in';
    }
    let kind = 'event';
    if ((verb === 'live' || verb === 'dwell' || verb === 'inhabit' || verb === 'occur' || verb === 'frequent') && (location || food || patient)) kind = 'habitat';
    else if ((verb === 'eat' || verb === 'feed') && food) kind = 'diet';
    else if (verb === 'prey' || verb === 'hunt') kind = agent && agent !== topic && agent !== topic + 's' ? 'conflict' : 'diet';
    else if (verb === 'migrate' || verb === 'move' || verb === 'winter') kind = 'migration';
    if (kind === 'migration' && !location && food) { location = food; locationNp = foodNp || patientNp; }
    else if (verb === 'nest' || verb === 'breed' || (verb === 'lay' && food === 'egg')) kind = (prep === 'from' || prep === 'across') ? 'range' : 'breeding';
    if (kind === 'habitat' && namedPlace(locationNp || { head: location, propn: location }, lex)) kind = 'range';
    if (location && prep && !complementOk(lex, verb, prep, locationNp || { head: location })) return split.purpose ? { purpose: split.purpose, dropped: true, text: String(text || '') } : null;
    return {
      text: String(text || ''),
      agent: agent,
      action: verb,
      patient: food || patient || '',
      patient_np: foodNp || patientNp,
      infinitive: !!(patientNp && patientNp.infinitive),
      location: location,
      location_np: locationNp,
      prep: prep || 'in',
      time: time,
      kind: kind,
      purpose: split.purpose,
      fact: !!(row && row.fact === true && row.admitted === true),
      single_source: !(row && row.admitted === true),
      imagery: !(row && row.admitted === true)
    };
  }
  function purposeFrame(topic, text, purpose, row) {
    if (!purpose || !purpose.action) return null;
    const from = (purpose.adjuncts || []).find(adj => adj && adj.prep === 'from' && adj.np);
    const place = (purpose.adjuncts || []).find(adj => adj && adj.np && adj.prep && adj.prep !== 'from');
    const locationNp = npKeep((from && from.np) || (place && place.np));
    return {
      text: String(text || '') + ' #' + purpose.action,
      agent: String(topic || ''),
      action: purpose.action,
      patient: '',
      patient_np: null,
      location: headOf(locationNp),
      location_np: locationNp,
      prep: from ? 'from' : ((place && place.prep) || 'in'),
      time: '',
      kind: 'event',
      fact: !!(row && row.fact === true && row.admitted === true),
      single_source: !(row && row.admitted === true),
      imagery: !(row && row.admitted === true)
    };
  }
  function simplifySentences(topic, text, forge) {
    const name = String(topic || '').toLowerCase();
    const lex = forge && forge.lexicon;
    let raw = String(text || '').replace(/\([^)]*\)/g, ' ').replace(/\b\d[\d,]*(?:\.\d+)?\s*(?:km|mi|m|days?)?\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!name || !raw) return [];
    if (raw.toLowerCase().indexOf(name) < 0 && !/^(they|it|its|this|these|those|their)\b/i.test(raw)) return [];
    if (/^its\b/i.test(raw)) raw = 'A ' + name + raw.slice(3);
    const found = raw.match(/\b(?:are|is|can be) found (on|in) ([^.]+)/i);
    if (found) {
      const place = found[2].match(/\b(coasts?|marshes|marsh|bogs?|swamps?|meadows?|rivers?|ponds?|shores?|wetlands?|reeds?|mud)\b/i);
      return ['A ' + name + ' lives ' + found[1].toLowerCase() + ' ' + (place ? place[1] : found[2].replace(/,.*$/, '').replace(/ worldwide.*$/i, ''))];
    }
    if (/^their\b/i.test(raw)) raw = 'A ' + name + raw.slice(5);
    const plural = new RegExp('^(?:the\\s+)?' + name + 's\\b', 'i');
    if (plural.test(raw)) {
      raw = raw.replace(plural, 'A ' + name);
      raw = raw.replace(new RegExp('^(A ' + name + '\\s+(?:usually\\s+)?)([a-z]+)\\b', 'i'), (all, lead, verb) => {
        const G = grammar();
        const third = G && G.inflect ? G.inflect(verb, 'pres3') : '';
        return lead + (third || verb);
      });
    }
    raw = raw.replace(new RegExp('^(?:the\\s+)?' + name + '\\b', 'i'), (/^[aeiou]/i.test(name) ? 'An ' : 'A ') + name);
    if (raw.toLowerCase().indexOf(name) === 0) raw = (/^[aeiou]/i.test(name) ? 'An ' : 'A ') + raw;
    raw = raw.replace(new RegExp('\\b(?:a|an|the)\\s+(?:male|female|young)\\s+(?:[a-z-]+\\s+){0,3}' + name + '\\b', 'i'), (/^[aeiou]/i.test(name) ? 'An ' : 'A ') + name);
    const said = raw.match(new RegExp(name + '\\b[\\s\\S]{0,48}?\\b(fly|flies|flew|migrate|migrates|migrated|nest|nests|nested|feed|feeds|fed|wade|wades|waded)\\b([\\s\\S]*)$', 'i'));
    if (said) raw = ((/^[aeiou]/i.test(name) ? 'An ' : 'A ') + name + ' ' + said[1] + said[2]).split(',')[0];
    const parts = raw.split(/,\s+(?=[a-z]+ing\b)|\s+and\s+(?=(?:[a-z]+ing|feed|feeds|live|lives|breed|breeds|migrate|migrates|nest|nests|eat|eats|wade|wades|hunt|hunts|prey|preys|frequent|frequents)\b)/i);
    return parts.map(part => {
      let piece = part.trim().replace(/[.]+$/, '');
      const ing = piece.match(/^([a-z]+)ing\b(.*)$/i);
      const bare = piece.match(/^(feed|live|breed|migrate|nest|eat|wade|hunt|prey|frequent)(s)?\b(.*)$/i);
      if (ing) {
        const stem = ingStem(ing[1] + 'ing', lex) || (ing[1] + ( /e$/.test(ing[1]) ? '' : 'e'));
        if (namingVerb(stem) || namingVerb(ing[1]) || namingVerb(ing[1] + 'e')) return '';
        piece = 'A ' + name + ' ' + stem + 's' + ing[2];
      } else if (bare) {
        const G = grammar();
        const third = G && G.inflect ? G.inflect(bare[1].toLowerCase(), 'pres3') : bare[1];
        piece = 'A ' + name + ' ' + third + bare[3];
      }
      return piece;
    }).filter(piece => piece.split(/\s+/).length >= 3);
  }
  function foodFromText(text, forge) {
    const G = grammar();
    const lex = lexOf(forge);
    if (!G || !G.tokenize) return null;
    let toks = [];
    try { toks = G.tokenize(String(text || '')) || []; } catch (e) { return null; }
    const words = toks.map(tok => String(tok && (tok.w || tok) || '').toLowerCase());
    const at = words.findIndex(word => word === 'for' || word === 'on');
    if (at < 0) return null;
    const nouns = [];
    for (let i = at + 1; i < words.length; i++) {
      const word = words[i];
      if (!word || word === 'and' || word === 'or') continue;
      const readings = G.lemmatize ? G.lemmatize(word, lex) : [];
      const noun = readings.find(row => row && row.pos === 'n');
      const adj = readings.some(row => row && row.pos === 'a');
      if (adj && !noun) continue;
      if (!noun && lex && lex.hasPos && !lex.hasPos(word, 'n')) break;
      const lemma = noun ? noun.lemma : word;
      const klass = nounClass(lex, lemma);
      if (klass === 'noun.animal' || klass === 'noun.food' || klass === 'noun.plant' || klass === 'noun.substance') nouns.push({ lemma: lemma, surface: word });
      else if (nouns.length) break;
    }
    if (!nouns.length) return null;
    const last = nouns[nouns.length - 1];
    return { head: [last.lemma], plural: last.surface !== last.lemma, surface: [last.surface], text: last.surface };
  }
  function openClause(text, forge) {
    if (!forge || typeof forge.deriveSource !== 'function') return null;
    let d = null;
    try { d = forge.deriveSource(String(text || '').replace(/[.!?]+$/, '') + '.'); } catch (e) { return null; }
    const parses = (d && d.parses) || [];
    const hit = parses.find(row => row && row.node && row.node.clause);
    return hit ? hit.node.clause : null;
  }
  function coveredClause(text, forge, Q) {
    const G = grammar();
    if (!G || !G.Parser || !G.tokenize || !forge || !forge.lexicon) return null;
    let toks = [];
    try { toks = G.tokenize(String(text || '').replace(/[.!?]+$/, '')) || []; } catch (e) { return null; }
    let got = null;
    try { got = G.Parser(toks, forge.lexicon).partial(); } catch (e) { return null; }
    if (!got || got.kind !== 'clause' || !got.i || got.i >= toks.length) return null;
    const span = toks.slice(0, got.i).map(tok => String(tok && (tok.orig || tok.w) || '')).filter(word => word && word !== ',').join(' ');
    if (!span) return null;
    try { return Q && Q.clause ? Q.clause(span + '.', forge) : null; } catch (e) { return null; }
  }
  function dietFromParse(topic, text, clause, row, forge) {
    const lex = lexOf(forge);
    const topicName = String(topic || '').toLowerCase();
    if (!clause || !topicName) return null;
    const dietSense = nounClass(lex, 'diet');
    if (dietSense && dietSense !== 'noun.food') return null;
    let foodNp = null;
    const karma = clause.karma;
    const dietNp = karma && karma.of && String(karma.of.head || '') === 'diet' ? karma.of : (String((clause.kartr && clause.kartr.head) || '') === 'diet' ? clause.kartr : null);
    if (karma && karma.of && String(karma.of.head || '') === 'diet') foodNp = clause.kartr;
    else if (String(clause.kriya || '') === 'consist' && String((clause.kartr && clause.kartr.head) || '') === 'diet') {
      const of = (clause.adj || clause.adjuncts || []).find(adj => adj && adj.prep === 'of' && adj.np);
      foodNp = of && of.np;
    }
    if (!dietNp || !foodNp || !headOf(foodNp)) return null;
    const owner = dietNp.owner && String(dietNp.owner.head || dietNp.owner.text || '').toLowerCase();
    if (owner && owner !== topicName && owner !== topicName + 's') return null;
    const foodClass = nounClass(lex, headOf(foodNp));
    if (foodClass && foodClass !== 'noun.animal' && foodClass !== 'noun.food' && foodClass !== 'noun.plant' && foodClass !== 'noun.substance') return null;
    return {
      text: String(text || ''), agent: topicName, action: 'feed', patient: headOf(foodNp), patient_np: npKeep(foodNp),
      infinitive: false, location: '', location_np: null, prep: 'on', time: '', kind: 'diet', purpose: null,
      fact: !!(row && row.fact === true && row.admitted === true), single_source: !(row && row.admitted === true), imagery: !(row && row.admitted === true)
    };
  }
  function placeFromParse(topic, text, clause, row, action, kind) {
    const topicName = String(topic || '').toLowerCase();
    const loc = (clause.adj || clause.adjuncts || []).find(adj => adj && adj.np && (adj.role === 'adhikarana' || adj.prep === 'on' || adj.prep === 'in' || adj.prep === 'at'));
    if (!loc || !headOf(loc.np)) return null;
    return {
      text: String(text || ''), agent: topicName, action: action, patient: '', patient_np: null, infinitive: false,
      location: headOf(loc.np), location_np: npKeep(loc.np), prep: loc.prep || 'on', time: '', kind: kind, purpose: null,
      fact: !!(row && row.fact === true && row.admitted === true), single_source: !(row && row.admitted === true), imagery: !(row && row.admitted === true)
    };
  }
  function nestFromParse(topic, text, clause, row) {
    if (!clause || String(clause.kriya || '') !== 'be') return null;
    if (String((clause.kartr && clause.kartr.head) || '') !== 'nest') return null;
    return placeFromParse(topic, text, clause, row, 'nest', 'breeding');
  }
  function breedFromParse(topic, text, clause, row) {
    const part = clause && clause.kartr && clause.kartr.partRel;
    if (!part || (part.kriya !== 'breed' && part.kriya !== 'nest')) return null;
    return placeFromParse(topic, text, { adj: part.adj, adjuncts: part.adj }, row, part.kriya, 'breeding');
  }
  function framesOf(topic, clauses, forge) {
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    const frames = [];
    const remember = item => {
      if (!item) return;
      if (frames.every(old => old.text !== item.text && !(old.action === item.action && old.location === item.location && old.patient === item.patient))) frames.push(item);
    };
    (clauses || []).forEach(row => {
      const text = String(row && row.text || row || '').trim();
      if (!text || namingSection(row && row.section)) return;
      const variants = [text].concat(simplifySentences(topic, text, forge));
      variants.forEach(variant => {
        let clause = null;
        try { clause = Q && Q.clause ? Q.clause(variant, forge) : null; } catch (e) { clause = null; }
        if (!clause || clause.parsed === false) clause = openClause(variant, forge) || clause;
        if (!clause || clause.parsed === false) clause = coveredClause(variant, forge, Q) || clause;
        if ((!clause || clause.parsed === false) && variant.indexOf(' and ') > 0) {
          const head = variant.split(' and ')[0];
          try { clause = Q && Q.clause ? Q.clause(head, forge) : clause; } catch (e) { clause = clause; }
          if (!clause || clause.parsed === false) clause = openClause(head, forge) || clause;
        }
        const bits = clause && clause.sentences ? clause.sentences : [clause];
        bits.forEach(bit => {
          if (!bit || bit.parsed === false) return;
          remember(dietFromParse(topic, variant, bit, row, forge));
          remember(nestFromParse(topic, variant, bit, row));
          remember(breedFromParse(topic, variant, bit, row));
          const frame = frameFromClause(String(topic || '').toLowerCase(), variant, bit, row, forge);
          const extra = frame && frame.purpose ? purposeFrame(String(topic || '').toLowerCase(), variant, frame.purpose, row) : null;
          const kept = frame && !frame.dropped ? frame : null;
          [kept, extra].forEach(item => {
            if (!item || item.action === 'be' || item.action === 'have' || item.action === 'tend' || item.action === 'distinguish' || item.action === 'can' || item.action === 'consist' || item.action === 'range' || item.action === 'vary' || item.action === 'know') return;
            if (namingVerb(item.action) || item.action === 'include' || item.action === 'consist' || item.action === 'enjoy' || item.action === 'alter' || item.action === 'record' || item.action === 'distinguish') return;
            if (item.kind === 'event' && !item.location && !item.patient && !item.time) return;
            const agent = String(item.agent || '').toLowerCase();
            const topicName = String(topic || '').toLowerCase();
            if (item.kind !== 'conflict' && agent && topicName && agent !== topicName && agent !== topicName + 's' && agent !== 'they' && agent !== 'it') return;
            remember(item);
          });
        });
      });
    });
    return frames;
  }
  function realizeFrame(topic, frame, link) {
    const head = wordsOf(topic);
    if (!head.length || !frame || !frame.action) return '';
    const past = { tense: 'past', pol: 'pos', mod: 'asserted' };
    const place = (np, noun) => grammarNp(np) || (noun ? (/^[A-Z]/.test(noun) ? { propn: noun } : { det: 'the', head: [noun] }) : null);
    if (frame.kind === 'conflict' && frame.agent && frame.agent !== topic) {
      return say({
        subj: { det: 'a', head: [frame.agent] },
        verb: Object.assign({ lemma: frame.action }, past),
        adj: [{ prep: 'on', np: { det: 'the', head: head } }]
      });
    }
    const clause = { subj: { det: 'the', head: head }, verb: Object.assign({ lemma: frame.action }, past) };
    const food = place(frame.patient_np, frame.patient);
    const where = place(frame.location_np, frame.location);
    if (frame.kind === 'diet' && food) {
      if (frame.action === 'feed') clause.adj = [{ prep: 'on', np: food }];
      else clause.roles = { karma: food };
    } else if ((frame.kind === 'habitat' || frame.kind === 'range') && where) {
      if (frame.action === 'frequent') clause.roles = { karma: where };
      else clause.adj = [{ prep: frame.prep || 'in', np: where }];
      if (frame.time) clause.adj = (clause.adj || []).concat([{ prep: 'during', np: { head: [frame.time] } }]);
    } else {
      if (frame.infinitive && frame.patient) {
        const G = grammar();
        if (!G || !G.CTRL_INF || !G.CTRL_INF.has(frame.action)) return '';
        clause.roles = { karma: { inf: { verb: { lemma: frame.patient, nf: 'inf' } } } };
      } else if (food && frame.patient && frame.patient !== frame.location && frame.patient !== 'south' && frame.patient !== 'north' && frame.patient !== 'east' && frame.patient !== 'west') clause.roles = { karma: food };
      const adj = [];
      const placePrep = (frame.action === 'winter' && (frame.prep === 'from' || frame.prep === 'to')) ? 'in' : (frame.prep || 'in');
      if (where) adj.push({ prep: (frame.location === 'south' || frame.location === 'north' || frame.location === 'east' || frame.location === 'west') ? 'to' : placePrep, np: (frame.location === 'south' || frame.location === 'north' || frame.location === 'east' || frame.location === 'west') ? { det: 'the', head: [frame.location] } : where });
      if (frame.time) adj.push({ prep: frame.time === 'winter' || frame.time === 'spring' || frame.time === 'summer' || frame.time === 'autumn' ? 'in' : 'during', np: { head: [frame.time] } });
      if (adj.length) clause.adj = adj;
    }
    if (frame.time && frame.kind === 'diet') clause.adj = (clause.adj || []).concat([{ prep: 'during', np: { head: [frame.time] } }]);
    if (link && link.clause && link.conj) clause.sub = { conj: link.conj, clause: link.clause };
    return say(clause);
  }
  function pickOne(rows, pred) {
    return (rows || []).find(pred) || null;
  }
  function scenePlan(topic, clauses, forge, frames) {
    const rows = (frames && frames.length) ? frames : framesOf(topic, clauses, forge);
    if (!rows.length) return eventPlan(topic, clauses, forge);
    const lex = forge && forge.lexicon;
    const habitat = rows.filter(frame => frame.kind === 'habitat' && habitatClass(frame.location_np || { head: frame.location }, lex));
    const range = rows.filter(frame => frame.kind === 'range');
    const diet = rows.filter(frame => frame.kind === 'diet');
    const breeding = rows.filter(frame => frame.kind === 'breeding');
    const migration = rows.filter(frame => frame.kind === 'migration');
    const conflict = rows.filter(frame => frame.kind === 'conflict');
    const flee = rows.filter(frame => fleeVerb(lex, frame.action));
    const events = rows.filter(frame => frame.kind === 'event' && frame.action !== 'consist' && frame.action !== 'enjoy' && frame.action !== 'alter' && frame.action !== 'record' && frame.action !== 'distinguish' && !fleeVerb(lex, frame.action) && (verbMotion(lex, frame.action) || frame.patient || frame.location));
    const setting = pickOne(habitat, frame => frame.location) || null;
    const nest = breeding[0] || null;
    const meal = diet[0] || null;
    const turn = conflict[0] || null;
    const hide = flee[0] || null;
    const ending = migration[0] || events.filter(frame => headOf(frame.location_np || { head: frame.location }) !== 'area')[0] || null;
    const orders = [
      [setting, nest, meal, hide ? null : turn, hide, ending].filter(Boolean),
      [setting, meal, nest, hide, hide ? null : turn, ending].filter(Boolean),
      habitat.concat(breeding, diet, flee, conflict, migration, events)
    ];
    const branches = [];
    orders.forEach((order, oi) => {
      const used = [];
      const sentences = [];
      order.forEach(frame => {
        if (!frame || used.indexOf(frame.text) >= 0) return;
        if (sentences.length >= 5) return;
        let link = null;
        if (hide && turn && frame === hide && sentences.length) {
          const cause = {
            subj: { det: 'a', head: [turn.agent || 'predator'] },
            verb: { lemma: turn.action, tense: 'past', pol: 'pos', mod: 'asserted' },
            adj: [{ prep: 'on', np: { det: 'the', head: wordsOf(topic) } }]
          };
          link = { conj: 'because', clause: cause };
        } else if (ending && frame === ending && frame.time && sentences.length) {
          link = null;
        }
        const line = realizeFrame(topic, frame, link);
        if (!line) return;
        used.push(frame.text);
        if (link && turn) used.push(turn.text);
        sentences.push(line);
      });
      const kept = consistentLines(sentences, lex);
      if (!kept.length) return;
      let chain = 1;
      for (let i = 1; i < order.length; i++) {
        const prev = order[i - 1];
        const cur = order[i];
        if (prev && cur && (prev.location && prev.location === cur.location || prev.patient && prev.patient === cur.patient || prev.kind !== cur.kind)) chain += 1;
      }
      const arc = (setting ? 3 : 0) + (turn || hide ? 3 : 0) + (ending ? 2 : 0) + (kept.some(text => text.toLowerCase().indexOf('because') >= 0 || text.toLowerCase().indexOf('when ') >= 0) ? 3 : 0);
      const score = kept.length + chain * 3 + arc + (habitat.length ? 2 : 0) + (diet.length ? 2 : 0) + (conflict.length ? 2 : 0);
      branches.push({ id: 's' + oi, sentences: kept, score: score, used: used, frames: order, question: '' });
    });
    branches.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    const arc = branches.find(branch => branch.id === 's0' && branch.sentences.length >= 2);
    const best = arc || branches[0];
    if (!best) return eventPlan(topic, clauses, forge);
    const fluid = rows.map(frame => frame.location).find(name => liquidNoun(lex, name));
    const question = fluid ? 'What happens if I put the ' + wordsOf(topic).join(' ') + ' in the ' + fluid + '?' : '';
    lastStory = { topic: topic, clauses: clauses, forge: forge, frames: rows, branch: { sentences: best.sentences, used: best.used.concat(best.frames.map(frame => frame && frame.action).filter(Boolean)), neighboursUsed: [], question: question }, verbs: rows.map(frame => frame.action), neighbours: sisters(lex, topic, 4) };
    const told = withPronouns(topic, best.sentences, forge);
    return { sentences: told, question: question, verb: (best.frames[0] && best.frames[0].action) || '', medium: null, branch: best.id, score: best.score, paragraphs: paragraphOf(told), frames: rows };
  }
  function paragraphOf(sentences) {
    const rows = (sentences || []).filter(Boolean);
    if (rows.length <= 2) return rows.length ? [rows.join(' ')] : [];
    const first = Math.max(1, Math.floor(rows.length / 3));
    const second = Math.max(first + 1, Math.floor((rows.length * 2) / 3));
    return [rows.slice(0, first).join(' '), rows.slice(first, second).join(' '), rows.slice(second).join(' ')].filter(Boolean);
  }
  function continueStory(topic, clauses, forge, sims) {
    const prior = lastStory && (!topic || lastStory.topic === topic) ? { topic: lastStory.topic, clauses: lastStory.clauses, forge: lastStory.forge, frames: (lastStory.frames || []).slice(), branch: { sentences: (lastStory.branch.sentences || []).slice(), used: (lastStory.branch.used || []).slice(), neighboursUsed: (lastStory.branch.neighboursUsed || []).slice(), question: lastStory.branch.question }, verbs: (lastStory.verbs || []).slice(), neighbours: (lastStory.neighbours || []).slice() } : null;
    const plan = eventPlan(topic || (prior && prior.topic), clauses || (prior && prior.clauses) || [], forge || (prior && prior.forge));
    if (!prior || !prior.branch) return plan;
    const next = [];
    const lex = forge && forge.lexicon;
    (sims || []).forEach(sim => {
      const built = storySim(sim, prior.branch.sentences || [], lex);
      (built && built.lines || []).forEach(text => {
        if (text && next.indexOf(text) < 0 && !(prior.branch.sentences || []).some(old => old === text)) next.push(text);
      });
    });
    const unusedFrames = ((prior.frames || lastStory && lastStory.frames) || []).filter(frame => frame && (prior.branch.used || []).indexOf(frame.text) < 0);
    if (!next.length && unusedFrames.length) {
      const habitat = ((prior.frames || [])).find(frame => frame && frame.kind === 'habitat' && habitatClass(frame.location_np || { head: frame.location }, lex));
      let frame = unusedFrames[0];
      if (frame && headOf(frame.location_np || { head: frame.location }) === 'area' && habitat) frame = Object.assign({}, frame, { location: habitat.location, location_np: habitat.location_np, prep: habitat.prep || 'in' });
      const line = realizeFrame(topic || prior.topic, frame);
      if (line) next.push(line);
    }
    const unused = (prior.verbs || []).filter(verb => (prior.branch.used || []).indexOf(verb) < 0);
    if (!next.length && unused.length) {
      const verb = unused[0];
      const frame = ((prior.frames || [])).find(item => item && item.action === verb);
      const line = frame ? realizeFrame(topic || prior.topic, frame) : '';
      if (line) next.push(line);
    }
    if (!next.length) {
      const last = String((prior.branch.sentences || []).slice(-1)[0] || '').toLowerCase();
      let line = '';
      if (/\bwaded\b/.test(last)) line = say({ subj: { pron3: 'it', feats: { p: 3, n: 'sg', g: 'n' } }, verb: { lemma: 'stand', tense: 'past', pol: 'pos', mod: 'asserted' }, adj: [{ prep: 'in', np: { det: 'the', head: ['water'] } }] });
      else if (/\bdived\b/.test(last)) line = say({ subj: { pron3: 'it', feats: { p: 3, n: 'sg', g: 'n' } }, verb: { lemma: 'go', tense: 'past', pol: 'pos', mod: 'asserted' }, adj: [{ prep: 'under', np: { det: 'the', head: ['water'] } }] });
      else if (/\bate\b/.test(last)) line = say({ subj: { pron3: 'it', feats: { p: 3, n: 'sg', g: 'n' } }, verb: { lemma: 'swim', tense: 'past', pol: 'pos', mod: 'asserted' }, adj: [{ prep: 'on', np: { det: 'the', head: ['water'] } }] });
      if (line) next.push(line);
    }
    if (!next.length && !(prior.frames && prior.frames.length)) {
      const seen = {};
      (prior.branch.neighboursUsed || []).forEach(name => { seen[name] = 1; });
      const neighbour = (prior.neighbours || []).find(name => name && !seen[name]);
      if (neighbour) next.push(say({ subj: { pron3: 'it', feats: { p: 3, n: 'sg', g: 'n' } }, verb: { lemma: 'meet', tense: 'past', pol: 'pos', mod: 'asserted' }, roles: { karma: { det: 'a', head: [neighbour] } } }));
    }
    const sentences = withPronouns(topic, (prior.branch.sentences || []).concat(consistentLines(next, lex)), forge);
    lastStory = { topic: plan.topic || topic, clauses: clauses, forge: forge, frames: prior.frames || [], branch: { sentences: sentences, used: (prior.branch.used || []).concat(unusedFrames.slice(0, 1).map(frame => frame.text)).concat(unused.slice(0, 1)), neighboursUsed: (prior.branch.neighboursUsed || []).concat(next.length ? [(prior.neighbours || []).find(name => next.join(' ').indexOf(name) >= 0) || ''] : []).filter(Boolean), question: plan.question }, verbs: prior.verbs, neighbours: prior.neighbours };
    return { sentences: sentences, question: plan.question, verb: plan.verb, medium: null, branch: plan.branch, paragraphs: paragraphOf(sentences) };
  }
  function narrate(topic, found, clauses) {
    return prose(topic, clauses, null);
  }
  function imagine(topic, laws, clauses) {
    const found = search(laws || [], { object: topic });
    return {
      label: 'imagined', imagined: true, fact: false, may_store_as_fact: false, taint: 'sandbox', stored: false,
      story: narrate(topic, found, clauses), expression: found.best && found.best.expression || null,
      scenes: (found.scenes || []).length, question: (questions(found)[0] || {}).question || null, calls_llm: false
    };
  }
  function resolve(gap) {
    const probe = gap && gap.probe;
    if (!probe) return { ok: false, fact: false, may_store_as_fact: false, calls_llm: false };
    let value = typeof probe.value === 'number' ? probe.value : null;
    let method = 'simulator';
    if (probe.kind === 'circuit' && probe.ask && isNode) {
      try {
        const cp = require('child_process');
        const path = require('path');
        const rootDir = path.join(__dirname, '..');
        const py = 'import json,sys\nfrom rmc_engine_v1.sim_device import plan, solve\nq=json.load(sys.stdin)["q"]\np=plan(q)\nout={"ok": bool(p.get("ok")), "solver": p.get("solver"), "reason": p.get("reason")}\n\nif p.get("ok"):\n    s=solve(p)\n    out["measurements"]=s.get("measurements") or {}\n    out["outcome"]=s.get("outcome")\nprint(json.dumps(out))\n';
        const env = Object.assign({}, process.env, { PYTHONPATH: [path.join(rootDir, 'engine'), rootDir, path.join(rootDir, '_mathlibs')].join(path.delimiter) });
        const proc = cp.spawnSync('python3', ['-c', py], { input: JSON.stringify({ q: probe.ask }), cwd: rootDir, env: env, encoding: 'utf8', maxBuffer: 1 << 22, timeout: 60000 });
        if (proc.status === 0) {
          const row = JSON.parse(String(proc.stdout || '').trim().split('\n').pop());
          const measured = row && row.measurements && row.measurements.source_current_a;
          if (typeof measured === 'number') { value = measured; method = 'simulate'; }
        }
      } catch (e) { /* the expression value remains the reading */ }
    }
    const output = Array.isArray(probe.output) && probe.output.length ? probe.output : ['value'];
    const reply = typeof value === 'number' ? resultSentence(output, value, probe.unit) : '';
    return {
      ok: !!reply, question: gap.question, reply: reply || null, method: method,
      fact: false, may_store_as_fact: false, calls_llm: false, stored: false
    };
  }
  function readExplorer(row) {
    if (!row || row.ok === false || (!row.E_t && !row.exploration_id && !row.branch_count)) {
      return { ok: false, reason: (row && (row.reason || row.error)) || 'explorer', calls_llm: false };
    }
    return {
      ok: true, calls_llm: false, memory_write_allowed: row.memory_write_allowed === true ? true : false,
      projection_allowed: false, path: 'pyodide',
      branch_count: (row.E_t && row.E_t.branch_count) || row.branch_count || null,
      id: row.exploration_id || null
    };
  }
  function consider(laws, mode) {
    const found = search(laws);
    const asked = questions(found)[0] || null;
    if (mode === 'creative') {
      return {
        label: 'imagined', imagined: true, fact: false, may_store_as_fact: false, taint: 'sandbox', stored: false,
        expression: found.best && found.best.expression || null,
        story: narrate('object', found, null),
        question: asked && asked.question || null, calls_llm: false
      };
    }
    return {
      label: 'hypothesis', imagined: false, fact: false, may_store_as_fact: false,
      answer_from: 'real_world', reply: null,
      question: asked && asked.question || null, calls_llm: false
    };
  }
  function npPhrase(np) {
    if (!np) return '';
    const text = String(np.text || '').trim();
    if (text) {
      const words = text.split(/\s+/).filter(Boolean);
      if (words.length && /^(the|a|an)$/i.test(words[0])) words.shift();
      return words.join(' ');
    }
    const head = headOf(np);
    return ((np.adjs || []).concat(head ? [head] : [])).join(' ');
  }
  function aliasFromClause(topic, clause) {
    if (!clause || clause.parsed === false) return '';
    const verb = String((clause.verb && clause.verb.lemma) || clause.kriya || '').toLowerCase();
    if (verb !== 'refer' && verb !== 'denote') return '';
    const agent = headOf(clause.kartr || clause.subj);
    const name = String(topic || '').toLowerCase();
    if (!agent || (agent !== name && agent !== name + 's')) return '';
    const directed = (clause.adj || clause.adjuncts || []).find(adj => adj && adj.prep === 'to' && adj.np);
    const phrase = npPhrase(clause.karma || (clause.roles && clause.roles.karma) || (directed && directed.np));
    if (!phrase || phrase.toLowerCase() === name) return '';
    return phrase;
  }
  function namedAfterKind(topic, phrase, sentence) {
    const words = String(phrase || '').toLowerCase().split(/\s+/).filter(Boolean);
    const head = words[words.length - 1] || '';
    if (head !== 'species' && head !== 'bird' && head !== 'animal' && head !== 'member' && head !== 'kind') return phrase;
    const name = String(topic || '').toLowerCase();
    const parts = String(sentence || '').split(',').map(part => part.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const clean = parts[i].replace(/["']/g, '').replace(/[.!?]+$/, '').replace(/^(the|a|an)\s+/i, '').trim();
      const low = clean.toLowerCase();
      const tokens = low.split(/\s+/).filter(Boolean);
      if (!low || low === name || low.indexOf(name) < 0 || tokens.length > 5) continue;
      if (tokens.indexOf('refer') >= 0 || tokens.indexOf('refers') >= 0 || tokens.indexOf('denote') >= 0 || tokens.indexOf('denotes') >= 0) continue;
      if (low === String(phrase || '').toLowerCase()) continue;
      return clean;
    }
    return '';
  }
  function aliasOf(topic, sentences, forge) {
    const Q = isNode ? require('./qframe.js') : root.KQFrame;
    const rows = sentences || [];
    for (let i = 0; i < rows.length; i++) {
      const text = String(rows[i] && rows[i].text || rows[i] || '').trim();
      if (!text) continue;
      const pieces = [text].concat(text.split(',').map(part => part.trim()).filter(Boolean));
      for (let p = 0; p < pieces.length; p++) {
        let clause = null;
        try { clause = Q && Q.clause ? Q.clause(pieces[p], forge) : null; } catch (e) { clause = null; }
        const bits = clause && clause.sentences ? clause.sentences : [clause];
        for (let b = 0; b < bits.length; b++) {
          const alias = namedAfterKind(topic, aliasFromClause(topic, bits[b]), text);
          if (alias) return alias;
        }
      }
    }
    return '';
  }
  function storyTopic() { return lastStory && lastStory.topic ? String(lastStory.topic) : ''; }
  function neighbours(topic, limit) {
    const forge = lastStory && lastStory.forge;
    const lex = forge && forge.lexicon ? forge.lexicon : (!isNode && root.forge && root.forge.lexicon);
    return sisters(lex, topic, limit || 4);
  }
  const api = { search: search, points: points, questions: questions, consider: consider, imagine: imagine, narrate: narrate, prose: prose, eventPlan: eventPlan, scenePlan: scenePlan, framesOf: framesOf, aliasOf: aliasOf, continueStory: continueStory, storyTopic: storyTopic, neighbours: neighbours, resolve: resolve, readExplorer: readExplorer };
  if (isNode) module.exports = api; else root.KDreamBranch = api;
})(typeof self !== 'undefined' ? self : this);
