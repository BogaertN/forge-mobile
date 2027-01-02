/* qframe.js — 4.9.230 QUESTION FRAME (Nic plan 229, step 1). The Ask text is compiled into a kāraka frame by the kernel's own
 * declarative parser before the engine runs. A question is not parsed by a separate question grammar: its gap is filled with the
 * indefinite pronoun the wh-word stands for (what → something, who → someone), the auxiliary is put back into declarative order
 * (do-support re-inflects the verb), and the result is parsed by KGrammar.Parser through forge.derive. The filled slot names the asked
 * kāraka (kartṛ, karma, pred; hetu for why; prakāra for how; polarity for a yes/no question). A conditional compiles its if-clause and its
 * main question separately. Imperatives are parsed with the addressee as kartṛ. Arithmetic is marked for the compute path.
 * The frame is passed to the Python engine in the Ask payload (payload.frame); the Python side uses frame.speech_act when parsed.
 * Deterministic; no model; no question lists; nothing here answers anything. */
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const G = isNode ? require('./grammar.js') : root.KGrammar;
  const SCHEMA = 'forge.qframe/v1';
  const has = (w, t) => !!(G && G.CL && G.CL[w] && G.CL[w].includes(t));
  /* what an English wh-word stands for when its gap is filled (grammar of indefinite pro-forms, not a topic list) */
  const FILLER = { what: 'something', which: 'something', who: 'someone', whom: 'someone' };
  const ADJUNCT = { why: 'hetu', how: 'prakara', where: 'adhikarana', when: 'kala' };
  const AUX_TENSE = { does: 'pres3', do: 'pres', did: 'past' };
  const words = s => String(s || '').trim().replace(/[?!.]+$/, '').trim().split(/\s+/).filter(Boolean);
  const join = ws => ws.join(' ');
  function fromDerive(d, s) {
    const ps = (d && d.parses) || []; const p = ps.find(x => x && x.node && x.node.clause) || ps[0];
    if (!p || !p.node) return null;
    return { node: p.node, clause: p.node.clause || null, parses: ps.length, persp: d.persp || null, text: s };
  }
  function parse(forge, s) {
    if (!forge || typeof forge.derive !== 'function' || !s) return null;
    let d = null; try { d = forge.derive(s.replace(/[.]?$/, '.')); } catch (e) { return null; }
    return fromDerive(d, s);
  }
  /* 4.9.246: the open lexicon (deriveSource) is the same grammar with provisional nouns enabled, used only when the
   * strict parse of an intervention clause fails. It is still the kernel's parser, not a question template. */
  function parseOpen(forge, s) {
    const strict = parse(forge, s); if (strict && strict.clause) return strict;
    if (!forge || typeof forge.deriveSource !== 'function' || !s) return strict;
    let d = null; try { d = forge.deriveSource(s.replace(/[.]?$/, '.')); } catch (e) { return strict; }
    return fromDerive(d, s) || strict;
  }
  /* Orthography of measure abbreviations, applied only to an intervention that did not parse: "1k" in an electrical
   * clause is the SI prefix kiloohm, and "a X and Y voltage divider" is two resistors. Recorded as a canonical rule. */
  function tokenLine(forge, s) {
    if (!forge) return [];
    let d = null;
    try { d = (forge.deriveSource || forge.derive)(String(s || '').replace(/[.]?$/, '.')); } catch (e) { return []; }
    return ((d && d.T) || []).map(t => ({ w: t.w, lemmas: (t.an || []).map(a => a.lemma).filter(Boolean) }));
  }
  /* A failed intervention may still carry measures the grammar did not attach ("a 35 kilogram crate 1.6 meters
   * tall and 0.4 meters wide"). Lift every number+unit off the clause, parse what remains, and keep the measures
   * on the frame. Any noun, any of these units. Nothing is filled in. */
  function liftMeasures(s) {
    const stated = [];
    const raw = String(s || '');
    let toks = [];
    try { toks = G && G.tokenize ? G.tokenize(raw) : []; } catch (e) { toks = []; }
    const words = toks.map(tok => String(tok && (tok.w || tok) || '').toLowerCase());
    const lenU = { meter: 1, meters: 1, metre: 1, metres: 1, centimeter: 1, centimeters: 1, millimeter: 1, millimeters: 1, cm: 1, mm: 1, feet: 1, foot: 1, inch: 1, inches: 1, m: 1 };
    const massU = { kilogram: 1, kilograms: 1, kg: 1, pound: 1, pounds: 1, lb: 1, lbs: 1, gram: 1, grams: 1, g: 1 };
    const dimW = { tall: 1, high: 1, wide: 1, deep: 1, long: 1, thick: 1 };
    const slopeW = { ramp: 1, slope: 1, incline: 1, plane: 1, hill: 1 };
    const keep = [];
    const isNum = w => { if (!w) return false; let dot = false; for (let i = 0; i < w.length; i++) { const ch = w.charAt(i); if (ch === '.' && !dot && i > 0 && i + 1 < w.length) { dot = true; continue; } if (ch < '0' || ch > '9') return false; } return true; };
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w === 'to' && words[i + 1] === 'minus' && isNum(words[i + 2]) && (words[i + 3] === 'degree' || words[i + 3] === 'degrees')) {
        stated.push({ num: '-' + words[i + 2], unit: 'degree', dim: 'temperature' });
        i += 3;
        continue;
      }
      if (isNum(w) && lenU[words[i + 1]] && dimW[words[i + 2]]) {
        stated.push({ num: w, unit: words[i + 1], dim: words[i + 2] });
        i += 2;
        continue;
      }
      if (isNum(w) && massU[words[i + 1]] && words[i + 2] !== 'of') {
        stated.push({ num: w, unit: words[i + 1], dim: 'mass' });
        i += 1;
        continue;
      }
      if (isNum(w) && (words[i + 1] === 'degree' || words[i + 1] === 'degrees') && slopeW[words[i + 2]]) {
        stated.push({ num: w, unit: 'degree', dim: 'slope' });
        i += 1;
        continue;
      }
      keep.push(String(toks[i] && (toks[i].orig || toks[i].w) || w));
    }
    const kept = [];
    for (let i = 0; i < keep.length; i++) {
      const next = String(keep[i + 1] || '').toLowerCase();
      if (String(keep[i]).toLowerCase() === 'and' && (next === 'and' || next === '' || ['near', 'on', 'at', 'across', 'along', 'onto', 'in'].indexOf(next) >= 0)) continue;
      kept.push(keep[i]);
    }
    /* A relative copula whose only predicate was a lifted measure is not a predicate. "that is at the top" would otherwise attach the push point to the noun. */
    const trimmed = [];
    for (let i = 0; i < kept.length; i++) {
      const w = String(kept[i] || '').toLowerCase();
      const cop = String(kept[i + 1] || '').toLowerCase();
      const after = String(kept[i + 2] || '').toLowerCase();
      if ((w === 'that' || w === 'which' || w === 'who') && (cop === 'is' || cop === 'are' || cop === 'was' || cop === 'were') && (!after || ['near', 'on', 'at', 'across', 'along', 'onto', 'in', 'and'].indexOf(after) >= 0)) {
        i += 1;
        continue;
      }
      trimmed.push(kept[i]);
    }
    kept.length = 0;
    for (let i = 0; i < trimmed.length; i++) kept.push(trimmed[i]);
    return { text: kept.join(' ').replace(/\s+/g, ' ').trim(), stated };
  }
  function expandMeasures(s) {
    const raw = String(s || '');
    if (!/\b(volt|divider|resistor|ohm|circuit)\b/i.test(raw)) return raw;
    let t = raw.replace(/\b(\d+(?:\.\d+)?)k and (\d+(?:\.\d+)?)k resistors\b/i, 'a $1 kiloohm resistor and a $2 kiloohm resistor');
    t = t.replace(/\b(\d+(?:\.\d+)?)k\b/gi, '$1 kiloohm');
    t = t.replace(/\ba (\d+(?:\.\d+)? kiloohm) and (\d+(?:\.\d+)? kiloohm) voltage divider\b/i, 'a resistor of $1 and a resistor of $2');
    return t;
  }
  const str = v => Array.isArray(v) ? v.join(' ') : (v == null ? null : String(v));
  const head = n => n ? str(n.pron || n.indef || n.pron3 || n.head || n.propn || n.name || null) : null;
  /* The grammar already reads a proper name as a place when the lexicon's own name test files it under noun.location
   * (kernel featsOf). That flag is the geographic role. A name with no such filing is not guessed to be a place. */
  function locName(forge, propn) {
    if (!propn || !forge || !forge.lexicon) return false;
    const w = String(propn).toLowerCase();
    const lex = forge.lexicon;
    return !!(lex.isName && lex.isName(w) && lex.lexnameOf && lex.lexnameOf(w) === 'noun.location');
  }
  function np(n, forge) {
    if (!n) return null;
    if (n.verb && !n.head && !n.words) {
      const inner = n.roles && n.roles.karma ? np(n.roles.karma, forge) : null;
      return { text: [n.verb.lemma, inner && inner.text].filter(Boolean).join(' '), head: n.verb.lemma || null, infinitive: true, owner: null, kernel: false, user: false, indef: false };
    }
    if (n.inf && n.inf.verb) {
      const inner = n.inf.roles && n.inf.roles.karma ? np(n.inf.roles.karma, forge) : null;
      return { text: [n.inf.verb.lemma, inner && inner.text].filter(Boolean).join(' '), head: n.inf.verb.lemma || null, infinitive: true, owner: null, kernel: false, user: false, indef: false };
    }
    let text = null; try { text = G.npText(n, 'user'); } catch (e) {}
    const out = { text, head: head(n), owner: n.owner && typeof n.owner === 'object' ? np(n.owner, forge) : (n.owner || null), kernel: n.pron === 'kernel', user: n.pron === 'user', indef: !!n.indef };
    /* 4.9.231: the parts a fact atom is built from (step 4): modifiers, determiner, number, a proper name, the of-complement */
    if (Array.isArray(n.adjs) && n.adjs.length) out.adjs = n.adjs.slice();
    if (n.det) out.det = n.det;
    if (n.quant) out.quant = str(n.quant); /* 4.9.241: "no body" carries the negative quantifier (it negates its clause) */
    if (n.plural) out.plural = true;
    if (n.propn) out.propn = str(n.propn);
    if (locName(forge, out.propn)) out.loc = true;
    if (n.num != null && n.num !== '') out.num = str(n.num);
    if (Array.isArray(n.conj)) out.conj = n.conj.map(x => np(x, forge));
    if (n.members) {
      const flat = [];
      const walk = m => { if (!m) return; if (Array.isArray(m)) { m.forEach(walk); return; } if (Array.isArray(m.conj)) { m.conj.forEach(walk); return; } flat.push(np(Object.assign({}, m, { members: null }), forge)); if (m.members) walk(m.members); };
      walk(n.members);
      out.members = flat;
    }
    if (Array.isArray(n.surface) && n.surface.length) out.surface = n.surface.slice();
    if (n.of && typeof n.of === 'object') out.of = np(n.of, forge);
    if (n.partRel && n.partRel.verb) out.partRel = { kriya: n.partRel.verb.lemma || null, adj: (n.partRel.adj || []).map(a => ({ prep: a.prep || null, role: a.role || null, np: a.np && typeof a.np === 'object' ? np(a.np, forge) : null })) };
    /* A relative clause stays on its antecedent. The antecedent's head is not replaced by the relative's subject. */
    const rel = n.relObj || n.rel;
    if (rel && rel.verb) {
      out.rel = { gap: (n.relObj && n.relObj.gap) || 'kartr', kriya: rel.verb.lemma || null, tense: rel.verb.tense || null, polarity: rel.verb.pol || 'pos', kartr: rel.subj ? np(rel.subj, forge) : null };
    }
    return out;
  }
  const WR = isNode ? require('./world_rules.js') : root.KWorldRules;
  function measurePred(pr) {
    /* P-MEASURE-ADJ keeps the adjective as the property. P-MEASURE-BARE is mass only. */
    if (pr.type === 'measure' && pr.num != null && pr.unit) return { type: 'measure', num: String(pr.num), unit: String(pr.unit).toLowerCase(), property: String(pr.property || 'heavy').toLowerCase(), text: String(pr.num) + ' ' + String(pr.unit) };
    if (pr.measure && Array.isArray(pr.words) && pr.words.length >= 3) return { type: 'measure', num: String(pr.words[0]), unit: String(pr.words[1]).toLowerCase(), property: String(pr.words[2]).toLowerCase(), text: pr.words.join(' ') };
    return null;
  }
  function cmpPred(pr, forge) {
    /* The comparative the grammar already built: its surface word, its than-complement, and the
     * declared row that word names. A word with no row stays a comparative with no predicate. */
    const surface = Array.isArray(pr.surface) && pr.surface.length ? pr.surface.slice() : (pr.adj ? [pr.adj] : []);
    const word = String(surface.length ? surface[surface.length - 1] : (pr.adj || '')).toLowerCase();
    const declared = WR && WR.COMPARATIVES && WR.COMPARATIVES.get ? WR.COMPARATIVES.get(word) : null;
    return { type: 'cmp', adj: pr.adj || null, degree: pr.degree || null, surface, text: surface.join(' ') || null, than: pr.than ? np(pr.than, forge) : null, predicate: declared || null };
  }
  function objectRole(x, forge) {
    if (x && x.clause && x.clause.verb) {
      let text = null;
      try { text = G.clauseText(x.clause, 'user'); } catch (e) { text = null; }
      return { text: text, head: null, clause: roles(x.clause, forge) };
    }
    return np(x, forge);
  }
  function roles(cl, forge) {
    if (!cl) return {};
    const v = cl.verb || {}; let material = null; try { material = G.material(cl); } catch (e) {}
    const karakas = {}; for (const [k, x] of Object.entries(cl.roles || {})) karakas[k] = x && typeof x === 'object' && !Array.isArray(x) ? np(x, forge) : x;
    const pr = cl.pred || null;
    const passive = v.voice === 'passive';
    const karta = cl.roles && cl.roles.karta;
    const retained = cl.roles && cl.roles.karma;
    let kartr = np(cl.subj, forge);
    let karma = objectRole(retained, forge);
    if (passive && karta) { kartr = np(karta, forge); karma = np(cl.subj, forge); }
    else if (passive && retained) { kartr = np(cl.subj, forge); karma = objectRole(retained, forge); }
    const vid = cl.roles && cl.roles.vidheya;
    if (karma && karma.text && vid && vid.of === 'karma' && Array.isArray(vid.adjp) && vid.adjp.length)
      karma = Object.assign({}, karma, { text: (karma.text + ' ' + vid.adjp.join(' ')).trim(), vidheya: vid.adjp.slice() });
    return {
      kriya: v.lemma || null, tense: v.tense || null, polarity: v.pol || null, modality: v.mod || null,
      voice: v.voice || 'active',
      kartr, karma, karakas,
      pred: pr ? (measurePred(pr) || (pr.type === 'np' ? Object.assign({ type: 'np' }, np(pr.np, forge)) : pr.type === 'pp' ? (n => ({ type: 'pp', prep: pr.prep || null, text: (n && n.text) || str((pr.np && (pr.np.head || pr.np.text)) || pr.words || null), np: n }))(pr.np ? np(pr.np, forge) : null) : pr.type === 'cmp' ? cmpPred(pr, forge) : { type: pr.type || null, text: str(pr.words || pr.text || null) })) : null,
      adj: (cl.adj || []).map(a => ({ prep: a.prep || null, role: a.role || null, np: a.np && typeof a.np === 'object' ? np(a.np, forge) : null })),
      sub: cl.sub && cl.sub.clause ? { conj: cl.sub.conj || null, text: (function () { try { return G.clauseText(cl.sub.clause, 'user'); } catch (e) { return null; } })() } : null,
      adjuncts: (cl.adj || []).length, material,
    };
  }
  /* 4.9.231 (Nic plan 229, step 3): a remembered or recalled sentence as a kāraka clause. The same parser and the same role reading
   * as the question frame; a sentence that does not parse is kept with parsed:false and its text (nothing is guessed). One record
   * per sentence of the text, so a two-sentence memory gives two clauses. Deterministic; no model. */
  const CLAUSE = 'forge.clause/v1';
  const sentencesOf = t => String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).map(x => x.trim()).filter(Boolean);
  function clauseOne(s, forge) {
    const text = s.replace(/[.!?]+$/, '').trim();
    const rec = { schema: CLAUSE, text, parsed: false, calls_llm: false };
    if (!text) return rec;
    /* 4.9.241: a bare-plural generic ("Whales are mammals.") states a kind: it is read as "a whale is a mammal", by the same
     * QF-CANON-GENERIC-PLURAL rule as the question "Are whales mammals?", so the remembered fact and the question meet */
    const ws = words(text), ci = ws.findIndex(w => /^(are|were)$/i.test(w));
    if (ci >= 1 && ci < ws.length - 1) {
      const gp = genericPlural(forge, ws.slice(0, ci).concat(ws.slice(ci + 1)), ci);
      if (gp) { const r = roles(gp.p.clause, forge); delete r.material;
        return Object.assign(rec, r, { parsed: true, parses: gp.p.parses, adjuncts: [], canonical: [{ rule: 'QF-CANON-GENERIC-PLURAL', surface: text, reading: gp.s }] }); }
    }
    let p = parse(forge, text);
    let openLex = false;
    /* A measure copula whose noun is not in the loaded packs uses the same open lexicon the
     * intervention frame already uses (deriveSource). Any other failed sentence stays unparsed. */
    if (!p || !p.clause) {
      const open = parseOpen(forge, text);
      const trial = open && open.clause ? roles(open.clause, forge) : null;
      const weighed = trial && trial.kriya === 'weigh' && trial.karma && trial.karma.num != null;
      if (trial && ((trial.kriya === 'be' && trial.pred && trial.pred.type === 'measure') || weighed)) { p = open; openLex = true; }
    }
    if (!p || !p.clause) {
      const scaled = scaleOf(text, forge);
      if (scaled) return scaled;
    }
    if (!p || !p.clause) return rec;
    if (p.clause.coord && p.clause.coord.length) {
      const bits = p.clause.coord.map(cl => { const one = Object.assign({ schema: CLAUSE, text, parsed: false, calls_llm: false }, roles(cl, forge)); if (one.kriya) one.parsed = true; delete one.material; return one; });
      return Object.assign(rec, { parsed: bits.length > 0 && bits.every(bit => bit.parsed), parses: p.parses, sentences: bits });
    }
    const r = roles(p.clause, forge);
    const adj = (p.clause.adj || []).map(a => ({ prep: a.prep || null, role: a.role || null, np: a.np && typeof a.np === 'object' ? np(a.np) : null }));
    delete r.material; return Object.assign(rec, r, { parsed: true, parses: p.parses, adjuncts: adj }, openLex ? { lexicon: 'open' } : {});
  }
  /* 4.9.238 (Nic): a concessive or causal sentence is two or three clauses, not one. "Even though X, Y because Z" is the
   * concessive clause X, the main clause Y and its hetu (cause) Z; each is read by the same parser and kept with its link.
   * Only the subordinators themselves split ("even though", "although", initial "though", "because" — never "because of",
   * which is a prepositional cause, not a clause). A part shorter than two words is not split off. Mirrored exactly in
   * engine/rmc_engine_v1/clause_split.py. Deterministic; no model. */
  function bareSentence(s) {
    let t = String(s || '').trim();
    while (t && '.!?'.indexOf(t.charAt(t.length - 1)) >= 0) t = t.slice(0, -1).trim();
    return t;
  }
  function splitWords(text) { return String(text || '').split(/\s+/).filter(Boolean); }
  function lowerWords(text) { return splitWords(text).map(w => w.toLowerCase().replace(/,/g, '')); }
  function leadingSplit(text, markers) {
    const low = text.toLowerCase();
    for (let i = 0; i < markers.length; i++) {
      const prefix = markers[i] + ' ';
      if (low.indexOf(prefix) !== 0) continue;
      const rest = text.slice(prefix.length);
      const comma = rest.indexOf(',');
      if (comma < 0) return null;
      return [rest.slice(0, comma).trim(), rest.slice(comma + 1).trim()];
    }
    return null;
  }
  function laterSplit(text, marker, refuseNext) {
    const words = splitWords(text);
    const lowered = lowerWords(text);
    const needle = marker.split(' ');
    for (let i = 1; i < words.length; i++) {
      let hit = true;
      for (let j = 0; j < needle.length; j++) if (lowered[i + j] !== needle[j]) hit = false;
      if (!hit) continue;
      if (refuseNext && lowered[i + needle.length] === refuseNext) continue;
      return [words.slice(0, i).join(' ').replace(/,$/, '').trim(), words.slice(i + needle.length).join(' ').trim()];
    }
    return null;
  }
  function splitClauses(s, link) {
    const t = bareSentence(s); const own = link || 'main';
    let found = leadingSplit(t, ['even though', 'although', 'though']);
    let links = ['concessive', null];
    if (!found) {
      found = leadingSplit(t, ['because']);
      links = ['hetu', null];
      if (found && lowerWords(found[0])[0] === 'of') found = null;
    }
    if (!found) { found = laterSplit(t, 'even though') || laterSplit(t, 'although'); links = [null, 'concessive']; }
    if (!found) { found = laterSplit(t, 'because', 'of'); links = [null, 'hetu']; }
    if (found && splitWords(found[0]).length >= 2 && splitWords(found[1]).length >= 2) {
      return splitClauses(found[0], links[0] || own).concat(splitClauses(found[1], links[1] || own));
    }
    return [{ text: t, link: own }];
  }
  /* Degree words the copula grammar does not yet attach. The rest of the sentence is parsed as a copula,
   * and the degree is the factor of that predicate. Any noun. */
  const SCALE = { twice: 2, thrice: 3, double: 2, triple: 3, half: 0.5 };
  function scaleOf(text, forge) {
    const m = String(text || '').match(/^(.*?)\s+(is|are|was|were)\s+(twice|thrice|double|triple|half|\d+(?:\.\d+)?\s+times)\s+(.+)$/i);
    if (!m) return null;
    const word = m[3].toLowerCase().replace(/\s+/g, ' ');
    const factor = Object.prototype.hasOwnProperty.call(SCALE, word) ? SCALE[word] : parseFloat(word);
    if (!(factor > 0)) return null;
    const base = (m[1] + ' ' + m[2] + ' ' + m[4]).replace(/\s+/g, ' ').trim();
    const open = parseOpen(forge, base);
    if (!open || !open.clause) return null;
    const r = roles(open.clause, forge);
    if (r.kriya !== 'be' || !r.pred || r.pred.type !== 'np' || !r.kartr) return null;
    return Object.assign({ schema: CLAUSE, text: String(text || ''), parsed: true, calls_llm: false, lexicon: 'open' }, r, {
      pred: { type: 'scale', factor: factor, of: r.pred, text: m[3] + ' ' + (r.pred.text || '') }, parses: open.parses
    });
  }
  /* A fronted "from YEAR to YEAR" is the same clause as the unfronted sentence, with the interval on kāla. */
  function frontedKala(text, forge) {
    const m = String(text || '').match(/^from\s+(\d{3,4})\s+to\s+(\d{3,4})\s+(.+)$/i);
    if (!m) return null;
    const inner = clauseOne(m[3], forge);
    if (!inner || !inner.parsed) return null;
    const extra = [
      { prep: 'from', role: 'kala', np: { text: m[1], num: m[1], head: null } },
      { prep: 'to', role: 'kala', np: { text: m[2], num: m[2], head: null } }
    ];
    const adj = (Array.isArray(inner.adj) ? inner.adj : []).concat(extra);
    return Object.assign({}, inner, { text: text, adj: adj, adjuncts: adj });
  }
  /* "X weighs A and is B tall and C wide" is one subject and one clause per conjunct. A conjunct that is only a
   * measure gets the subject's copula back. A conjunct with a different subject is not this construction. */
  function coordinateOf(text, forge) {
    const parts = String(text || '').split(/\s+and\s+/i).map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    const first = clauseOne(parts[0], forge);
    if (!first || !first.parsed || !first.kartr || !first.kartr.text) return null;
    const subj = first.kartr.text;
    const head = String(first.kartr.head || '').toLowerCase();
    const clauses = [Object.assign({}, first, { text: parts[0] })];
    for (let i = 1; i < parts.length; i++) {
      let trial = clauseOne(subj + ' ' + parts[i], forge);
      if (!trial || !trial.parsed) trial = clauseOne(subj + ' is ' + parts[i], forge);
      if (!trial || !trial.parsed) return null;
      const h2 = String((trial.kartr && trial.kartr.head) || '').toLowerCase();
      if (head && h2 && head !== h2) return null;
      clauses.push(Object.assign({}, trial, { text: (subj + ' ' + parts[i]).replace(/\s+/g, ' ') }));
    }
    return {
      schema: CLAUSE, text: text, parsed: true, split: 'coordinate', clauses: clauses, calls_llm: false,
      kriya: first.kriya, kartr: first.kartr, pred: first.pred, karma: first.karma, adj: first.adj || [], polarity: first.polarity
    };
  }
  function clauseSplit(s, forge) {
    const parts = splitClauses(s);
    if (parts.length < 2) {
      const one = clauseOne(s, forge);
      if (one && one.parsed) return one;
      const bare = String(s || '').replace(/[.!?]+$/, '').trim();
      return frontedKala(bare, forge) || coordinateOf(bare, forge) || one;
    }
    const clauses = parts.map(p => Object.assign(clauseOne(p.text, forge), { link: p.link }));
    return { schema: CLAUSE, text: s.replace(/[.!?]+$/, '').trim(), parsed: clauses.every(c => c && c.parsed), split: 'subordinate', clauses, calls_llm: false };
  }
  /* A closed-class tag (", isn't it") asks to confirm the clause. It is not a second fact and it does not choose a referent. */
  function peelTag(s) {
    const m = String(s || '').match(/^(.*),\s*(isn'?t|aren'?t|wasn'?t|weren'?t|don'?t|doesn'?t|didn'?t)\s+(it|he|she|they|i|you|we)\s*$/i);
    return m ? { body: m[1].trim(), tag: { polarity: 'neg', pronoun: m[3].toLowerCase() } } : null;
  }
  function clause(text, forge) {
    try {
      const ss = sentencesOf(text); if (!ss.length) return null;
      const all = ss.slice(0, 8).map(s => {
        const tag = peelTag(s.replace(/[.!?]+$/, '').trim());
        const rec = clauseSplit(tag ? tag.body : s, forge);
        if (!tag) return rec;
        if (rec && rec.polarity === 'neg') return Object.assign({}, rec, { parsed: false, rule: 'GRAMMAR-TAG-POLARITY', tag: tag.tag });
        return Object.assign({}, rec, { tag: tag.tag });
      });
      return all.length === 1 ? all[0] : Object.assign({ schema: CLAUSE, text: String(text).trim(), parsed: all.every(c => c.parsed), calls_llm: false, sentences: all });
    } catch (e) { return { schema: CLAUSE, text: String(text || ''), parsed: false, error: String(e && e.message || e).slice(0, 200), calls_llm: false }; }
  }
  function readings(text, forge) {
    if (!forge || typeof forge.derive !== 'function') return [];
    let d = null; try { d = forge.derive(String(text || '').replace(/[.!?]+$/, '').trim() + '.'); } catch (e) { return []; }
    const out = [], seen = new Set();
    for (const p of (d && d.parses) || []) {
      const cl = p && p.node && p.node.clause; if (!cl) continue;
      const rec = Object.assign({ schema: CLAUSE, text: String(text || '').replace(/[.!?]+$/, '').trim(), parsed: true, parses: 1, calls_llm: false }, roles(cl, forge));
      const key = [rec.kriya, rec.voice, rec.kartr && (rec.kartr.head || rec.kartr.text), rec.kartr && rec.kartr.rel && rec.kartr.rel.kriya, rec.karma && (rec.karma.head || rec.karma.text), rec.karakas && rec.karakas.sampradana && (rec.karakas.sampradana.head || rec.karakas.sampradana.text)].join('|');
      if (seen.has(key)) continue;
      seen.add(key); out.push(rec);
    }
    return out;
  }
  /* a per-session cache: the same text always gives the same clause, so a pool is parsed once.
   * A failure is not cached. The extended lexicon attaches after the core, and a sentence that
   * failed before that attachment can parse once it is there. A success stays cached. */
  const CACHE = new Map();
  function clauseCached(text, forge) {
    const k = String(text || ''); if (CACHE.has(k)) return CACHE.get(k);
    const c = clause(k, forge);
    const ok = c && (c.parsed || (c.clauses || []).some(x => x && x.parsed) || (c.sentences || []).some(x => x && (x.parsed || (x.clauses || []).some(y => y && y.parsed))));
    if (ok) { if (CACHE.size > 20000) CACHE.clear(); CACHE.set(k, c); }
    return c;
  }
  /* the subject NP alone, for a question whose full declarative will not parse: the longest prefix that parses as "NP is something" */
  function measureTail(body, k) {
    const num = String(body[k - 1] || '');
    const unit = String(body[k] || '').toLowerCase();
    if (!/^\d+(?:\.\d+)?$/.test(num)) return false;
    return /^(kilometers?|kilometres?|meters?|metres?|centimeters?|millimeters?|cm|mm|feet|foot|inches?|inch|m)$/.test(unit);
  }
  function subjectOnly(forge, body) {
    for (let k = body.length; k >= 1; k--) {
      /* A number glued to the following length unit is the measure of that place, not the end of the subject. */
      if (measureTail(body, k)) continue;
      const p = parse(forge, join(body.slice(0, k)) + ' is something');
      if (p && p.clause && p.clause.subj) return { p, k };
    }
    return null;
  }
  /* reorder an aux-fronted question body into declarative order, trying every split point, filler at the asked slot */
  function declaratives(aux, body, filler) {
    const out = [];
    const tense = AUX_TENSE[aux];
    for (let k = body.length; k >= 1; k--) {
      const subj = body.slice(0, k), rest = body.slice(k);
      if (tense) { /* do-support: the verb after the subject takes the aux's tense */
        if (!rest.length) continue; const v = rest[0]; let forms = [v];
        try { forms = [G.inflect(v, tense), v].filter((x, i, a) => x && a.indexOf(x) === i); } catch (e) {}
        for (const f of forms) out.push({ s: join(subj.concat([f], rest.slice(1), filler ? [filler] : [])), filler_at: filler ? 'end' : null });
      } else {
        out.push({ s: join(subj.concat([aux], rest, filler && !rest.length ? [filler] : (filler ? [filler] : []))), filler_at: filler ? 'end' : null });
      }
    }
    return out;
  }
  /* 4.9.240 (plan 229): CANONICAL FRAMES. A paraphrase compiles to the same kāraka frame as the plain question, by general rules of
   * English grammar read off the lexicon (no question lists, no topic words):
   *   QF-CANON-AGENT-OF  "the N of X", N an agent noun of the verb V, is "the one who Vs X": "Who is the author of Hamlet?" =
   *                      "Who wrote/writes Hamlet?". The agent verb comes from the lexicon: a noun.person sense whose gloss is the
   *                      verb ("writes (books…)", "a person who owns something"), or the -er/-or agent suffix on a verb.
   *   QF-CANON-GENITIVE  "the N of X", X a referring phrase, is the possessive "X's N" (one possessor slot).
   *   QF-CANON-WHOSE     "whose N is X?" asks X's possessor: "someone owns X", X of kind N (whose is the genitive of who).
   *   QF-CANON-GENERIC-PLURAL  "are Xs Ys?" with bare plurals is the generic "is an X a Y?" (the plural names the kind).
   * The surface is kept: f.canonical lists the rules applied and f.surface_declarative the reading before them. Mirrored by the
   * engine's np_unify (genitive = possessive) so facts written either way meet. Deterministic; no model. */
  const DEFINITE = new Set(['the', 'this', 'that', 'these', 'those']);
  const sensesOf = (forge, w, pos) => { try { const L = forge && forge.lexicon; const ss = L && typeof L.senses === 'function' ? (L.senses(w) || []) : []; return pos ? ss.filter(x => x && x.pos === pos) : ss; } catch (e) { return []; } };
  const isVerb = (forge, v) => !!v && sensesOf(forge, v, 'v').length > 0;
  const lastHead = n => { const h = n && n.head; return h ? String(h).split(/\s+/).pop().toLowerCase() : null; };
  const referringNP = n => !!(n && typeof n === 'object' && !n.indef && (n.propn || n.user || n.kernel || n.owner || DEFINITE.has(String(n.det || '').toLowerCase())));
  function base3(forge, w) { /* the base form of a third-person -s verb, if the lexicon has it */
    w = String(w || '').toLowerCase(); if (!/s$/.test(w) || /^(is|was|has|does)$/.test(w)) return null;
    for (const c of [w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, '')]) if (c && c !== w && isVerb(forge, c)) return c;
    return null;
  }
  function agentVerb(forge, noun) {
    const ps = sensesOf(forge, noun, 'n').filter(x => x.lexname === 'noun.person'); if (!ps.length) return null;
    for (const x of ps) { const g = String(x.gloss || '').replace(/^\([^)]*\)\s*/, '').toLowerCase();
      let m = g.match(/^(?:someone|somebody|one|a person|a \w+|an \w+)\s+who\s+(\w+)/); if (m) { const v = base3(forge, m[1]); if (v) return v; continue; }
      m = g.match(/^(\w+)\b/); if (m) { const v = base3(forge, m[1]); if (v) return v; } }
    const m = noun.match(/^(\w+?)(e?r|or)$/); /* agent suffix: writer → write, actor → act, runner → run */
    if (m) for (const c of [noun.slice(0, -1), noun.slice(0, -2), noun.slice(0, -3)]) if (c.length > 1 && isVerb(forge, c)) return c;
    return null;
  }
  const agentNP = (forge, n) => n && typeof n === 'object' && !n.indef && n.of && typeof n.of === 'object' && String(n.det || '').toLowerCase() === 'the' && !n.owner ? agentVerb(forge, lastHead(n)) : null;
  function genitiveNP(n) { /* "the N of X" → "X's N" */
    if (!n || typeof n !== 'object' || !n.of || typeof n.of !== 'object' || String(n.det || '').toLowerCase() !== 'the' || n.owner || n.propn || !referringNP(n.of)) return n;
    const own = n.of; const out = { text: (own.text || '') + "'s " + [].concat(n.adjs || [], [n.head]).filter(Boolean).join(' '), head: n.head, owner: own, kernel: false, user: false, indef: false };
    if (n.adjs) out.adjs = n.adjs.slice(); if (n.plural) out.plural = true; if (n.type) out.type = n.type;
    return out;
  }
  const tenseOf = aux => /^(was|were|did)$/.test(String(aux || '')) ? 'past' : 'pres3';
  function reparse(forge, f, s, rule) {
    const p = parse(forge, s); if (!p || !p.clause) return false;
    const was = { rule: f.rule, declarative: f.declarative };
    for (const k of ['kriya', 'tense', 'polarity', 'modality', 'voice', 'kartr', 'karma', 'karakas', 'pred', 'adj', 'adjuncts', 'material']) delete f[k];
    Object.assign(f, roles(p.clause, forge)); f.parsed = true; f.partial = false; f.declarative = s; f.parses = p.parses;
    f.canonical = (f.canonical || []).concat([{ rule, surface_rule: was.rule, surface_declarative: was.declarative || null }]);
    return true;
  }
  function canonicalize(f, forge) {
    if (!f || f.kriya !== 'be') return f;
    /* agent-of: one side of the copula is "the N of X" with N an agent noun; the other side (a gap or a phrase) is its agent */
    for (const [side, other] of [['kartr', 'pred'], ['pred', 'kartr']]) {
      const A = f[side]; const V = agentNP(forge, A); if (!V) continue;
      const B = f[other]; const gap = !B || B.indef; const agent = gap ? 'someone' : (B && B.text); if (!agent) continue;
      let vf = V; try { vf = G.inflect(V, tenseOf(f.aux)) || V; } catch (e) {}
      if (reparse(forge, f, agent + ' ' + vf + ' ' + A.of.text, 'QF-CANON-AGENT-OF')) {
        if (f.wh_role === 'pred' || f.wh_role === 'kartr') f.wh_role = gap ? 'kartr' : f.wh_role;
        if (f.wh && f.wh_role === 'kartr' && f.wh === 'who') f.speech_act = f.speech_act || 'who';
        return f;
      }
    }
    /* genitive: "the N of X" → "X's N" on every role */
    let did = false;
    for (const k of ['kartr', 'pred']) { const g = genitiveNP(f[k]); if (g !== f[k]) { f[k] = k === 'pred' ? Object.assign({ type: 'np' }, g) : g; did = true; } }
    if (did) f.canonical = (f.canonical || []).concat([{ rule: 'QF-CANON-GENITIVE', surface_rule: f.rule, surface_declarative: f.declarative || null }]);
    return f;
  }
  /* singular of a plural noun the lexicon knows ("whales" → whale, "things" → thing); null when it is not a plural noun */
  function singular(forge, w) {
    w = String(w || '').toLowerCase(); if (!/s$/.test(w) || /ss$/.test(w)) return null;
    for (const c of [w.replace(/ies$/, 'y'), w.replace(/(ch|sh|x|s|z)es$/, '$1'), w.replace(/s$/, '')]) if (c && c !== w && sensesOf(forge, c, 'n').length) return c;
    return null;
  }
  const article = w => /^[aeiou]/i.test(w) ? 'an' : 'a';
  function genericPlural(forge, body, at) { /* "whales living things" → "a whale is a living thing", every split tried, longest subject first (or the copula's own split, at) */
    const lb = body.map(w => w.toLowerCase());
    if (lb.some(w => has(w, 'DET') || has(w, 'POSS') || has(w, 'PRON') || /'s$/.test(w))) return null;
    for (let k = body.length - 1; k >= 1; k--) {
      if (at && k !== at) continue;
      const L = lb.slice(0, k), R = lb.slice(k); const ls = singular(forge, L[L.length - 1]), rs = singular(forge, R[R.length - 1]);
      if (!ls || !rs) continue;
      const left = L.slice(0, -1).concat([ls]), right = R.slice(0, -1).concat([rs]);
      const s = article(left[0]) + ' ' + join(left) + ' is ' + article(right[0]) + ' ' + join(right);
      const p = parse(forge, s); if (p && p.clause && p.clause.pred && p.clause.pred.type === 'np') return { s, p };
    }
    return null;
  }
  function selfAct(r, wh, aux) {
    const k = r.kartr; if (!k || !k.kernel) return null;
    if (aux && has(aux, 'MOD')) return 'capability';
    return 'self';
  }
  const MATH_OP = { factor: 'factor', simplify: 'simplify', derivative: 'derivative', differentiate: 'derivative', integral: 'integral', integrate: 'integral', solve: 'solve', convert: 'convert' };
  const MATH_ORD = { second: 2, third: 3, fourth: 4 };
  function bareTok(w) { return String(w || '').replace(/[,;:!?]+$/g, ''); }
  /* d/dx is one operator token: derivative with respect to that letter. */
  function diffVar(tok) {
    const w = bareTok(tok).toLowerCase();
    return w.length === 4 && w.charAt(0) === 'd' && w.charAt(1) === '/' && w.charAt(2) === 'd' && 'xyzn'.indexOf(w.charAt(3)) >= 0 ? w.charAt(3) : null;
  }
  function operationAt(lw, i) {
    if (MATH_OP[lw[i]] || diffVar(lw[i])) return i;
    if (MATH_ORD[lw[i]] && lw[i + 1] === 'derivative') return i;
    return -1;
  }
  /* Closed class only. A modal request counts when the next word is an operation, not when it is any verb. */
  function operationHead(lw) {
    let i = 0, modality = null;
    if (has(lw[0], 'PLEASE')) i = 1;
    if ((lw[i] === 'can' || lw[i] === 'could') && has(lw[i], 'MOD') && lw[i + 1] === 'you') {
      const at = operationAt(lw, i + 2);
      if (at < 0) return null;
      return { i: at, modality: lw[i] === 'can' ? 'able' : 'possible' };
    }
    if (lw[i] === 'what' && (lw[i + 1] === 'is' || lw[i + 1] === 'are')) {
      let j = i + 2;
      if (lw[j] === 'the' || lw[j] === 'a' || lw[j] === 'an') j += 1;
      if (operationAt(lw, j) < 0) return null;
      return { i: j, modality: modality };
    }
    const at = operationAt(lw, i);
    return at < 0 ? null : { i: at, modality: modality };
  }
  function equationPieces(ws) {
    const pieces = []; let cur = [];
    for (const w of ws) {
      const stop = /[,;]$/.test(w);
      const bare = bareTok(w).replace(/[?!.]+$/g, '');
      if (bare.toLowerCase() === 'and') { if (cur.length) pieces.push(cur.join(' ')); cur = []; continue; }
      if (bare) cur.push(bare);
      if (stop) { pieces.push(cur.join(' ')); cur = []; }
    }
    if (cur.length) pieces.push(cur.join(' '));
    return pieces.map(s => s.trim()).filter(s => s.indexOf('=') >= 0);
  }
  function computableExpr(op, expr) {
    const s = String(expr || '');
    if (!s.trim()) return false;
    if (op === 'solve' && s.indexOf('=') >= 0) return true;
    if (/\d/.test(s)) return true;
    if (/\b[xyzn]\b/i.test(s)) return true;
    if (/[()^=+\-*/]/.test(s)) return true;
    if (/\b(sin|cos|tan|ln|log|exp|sqrt)\b/i.test(s)) return true;
    return false;
  }
  function mathOperation(ws, lw, f) {
    const head = operationHead(lw);
    if (!head) return null;
    const i = head.i;
    const dv = diffVar(lw[i]);
    if (dv) {
      const expr = ws.slice(i + 1).map(bareTok).join(' ').trim();
      return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: 'derivative', expr: expr, order: null, variable: dv, bounds: null, malformed: !expr, modality: head.modality, rule: 'QF-MATH-CALC' });
    }
    let k = i, order = null;
    if (MATH_ORD[lw[k]] && lw[k + 1] === 'derivative') { order = MATH_ORD[lw[k]]; k += 1; }
    const op = MATH_OP[lw[k]];
    if (!op) return null;
    if (op === 'derivative' || op === 'integral') {
      const needsOf = lw[k] === 'derivative' || lw[k] === 'integral';
      if (needsOf && lw[k + 1] !== 'of') return null;
      let rest = ws.slice(k + 1 + (lw[k + 1] === 'of' ? 1 : 0)).map(w => bareTok(w));
      if (rest.length >= 2 && rest[rest.length - 2].toLowerCase() === 'd' && /^[xyzn]$/i.test(rest[rest.length - 1])) rest.splice(rest.length - 2, 2);
      else if (rest.length && /^d[xyzn]$/i.test(rest[rest.length - 1])) rest.pop();
      let variable = null, bounds = null, malformed = rest.join('').trim() === '';
      const at = word => rest.findIndex(w => w.toLowerCase() === word);
      const respect = at('respect');
      if (respect >= 0) {
        if (!(rest[respect - 1] && rest[respect - 1].toLowerCase() === 'with' && rest[respect + 1] && rest[respect + 1].toLowerCase() === 'to' && rest[respect + 2])) malformed = true;
        else { variable = rest[respect + 2].toLowerCase(); rest = rest.slice(0, respect - 1); }
      }
      const from = at('from');
      if (!malformed && from >= 0) {
        const to = rest.findIndex((w, j) => j > from && w.toLowerCase() === 'to');
        if (to < 0 || to === from + 1) malformed = true;
        else {
          bounds = { lo: rest.slice(from + 1, to).join(' '), hi: rest.slice(to + 1).join(' ') };
          if (!bounds.lo || !bounds.hi) malformed = true;
          rest = rest.slice(0, from);
        }
      }
      const expr = rest.join(' ').trim();
      if (!expr) malformed = true;
      if (!computableExpr(op, expr)) return null;
      return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: op, expr: expr, order: order, variable: variable, bounds: bounds, malformed: malformed, modality: head.modality, rule: 'QF-MATH-CALC' });
    }
    if (op === 'factor' || op === 'simplify') {
      const expr = ws.slice(k + 1).map(w => w.replace(/[?!.]+$/, '')).join(' ').trim();
      if (!computableExpr(op, expr)) return null;
      return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: op, expr: expr, modality: head.modality, rule: op === 'factor' ? 'QF-MATH-FACTOR' : 'QF-MATH-SIMPLIFY' });
    }
    if (op === 'solve') {
      let rest = ws.slice(k + 1);
      let system = false;
      if ((rest[0] || '').toLowerCase() === 'the' && (rest[1] || '').toLowerCase() === 'system') { system = true; rest = rest.slice(2); }
      else if ((rest[0] || '').toLowerCase() === 'system') { system = true; rest = rest.slice(1); }
      else if ((rest[0] || '').toLowerCase() === 'for' && /^[a-z]$/i.test(rest[1] || '')) rest = rest.slice(2);
      const equations = equationPieces(rest);
      if (!system && equations.length >= 2) system = true;
      const malformed = system ? equations.length < 2 : equations.length !== 1;
      if (!computableExpr('solve', equations.join(' '))) return null;
      return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: 'solve', kind: system ? 'system' : 'equation', equations: equations, malformed: malformed, modality: head.modality, rule: 'QF-MATH-SOLVE' });
    }
    const expr = ws.slice(k + 1).map(w => w.replace(/[?!.]+$/, '')).join(' ').trim();
    if (!/\d/.test(expr)) return null;
    return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: 'convert', expr: expr, modality: head.modality, rule: 'QF-MATH-CONVERT' });
  }
  function compileQ(text, forge) {
    const ws = words(text); const lw = ws.map(w => w.toLowerCase());
    const f = { schema: SCHEMA, text: String(text || ''), speech_act: 'stated', mood: 'declarative', wh: null, wh_role: null, aux: null, parsed: false, declarative: null, parses: 0, rule: null, calls_llm: false };
    if (!ws.length) return Object.assign(f, { rule: 'QF-EMPTY' });
    /* arithmetic: an expression of numerals and operators goes to the compute path */
    if (/\d/.test(text) && /^[\d\s+\-*/^().=x×÷%,]+[?]?$/i.test(String(text).trim())) return Object.assign(f, { speech_act: 'compute', mood: 'expression', rule: 'QF-ARITH-EXPR' });
    /* An operation is the verb or the operator, then its expression. A closed-class please, or can/could you,
     * or what-is-the, is the request around that operation. It is not a yes, and it is not stripped as a string. */
    {
      const math = mathOperation(ws, lw, f);
      if (math) return math;
      if (lw[0] === 'what' && (lw[1] === 'is' || lw[1] === 'are') && /^[xyzn]$/.test(lw[2] || '') && (lw[3] === 'when' || lw[3] === 'if')) {
        const eq = ws.slice(4).map(w => bareTok(w).replace(/[?!.]+$/, '')).join(' ').replace(/\bis equal to\b/ig, '=').replace(/\bequals\b/ig, '=');
        if (eq.indexOf('=') >= 0) return Object.assign(f, { speech_act: 'compute', mood: 'operation', op: 'solve', kind: 'equation', equations: [eq], malformed: false, rule: 'QF-MATH-SOLVE' });
      }
    }
    /* interjection-only turn (closed class INTJ): the act is left to the engine's concept reading */
    if (lw.every(w => has(w.replace(/[,!.]/g, ''), 'INTJ') || has(w.replace(/[,!.]/g, ''), 'PLEASE'))) return Object.assign(f, { speech_act: 'interjection', mood: 'interjection', rule: 'QF-INTJ' });
    /* 4.9.243 QF-WHAT-HAPPENS-IF: "What happens if C?" asks for the effect of intervention C.
     * kriyā happen, the gap is the effect (pred), the if-clause is cond. Simulate fills the gap from causal frames. */
    {
      /* only the what-first form; "If C, what happens?" keeps QF-IF- so cond parses as a clause (R4230) */
      const mHappen = String(text || '').trim().match(/^what\s+(?:will\s+)?happen(?:s)?\s+(?:if|when)\s+(.+?)\??$/i)
        || String(text || '').trim().match(/^what\s+if\s+(.+?)\??$/i);
      if (mHappen) {
        const condTxt = mHappen[1].trim().replace(/[.?]+$/, '');
        let cond = parseOpen(forge, condTxt);
        let condCanon = null;
        if (!cond || !cond.clause) {
          const exp = expandMeasures(condTxt);
          if (exp !== condTxt) { const c2 = parseOpen(forge, exp); if (c2 && c2.clause) { cond = c2; condCanon = { rule: 'QF-CANON-SI-PREFIX', surface: condTxt, reading: exp }; } }
        }
        if (!cond || !cond.clause) {
          const lifted = liftMeasures(condTxt);
          if (lifted.stated.length) {
            const c4 = parseOpen(forge, lifted.text);
            if (c4 && c4.clause) { cond = c4; condCanon = { rule: 'QF-CANON-MEASURE', surface: condTxt, reading: lifted.text, stated: lifted.stated }; }
          }
        }
        let stateNum = null;
        if (!cond || !cond.clause) {
          const st = condTxt.match(/^(.*)\s+in\s+(?:the\s+)?state\s+(\d+)\s*$/i);
          if (st) { const c3 = parseOpen(forge, st[1]); if (c3 && c3.clause) { cond = c3; stateNum = st[2]; } }
        }
        const condRoles = cond && cond.clause ? roles(cond.clause, forge) : null;
        if (condRoles && stateNum != null) condRoles.adj = (condRoles.adj || []).concat([{ prep: 'in', role: 'adhikarana', np: { text: 'state ' + stateNum, head: 'state', num: stateNum } }]);
        if (condRoles && condCanon && Array.isArray(condCanon.stated)) condRoles.stated = condCanon.stated;
        Object.assign(f, {
          speech_act: 'what', mood: 'interrogative', wh: 'what', wh_role: 'pred',
          kriya: 'happen', polarity: 'pos', tense: 'present',
          kartr: { text: 'it', head: 'it', kernel: false, user: false },
          pred: { type: 'np', text: 'something', head: 'something', indef: true, kind: 'effect' },
          karma: null, parsed: true, partial: true, declarative: 'something happens ' + (/^\s*what\s+(?:will\s+)?happens?\s+when\b/i.test(text) ? 'when ' : 'if ') + condTxt,
          conditional: true,
          cond: condRoles ? Object.assign({ text: condTxt, parses: cond.parses, open: !!cond.open }, condCanon ? { canonical: [condCanon] } : {}, condRoles) : { text: condTxt, parsed: false, tokens: tokenLine(forge, condTxt) },
          rule: 'QF-WHAT-HAPPENS-IF',
        });
        /* A comparative degree and a dimension adjective are the scale, whether or not the clause parsed. */
        if (f.cond) {
          const DEG = { half: 0.5, twice: 2, double: 2, triple: 3 };
          const DIM = { tall: 'height', high: 'height', wide: 'width', deep: 'depth', long: 'length' };
          let factor = null, dim = null;
          const bits = [];
          if (f.cond.pred && f.cond.pred.text) bits.push(String(f.cond.pred.text));
          (f.cond.adj || []).forEach(a => { if (a && a.np) bits.push(String(a.np.head || a.np.text || '')); });
          (f.cond.tokens || []).forEach(t => bits.push(String(t.w || '')));
          for (const raw of bits) {
            const w = String(raw || '').toLowerCase();
            if (Object.prototype.hasOwnProperty.call(DEG, w)) factor = DEG[w];
            if (DIM[w]) dim = DIM[w];
          }
          if (factor && dim) f.cond.scale = { factor: factor, dim: dim };
        }
        return f;
      }
    }
    /* conditional: "if C, Q" → cond + main */
    if (has(lw[0], 'IF')) {
      let cut = lw.findIndex((w, i) => i > 1 && (/,$/.test(ws[i - 1]) || has(w, 'WH') || has(w, 'THEN')));
      if (cut > 1) {
        const condTxt = join(ws.slice(1, cut)).replace(/,$/, ''); const mainWs = has(lw[cut], 'THEN') ? ws.slice(cut + 1) : ws.slice(cut);
        const cond = parse(forge, condTxt); const main = compileQ(join(mainWs) + (/\?\s*$/.test(text) ? '?' : ''), forge);
        return Object.assign(main, { text: f.text, cond: cond ? Object.assign({ text: condTxt, parses: cond.parses }, roles(cond.clause, forge)) : { text: condTxt, parsed: false }, conditional: true, speech_act: main.speech_act === 'stated' ? 'stated' : main.speech_act, rule: 'QF-IF-' + (main.rule || '') });
      }
    }
    const isQ = /\?\s*$/.test(text) || has(lw[0], 'WH') || ((has(lw[0], 'COP') || has(lw[0], 'AUX') || has(lw[0], 'MOD')) && ws.length > 1);
    /* QF-CANON-WHOSE: "whose N COP X?" → "someone owns X", X of kind N; the asked role is the possessor (kartṛ) */
    if (lw[0] === 'whose' && isQ) {
      const ci = lw.findIndex((w, i) => i >= 2 && has(w, 'COP'));
      if (ci >= 2 && ci < lw.length - 1) {
        const kind = lw[ci - 1]; const body = ws.slice(ci + 1); let vf = 'owns'; try { vf = G.inflect('own', tenseOf(lw[ci])) || vf; } catch (e) {}
        const s = 'someone ' + vf + ' ' + join(body); const p = parse(forge, s);
        if (p && p.clause && p.clause.roles && p.clause.roles.karma) {
          Object.assign(f, roles(p.clause, forge), { wh: 'whose', mood: 'interrogative', aux: lw[ci], wh_role: 'kartr', parsed: true, declarative: s, parses: p.parses, rule: 'QF-WH-SUBJ-DECL', speech_act: 'who' });
          f.karma = Object.assign({}, f.karma, { kind: singular(forge, kind) || kind }); f.wh_det = kind;
          f.canonical = [{ rule: 'QF-CANON-WHOSE', surface_rule: 'QF-WH-ADJ-NOPARSE', surface_declarative: null }];
          return f;
        }
      }
    }
    if (has(lw[0], 'WH') && isQ) {
      const wh = lw[0]; f.wh = wh; f.mood = 'interrogative'; let rest = ws.slice(1); const lrest = lw.slice(1);
      if (wh === 'how' && /^(many|much)$/.test(lrest[0] || '')) {
        f.quantity = lrest[0]; rest = rest.slice(1); lrest.shift();
        /* "how many facts do you know …": the counted noun, then the same auxiliary question. */
        if (lrest.length && !has(lrest[0], 'AUX') && !has(lrest[0], 'COP') && !has(lrest[0], 'MOD') && !has(lrest[0], 'WH')) {
          f.counted = { text: lrest[0], head: String(lrest[0]).toLowerCase().replace(/s$/, '') };
          if (lrest.length >= 2 && (has(lrest[1], 'AUX') || has(lrest[1], 'COP') || has(lrest[1], 'MOD'))) { rest = rest.slice(1); lrest.shift(); }
        }
      }
      const filler = FILLER[wh] || null; const adjunct = ADJUNCT[wh] || null;
      const a0 = lrest[0] || '';
      if (has(a0, 'COP') || has(a0, 'AUX') || has(a0, 'MOD')) {
        f.aux = a0; const body = rest.slice(1);
        const cands = filler ? declaratives(a0, body, filler) : (has(a0, 'COP') && body.length === 1 ? declaratives(a0, body, 'something') : declaratives(a0, body, null));
        /* A strict declarative wins. Do-support must not treat a later noun as the verb just because an open parse accepts it. */
        const strict = [];
        for (const c of cands) { const p = parse(forge, c.s); if (p && p.clause) strict.push({ c, p }); }
        if (!strict.length && filler) {
          for (let i = 1; i < body.length; i++) {
            if (!/^(about|of)$/.test(String(body[i]).toLowerCase())) continue;
            const s = join(body.slice(0, i).concat([filler], body.slice(i)));
            const p = parse(forge, s);
            if (p && p.clause) { strict.push({ c: { s: s }, p }); break; }
          }
        }
        const want = AUX_TENSE[a0];
        const tensed = want ? strict.filter(x => x.p.clause.verb && x.p.clause.verb.tense === want) : [];
        const pick = tensed[0] || strict[0] || cands.map(c => ({ c, p: parseOpen(forge, c.s) })).find(x => x.p && x.p.clause);
        if (pick && pick.p && pick.p.clause) { Object.assign(f, roles(pick.p.clause, forge)); f.parsed = true; f.declarative = pick.c.s; f.parses = pick.p.parses; }
        /* 4.9.241 QF-CANON-PRO-VERB: "do" is the pro-verb. "What can you do?" / "What do you do?" asks for an action of the
         * subject: kriyā do, the karma is the gap (the verb phrase the answer supplies), the modal kept. */
        if (!f.parsed && filler && body.length >= 2 && String(body[body.length - 1]).toLowerCase() === 'do') {
          const so = subjectOnly(forge, body.slice(0, -1));
          if (so && so.k === body.length - 1) {
            const MODS = { can: 'able', could: 'possible', will: 'asserted', would: 'conditional', may: 'possible', might: 'possible', must: 'necessary', should: 'obligation' };
            Object.assign(f, { kriya: 'do', tense: a0 === 'did' ? 'past' : 'present', polarity: 'pos', modality: MODS[a0] || 'asserted', kartr: np(so.p.clause.subj), pred: null,
              karma: { text: filler, head: filler, owner: null, kernel: false, user: false, indef: true }, parsed: true, declarative: join(body.slice(0, -1)) + (MODS[a0] ? ' ' + a0 : '') + ' do ' + filler });
            f.canonical = [{ rule: 'QF-CANON-PRO-VERB', surface_rule: 'QF-WH-AUX-SUBJ', surface_declarative: null }];
          }
        }
        if (!f.parsed) {
          const so = subjectOnly(forge, body);
          if (so) {
            f.kartr = np(so.p.clause.subj); f.partial = true; f.declarative = null;
            /* words after the longest subject noun phrase stay on the frame (a height, a place). They are not dropped. */
            if (so.k < body.length) {
              const rest = join(body.slice(so.k));
              f.locus = { text: rest, parsed: false, tokens: tokenLine(forge, rest) };
            }
          }
        }
        f.wh_role = adjunct || (has(a0, 'COP') ? (body.length ? 'pred' : 'kartr') : 'karma');
        if (!filler && has(a0, 'COP') && body.length === 1) f.wh_role = adjunct || 'pred';
        f.rule = 'QF-WH-AUX-' + (f.parsed ? 'DECL' : f.partial ? 'SUBJ' : 'NOPARSE');
      } else if (filler && (wh === 'what' || wh === 'which') && lrest.length >= 3 && has(lrest[1], 'COP') && !(G && G.CL && G.CL[lrest[0]])) {
        /* 4.9.236: a wh-determiner copula question ("what N is X") asks X's N: X is kartṛ and the gap is a pred of kind N.
         * The kind travels on the gap (pred.kind) so Derive only fills it with something shown to be an N. */
        const kind = lrest[0]; f.aux = lrest[1]; const body = rest.slice(2);
        const so = subjectOnly(forge, body);
        if (so && so.k === body.length) {
          f.kriya = 'be'; f.polarity = 'pos'; f.kartr = np(so.p.clause.subj); f.karma = null;
          f.pred = { type: 'np', text: 'some ' + kind, head: kind, kind, owner: null, kernel: false, user: false, indef: true };
          f.partial = true; f.declarative = join(body) + ' is some ' + kind;
        }
        f.wh_role = 'pred'; f.wh_det = kind; f.rule = 'QF-WH-DET-COP-' + (f.partial ? 'SUBJ' : 'NOPARSE');
      } else if (wh === 'how' && lrest.length >= 2 && sensesOf(forge, lrest[0], 'a').length && (has(lrest[1], 'COP') || has(lrest[1], 'AUX'))) {
        /* "How old are you?" is a copula whose predicate degree is the gap. The adjective comes from the lexicon. */
        const adj = rest[0]; f.aux = lrest[1];
        let body = rest.slice(2); let unit = [];
        const inAt = body.findIndex(w => String(w).toLowerCase() === 'in');
        if (inAt >= 1) { unit = body.slice(inAt); body = body.slice(0, inAt); }
        const s = join(body.concat([f.aux, adj], unit));
        const p = parse(forge, s) || parseOpen(forge, s);
        if (p && p.clause) { Object.assign(f, roles(p.clause, forge)); f.parsed = true; f.declarative = s; f.parses = p.parses; }
        if (String(adj).toLowerCase() === 'old') f.pred = { type: 'np', text: 'something', head: 'something', owner: null, kernel: false, user: false, indef: true };
        f.degree = String(adj).toLowerCase(); f.wh_role = 'pred'; f.rule = 'QF-HOW-ADJ-' + (f.parsed ? 'DECL' : 'NOPARSE');
      } else if (filler) { /* subject question: the wh-word is kartṛ ("who wrote Hamlet" → "someone wrote Hamlet") */
        const s = join([filler].concat(rest));
        const strict = parse(forge, s);
        const p = (strict && strict.clause) ? strict : parseOpen(forge, s);
        if (p && p.clause) { Object.assign(f, roles(p.clause, forge)); f.parsed = true; f.declarative = s; f.parses = p.parses; if (!(strict && strict.clause)) f.lexicon = 'open'; }
        f.wh_role = 'kartr'; f.rule = 'QF-WH-SUBJ-' + (f.parsed ? 'DECL' : 'NOPARSE');
      } else { f.wh_role = adjunct; f.rule = 'QF-WH-ADJ-NOPARSE'; }
      f.speech_act = selfAct(f, wh, f.aux) || wh;
      if (f.quantity === 'many' && f.counted && f.counted.head === 'fact' && !f.parsed) { f.kriya = 'remember'; f.partial = true; f.wh_role = f.wh_role || 'karma'; }
      const unknown = [];
      for (let i = 0; i < lw.length; i++) {
        const w = lw[i];
        if (!w || has(w, 'WH') || has(w, 'COP') || has(w, 'AUX') || has(w, 'MOD') || has(w, 'DET') || has(w, 'PREP') || has(w, 'PRON')) continue;
        if (w === 'my' || w === 'your' || w === 'his' || w === 'her' || w === 'its' || w === 'our' || w === 'their' || w === 'that' || w === 'this' || w === 'those' || w === 'these') continue;
        if (sensesOf(forge, w).length) continue;
        const shown = String(ws[i] || w).replace(/[?!.]+$/g, '');
        if (shown && shown.split('').some(ch => ch >= '0' && ch <= '9')) continue;
        if (unknown.indexOf(shown) < 0) unknown.push(shown);
      }
      if (unknown.length) f.unknown_names = unknown;
      return f;
    }
    if (isQ && (has(lw[0], 'COP') || has(lw[0], 'AUX') || has(lw[0], 'MOD'))) { /* yes/no: polarity of the declarative */
      f.mood = 'interrogative'; f.aux = lw[0]; f.wh_role = 'polarity';
      const gp = /^(are|were)$/.test(lw[0]) ? genericPlural(forge, ws.slice(1)) : null;
      if (gp) { Object.assign(f, roles(gp.p.clause, forge)); f.parsed = true; f.declarative = gp.s; f.parses = gp.p.parses;
        f.canonical = [{ rule: 'QF-CANON-GENERIC-PLURAL', surface_rule: 'QF-YN-DECL', surface_declarative: null }]; }
      /* Among the declaratives that parse, a prepositional predicate whose preposition is in the question
       * ("is the red car inside the garage?" → "the red car is inside the garage") wins over a shorter subject
       * that swallowed that preposition ("the red is car inside the garage"). Otherwise the copula stays as early
       * as a real parse allows ("is Aster inside Cobalt?" → "Aster is inside Cobalt", not "Aster inside is Cobalt"). */
      if (!gp) {
        const aux = String(lw[0]).toLowerCase();
        const at = s => s.toLowerCase().split(/\s+/).indexOf(aux);
        const cands = declaratives(lw[0], ws.slice(1), null).slice().sort((a, b) => at(a.s) - at(b.s) || a.s.localeCompare(b.s));
        const parsed = [];
        for (const c of cands) { const p = parse(forge, c.s); if (p && p.clause) parsed.push({ c, p, r: roles(p.clause, forge) }); }
        const surface = ws.slice(1).map(w => w.toLowerCase());
        /* "of" on a noun ("part of the car") is the noun's complement, not a predicate preposition. Preferring
         * the of-PP would move "part" into the subject ("the wheel part is of the car"). inside/in/on stay. */
        const adjective = w => sensesOf(forge, w, 'a').length > 0 || sensesOf(forge, w, 's').length > 0;
        /* An adjective that takes the following preposition ("next to", "married to") keeps it. The earliest
         * copula can split a noun phrase ("the red is car next to the garage"); that noun is not the adjective. */
        const adjComp = parsed.filter(x => {
          const word = String((x.r.pred && x.r.pred.text) || '').toLowerCase();
          return x.r.pred && x.r.pred.type === 'adj' && adjective(word) && (x.r.adj || []).some(a => a && a.np && surface.includes(String(a.prep || '').toLowerCase()));
        });
        const withPrep = parsed.filter(x => {
          if (!x.r.pred || x.r.pred.type !== 'pp') return false;
          const prep = String(x.r.pred.prep || '').toLowerCase();
          if (!prep || prep === 'of' || !surface.includes(prep)) return false;
          /* A bare year after in/from/to is kāla, not the predicate. The nominal stays the predicate. */
          const yearNp = x.r.pred.np && /^\d{3,4}$/.test(String(x.r.pred.np.num || x.r.pred.np.text || ''));
          if (yearNp && (prep === 'in' || prep === 'from' || prep === 'to')) return false;
          const complement = parsed.some(y => {
            const word = String((y.r.pred && y.r.pred.text) || '').toLowerCase();
            return y.r.pred && y.r.pred.type === 'adj' && adjective(word) && (y.r.adj || []).some(a => a && String(a.prep || '').toLowerCase() === prep && a.np);
          });
          return !complement;
        });
        const passive = parsed.find(x => x.r.voice === 'passive');
        const mainCopula = parsed.find(x => x.r.kriya === 'be' && x.r.pred);
        const pick = passive || adjComp[0] || withPrep[0] || (parsed[0] && parsed[0].r.kriya !== 'be' && mainCopula) || parsed[0];
        if (pick) { Object.assign(f, pick.r); f.parsed = true; f.declarative = pick.c.s; f.parses = pick.p.parses; }
      }
      f.speech_act = selfAct(f, null, f.aux) || 'stated'; f.polar = true; f.rule = 'QF-YN-' + (f.parsed ? 'DECL' : 'NOPARSE');
      /* Two ability questions joined by and ("can you V and also W") are each the same ability question. */
      if (!f.kriya && /^(can|could)$/.test(lw[0]) && lw[1] === 'you') {
        const rest = ws.slice(2).join(' ').replace(/[?]+$/, '');
        const bits = rest.split(/\s+and(?:\s+also)?\s+/i).map(s => s.trim()).filter(Boolean);
        if (bits.length >= 2) {
          const frames = bits.map(b => compileQ(lw[0] + ' you ' + b + '?', forge));
          if (frames.length === bits.length && frames.every(x => x && x.kriya && x.modality === 'able')) {
            const more = frames.slice(1).map(x => { const c = Object.assign({}, x); delete c.conjuncts; return c; });
            return Object.assign(f, frames[0], { text: f.text, conjuncts: more, polar: true, rule: 'QF-YN-DECL' });
          }
        }
      }
      return f;
    }
    /* 4.9.246 QF-WH-INSITU: "Aspirin has what molecular weight?" is the same copula as "What is the molecular weight of aspirin?"
     * The wh-word is the gap inside the clause; a have-property is the genitive copula (the property of X is something). */
    {
      const wi = lw.indexOf('what');
      if (wi > 0) {
        const gapWords = ws.slice(wi + 1);
        const s = join(ws.slice(0, wi).concat(['something']));
        const pIn = gapWords.length ? parseOpen(forge, s) : null;
        if (pIn && pIn.clause) {
          Object.assign(f, roles(pIn.clause, forge), { wh: 'what', mood: 'interrogative', wh_role: 'karma', parsed: true, declarative: s, parses: pIn.parses, rule: 'QF-WH-INSITU', speech_act: 'what' });
          const propHead = gapWords[gapWords.length - 1].toLowerCase();
          const propAdjs = gapWords.slice(0, -1).map(w => w.toLowerCase());
          if (f.kriya === 'have' && f.kartr && f.kartr.text && /^(weight|mass|formula|structure|charge)$/.test(propHead)) {
            const reading = 'the ' + propAdjs.concat([propHead]).join(' ') + ' of ' + f.kartr.text + ' is something';
            if (reparse(forge, f, reading, 'QF-CANON-HAS-PROPERTY')) { f.wh_role = 'pred'; f.speech_act = 'what'; return f; }
          }
          return f;
        }
      }
    }
    /* declarative */
    const p = parse(forge, join(ws));
    if (p && p.clause) { Object.assign(f, roles(p.clause, forge)); f.parsed = true; f.declarative = join(ws); f.parses = p.parses; f.rule = 'QF-DECL'; return f; }
    /* imperative: the addressee is kartṛ. A leading please is the closed-class request, then the same imperative. */
    const asImperative = (words0) => {
      const lowered = words0.map((w, i) => i === 0 ? w.toLowerCase() : w);
      const imps = ['you ' + join(lowered)]; if (lowered.length > 2) imps.push('you ' + join([lowered[0], 'that'].concat(lowered.slice(1))));
      for (const s of imps) { const pi = parseOpen(forge, s);
        if (pi && pi.clause) { Object.assign(f, roles(pi.clause, forge)); f.parsed = true; f.mood = 'imperative'; f.speech_act = 'command'; f.declarative = s; f.parses = pi.parses; f.rule = 'QF-IMP'; return f; } }
      return null;
    };
    if (has(lw[0], 'PLEASE') && ws.length > 1) { const peeled = asImperative(ws.slice(1)); if (peeled) return peeled; }
    const imp = asImperative(ws); if (imp) return imp;
    /* a bare noun phrase (a fragment, e.g. a reply that picks a meaning) */
    const pf = parse(forge, join(ws) + ' is something');
    if (pf && pf.clause && pf.clause.subj) { f.kartr = np(pf.clause.subj); f.mood = 'fragment'; f.rule = 'QF-FRAGMENT-NP'; return f; }
    f.rule = 'QF-NOPARSE'; return f;
  }
  /* 4.9.241 (Nic: natural conversation) the utterance's conversational acts, read with the speech-act lexicon
   * (src/speech_acts.js, the copy of engine/rmc_engine_v1/speech_acts.json). Leading acts the lexicon answers (greet, thank,
   * apologize, farewell) are recorded on the frame (f.acts): alone they are the turn (QF-SPEECH-ACT); before a question the
   * rest is compiled as the question (QF-ACT-PREFIX, the frame keeps the whole text). An act answered by its frame
   * (ask_wellbeing, ask_help) is compiled to the question its lexicon frame realizes (QF-ACT-FRAME): the kāraka frame
   * {kriyā, kartṛ listener, gap} is put in words by rule (the wh-word of the gap, the modal of the modality, the listener as
   * "you") and compiled like any question, so every form of the act has the same frame. No reply is chosen here. */
  const SA = isNode ? require('./speech_acts.js') : root.KSpeechActs;
  const MODAL = { able: 'can', possible: 'may', necessary: 'must' };
  function frameQuestion(fr) {
    if (!fr || !fr.wh || fr.kartr !== 'listener') return null;
    if (fr.kriya === 'be' && fr.prakara === 'gap') return fr.wh + ' are you?';
    if (fr.karma === 'gap') return fr.wh + ' ' + (MODAL[fr.modality] || 'do') + ' you ' + fr.kriya + '?';
    return null;
  }
  function actFrame(text, forge) {
    if (!SA || typeof SA.classify !== 'function') return null;
    const c = SA.classify(text); if (!c.acts.length) return null;
    const entry = a => SA.DATA.acts[a.act] || {};
    const rec = a => ({ act: a.act, form: a.form, response: entry(a).response || null, answered_by: entry(a).answered_by, frame: entry(a).frame });
    const prefix = []; for (const a of c.acts) { const e = entry(a); if (e.answered_by === 'act' && e.response) prefix.push(a); else break; }
    if (prefix.length) {
      const rest = String(text || '').slice(prefix[prefix.length - 1].end).replace(/^[\s,.!?;:]+/, '');
      if (!rest.trim()) return { schema: SCHEMA, text: String(text || ''), speech_act: 'greeting', mood: 'speech_act', wh: null, wh_role: null, aux: null, parsed: false, declarative: null, parses: 0, rule: 'QF-SPEECH-ACT', acts: prefix.map(rec), act_match: c.match, calls_llm: false };
      const g = compile(rest, forge);
      return Object.assign({}, g, { text: String(text || ''), acts: prefix.map(rec), act_rest: rest, canonical: (g.canonical || []).concat([{ rule: 'QF-ACT-PREFIX', acts: prefix.map(a => a.act), rest }]) });
    }
    const a = c.acts[0], e = entry(a);
    if (e.answered_by === 'frame' && c.acts.length === 1 && c.pure) {
      const q = frameQuestion(e.frame); if (!q) return null;
      const g = canonicalize(compileQ(q, forge), forge); if (!g.parsed) return null;
      return Object.assign({}, g, { text: String(text || ''), acts: [rec(a)], canonical: (g.canonical || []).concat([{ rule: 'QF-ACT-FRAME', act: a.act, reading: q }]) });
    }
    return null;
  }
  function termOf(frame) {
    if (!frame) return null;
    if (frame.kriya === 'define' && frame.karma) return frame.karma.head || frame.karma.text;
    if (frame.kriya === 'mean' && frame.kartr) return frame.kartr.head || frame.kartr.text;
    if (frame.kriya === 'be' && frame.kartr && String(frame.kartr.head || '') === 'meaning' && frame.kartr.of) return frame.kartr.of.head || frame.kartr.of.text;
    return null;
  }
  function attachLexicon(frame, forge) {
    const term = termOf(frame);
    if (!term || !forge || !forge.lexicon || typeof forge.lexicon.controlled !== 'function') return frame;
    const head = String(term).toLowerCase();
    let concepts = [];
    try { concepts = (forge.lexicon.controlled(head) || []).filter(c => c && (c.surfaces || []).some(s => String(s).toLowerCase() === head) && c.senses && c.senses[0] && c.senses[0].gloss); } catch (e) { concepts = []; }
    if (concepts.length === 1) frame.lexicon = { id: concepts[0].id, term: head, gloss: concepts[0].senses[0].gloss, source: concepts[0].source || null, status: concepts[0].status || null };
    else if (concepts.length > 1) frame.lexicon = { ambiguous: true, term: head, ids: concepts.map(c => c.id) };
    return frame;
  }
  function glosses(forge, w) { return sensesOf(forge, w).map(s => String(s.gloss || '')); }
  function comparativeLex(forge, w) {
    const g = glosses(forge, w).map(x => x.trim());
    if (g.some(x => /^\(?comparative\b/i.test(x) || /^\(superlative\b/i.test(x) || /^comparative of\b/i.test(x))) return true;
    const row = G.IRRA && G.IRRA[String(w || '').toLowerCase()];
    if (row && (row[1] === 'cmp' || row[1] === 'sup')) return true;
    try { if (WR && WR.COMPARATIVES && WR.COMPARATIVES.has(String(w || '').toLowerCase())) return true; } catch (e) {}
    return false;
  }
  function preferenceWord(forge, w) {
    if (!w) return false;
    if (comparativeLex(forge, w)) return true;
    const emotion = sensesOf(forge, w).some(s => s.lexname === 'verb.emotion');
    if (emotion && glosses(forge, w).some(g => (String(g).toLowerCase().match(/[a-z]+/g) || []).some(t => comparativeLex(forge, t)))) return true;
    for (const s of sensesOf(forge, w)) {
      if (s.pos !== 'a' && s.pos !== 'r') continue;
      const tokens = String(s.gloss || '').toLowerCase().match(/[a-z]+/g) || [];
      for (const t of tokens) {
        const stems = [t];
        if (t.endsWith('ed')) stems.push(t.slice(0, -2), t.slice(0, -1), t.slice(0, -3));
        if (t.endsWith('ing')) stems.push(t.slice(0, -3), t.slice(0, -3) + 'e');
        for (const lemma of stems) {
          if (!lemma || !sensesOf(forge, lemma).some(v => v.lexname === 'verb.emotion')) continue;
          if (glosses(forge, lemma).some(g => (String(g).toLowerCase().match(/[a-z]+/g) || []).some(u => comparativeLex(forge, u)))) return true;
        }
        if (glosses(forge, t).some(g => /^more\s+\w+/.test(String(g).trim()) && /\bthan\b/.test(g))) return true;
      }
      if (s.pos === 'r' && /^more\s+\w+/.test(String(s.gloss || '').trim())) return true;
    }
    return false;
  }
  function preferOptions(forge, np) {
    if (!np) return [];
    const members = Array.isArray(np.conj) ? np.conj : [];
    if (members.length < 2) return [];
    const marked = members.filter(c => (c.adjs || []).some(a => preferenceWord(forge, a)) || preferenceWord(forge, c.head) || preferenceWord(forge, String(c.text || '').split(/\s+/).pop()));
    const plain = members.filter(c => marked.indexOf(c) < 0 && c.head);
    return plain.length >= 2 ? plain.map(c => String(c.head).toLowerCase()) : [];
  }
  function markExpressive(forge, frame) {
    /* A creative or opinion act is read off the parsed frame and the lexicon class of its verb and object.
     * Comparative and superlative evaluation is the grammar's degree and the lexicon's own class, not a word list. */
    if (!frame) return frame;
    if (frame.wh === 'which' && frame.locus && frame.locus.tokens && frame.locus.tokens.length) {
      const verb = String(frame.locus.tokens[0].w || '').toLowerCase();
      if (preferenceWord(forge, verb) || sensesOf(forge, verb, 'v').some(s => s.lexname === 'verb.emotion')) {
        frame.speech_act = 'prefer';
        frame.kriya = verb;
        frame.expressive = 'opinion';
      }
    }
    const options = preferOptions(forge, frame.kartr);
    const asked = frame.wh === 'which' || frame.wh === 'what';
    const evalAdj = (frame.kartr && (frame.kartr.adjs || []).some(a => preferenceWord(forge, a))) || options.length >= 2;
    if (asked && (evalAdj || (frame.pred && (frame.pred.type === 'cmp' || frame.pred.type === 'sup')))) {
      frame.speech_act = 'prefer';
      frame.expressive = 'opinion';
      if (options.length) frame.prefer_options = options;
    }
    if (!frame.expressive && frame.aux === 'would') {
      let words = [];
      try { words = String(frame.text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean); } catch (e) { words = []; }
      if (words.some(w => preferenceWord(forge, w))) {
        frame.speech_act = 'prefer';
        frame.expressive = 'opinion';
        const sides = String(frame.text || '').split(/\bor\b/i).slice(0, 2);
        const opts = sides.map(part => {
          const kept = part.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w && !preferenceWord(forge, w) && !(G.CL && G.CL[w]));
          return kept.length ? kept[kept.length - 1] : '';
        }).filter(Boolean);
        if (opts.length >= 2) frame.prefer_options = opts;
      }
    }
    if (frame.mood === 'imperative' && frame.parsed && frame.kriya) {
      const files = sensesOf(forge, frame.kriya, 'v').map(s => s.lexname || '');
      const talks = files.indexOf('verb.creation') >= 0 || files.indexOf('verb.communication') >= 0;
      const head = frame.karma && frame.karma.head;
      const senses = head ? sensesOf(forge, head, 'n') : [];
      const comm = senses.filter(s => s.lexname === 'noun.communication');
      const gloss = comm.map(s => String(s.gloss || '')).join(' ');
      const poem = talks && /metrical|verse|rhythm/.test(gloss);
      const story = talks && /narrat|fiction/.test(gloss);
      if (poem || story || frame.kriya === 'describe' || frame.kriya === 'imagine') {
        frame.speech_act = poem ? 'compose' : story ? 'narrate' : 'describe';
        frame.expressive = frame.speech_act === 'compose' ? 'lines' : 'prose';
      }
    }
    if (/^what happens next\??$/i.test(String(frame.text || '').trim())) {
      frame.speech_act = 'narrate';
      frame.expressive = 'prose';
      frame.continuation = true;
    }
    return frame;
  }
  function compile(text, forge) {
    let frame;
    try { frame = attachLexicon(actFrame(text, forge) || canonicalize(compileQ(text, forge), forge), forge); }
    catch (e) { frame = { schema: SCHEMA, text: String(text || ''), speech_act: null, parsed: false, rule: 'QF-ERROR', error: String(e && e.message || e).slice(0, 200), calls_llm: false }; }
    frame = markExpressive(forge, frame);
    if (frame && (frame.parsed || frame.expressive)) return frame;
    try {
      const L = (typeof module !== 'undefined' && module.exports) ? require('./learning.js') : root.KLearning;
      const learned = L && L.applyFrame ? L.applyFrame(text) : null;
      if (learned) return learned;
    } catch (e) { /* a missing learner leaves the unparsed frame */ }
    const parts = String(text || '').split(/(?<=[.!?])\s+/).filter(Boolean);
    if (parts.length > 1) {
      let first = null;
      try { first = attachLexicon(actFrame(parts[0], forge) || canonicalize(compileQ(parts[0], forge), forge), forge); }
      catch (e) { first = null; }
      first = markExpressive(forge, first);
      if (first && first.expressive) {
        first.rest = parts.slice(1).join(' ');
        first.text = String(text || '');
        return first;
      }
    }
    return frame;
  }
  /* A sim-ask reply is either measures, a kind, or both. The measures are the same lift the question frame
   * already uses. The leftover noun phrase is read as the predicate of a copula, so the kind is a kāraka
   * and not a splice into the pending question. */
  function supplement(text, forge) {
    const lifted = liftMeasures(text);
    let rest = String(lifted.text || '').replace(/[?.!]+$/g, '').replace(/\s+,/g, ' ').replace(/\band\b/gi, ' ').replace(/[,]+/g, ' ').replace(/\s+/g, ' ').trim();
    rest = rest.replace(/^(?:it is|it's|this is|that is)\s+/i, '').trim();
    let phrase = null;
    if (rest && !/^\d/.test(rest)) {
      const low = rest[0].toLowerCase() + rest.slice(1);
      const parsed = parseOpen(forge, 'it is ' + low);
      const pred = parsed && parsed.clause ? roles(parsed.clause, forge).pred : null;
      if (pred && pred.type === 'np' && pred.text) phrase = String(pred.text);
    }
    return { stated: lifted.stated, phrase: phrase, calls_llm: false };
  }
  /* An imperative forget names its object. A that-clause is one sentence. "everything about NP" is that owner only.
   * A bare noun is not a sentence, and a capability question is not this command. */
  function forgetTarget(frame) {
    if (!frame || frame.rule !== 'QF-IMP' || frame.kriya !== 'forget' || frame.polarity === 'neg' || frame.modality === 'able') return { ok: false, rule: 'FORGET-NOT-A-COMMAND' };
    const about = (frame.adj || []).find(a => a && a.prep === 'about' && a.np && a.np.head);
    if (frame.karma && frame.karma.head === 'everything' && about) return { ok: true, kind: 'about', np: about.np };
    if (frame.karma && frame.karma.clause && frame.karma.text) return { ok: true, kind: 'sentence', text: frame.karma.text };
    return { ok: false, rule: 'FORGET-NOT-A-CLAUSE' };
  }
  /* A dictionary gloss is not a sentence to recite. Split it into the clauses the grammar can say:
   * the head noun is the kind, an -ing verb is a behavior, another adjective is a property,
   * and a with-phrase is something the noun has. */
  function glossClauses(topic, gloss, forge) {
    const G = (typeof module !== 'undefined' && module.exports) ? require('./grammar.js') : root.KGrammar;
    const lex = forge && forge.lexicon;
    const glex = forge && forge.grammarLex;
    const headWord = String(topic || '').trim().toLowerCase();
    const raw = String(gloss || '').replace(/[;.].*$/, '').trim();
    if (!G || !headWord || !raw || !glex) return [];
    const has = (w, pos) => !!(lex && lex.hasPos && lex.hasPos(w, pos));
    const toks = G.tokenize(raw).filter(t => t && !/^[,.;]$/.test(t.w));
    const P = G.Parser(toks, glex);
    const subj = { det: 'a', head: [headWord], surface: [headWord] };
    const be = { lemma: 'be', tense: 'present', pol: 'pos', mod: 'asserted' };
    function say(clause) {
      let text = '';
      try { text = String(G.clauseText(clause, 'kernel') || ''); } catch (e) { text = ''; }
      if (!text) return '';
      const cap = text.charAt(0).toUpperCase() + text.slice(1);
      return /[.!?]$/.test(cap) ? cap : cap + '.';
    }
    let best = null;
    for (let i = 0; i < toks.length; i++) {
      P.np(i).forEach(n => {
        const node = n && n.node;
        if (!node || node.propn || !Array.isArray(node.head) || !node.head.length) return;
        const span = n.i - i;
        const rank = node.head.length * 10 + span;
        if (!best || rank > best.rank) best = { start: i, end: n.i, node: node, span: span, rank: rank };
      });
    }
    const covered = {};
    for (let i = 0; i < toks.length; i++) {
      P.np(i).forEach(n => {
        const node = n && n.node;
        const proper = node && (node.propn || (node.conj && node.conj.some(c => c && c.propn)));
        if (!proper || n.i > (best ? best.start : toks.length)) return;
        for (let k = i; k < n.i; k++) covered[k] = 1;
      });
    }
    const out = [];
    const seen = {};
    function push(text) { if (text && !seen[text]) { seen[text] = 1; out.push(text); } }
    if (best) {
      const heads = best.node.head.filter(Boolean);
      const kind = heads.join(' ');
      if (kind && kind !== headWord) push(say({ subj: subj, verb: be, pred: { type: 'np', np: { det: 'a', head: heads, surface: heads } } }));
      (best.node.adjs || []).forEach(w => {
        if (typeof w !== 'string') return;
        const stem = ingStem(w);
        if (stem && stem !== 'consist' && stem !== 'have' && stem !== 'use' && stem !== 'include' && stem !== 'be') { push(say({ subj: subj, verb: { lemma: stem, tense: 'present', pol: 'pos', mod: 'asserted' }, roles: {} })); return; }
        if (has(w, 'n')) return;
        if (has(w, 'a') || has(w, 's')) push(say({ subj: subj, verb: be, pred: { type: 'adj', words: [w] } }));
      });
      if (best.node.of && Array.isArray(best.node.of.head)) push(say({ subj: subj, verb: be, pred: { type: 'pp', prep: 'of', np: best.node.of } }));
      const pp = best.node.pp;
      if (pp && pp.prep === 'with' && pp.np && Array.isArray(pp.np.head)) {
        const np = Object.assign({}, pp.np);
        if (!np.det && !np.plural) np.det = 'a';
        push(say({ subj: subj, verb: { lemma: 'have', tense: 'present', pol: 'pos', mod: 'asserted' }, roles: { karma: np } }));
      }
    }
    const light = { consist: 1, have: 1, use: 1, include: 1, be: 1 };
    function ingStem(w) {
      if (!w.endsWith('ing') || w.length < 6) return '';
      const base = w.slice(0, -3);
      const restored = base + 'e';
      if (has(restored, 'v') && restored.slice(0, -1) + 'ing' === w) return restored;
      return has(base, 'v') ? base : '';
    }
    const limit = best ? best.start : toks.length;
    for (let i = 0; i < limit; i++) {
      if (covered[i]) continue;
      const w = toks[i].w;
      const stem = ingStem(w);
      if (stem && !light[stem]) push(say({ subj: subj, verb: { lemma: stem, tense: 'present', pol: 'pos', mod: 'asserted' }, roles: {} }));
      else if (has(w, 'a') || has(w, 's')) push(say({ subj: subj, verb: be, pred: { type: 'adj', words: [w] } }));
    }
    return out.filter(Boolean);
  }
  /* The head noun of a definition, as its own sentence, so two sources that both call it a bird agree. */
  function kindSentence(topic, text, forge) {
    const lex = forge && forge.lexicon;
    const headWord = String(topic || '').trim().toLowerCase();
    if (!lex || !lex.hasPos || !headWord) return '';
    const boundary = { in: 1, of: 1, with: 1, on: 1, for: 1, from: 1, by: 1, at: 1, that: 1, which: 1, where: 1, who: 1 };
    const meta = { member: 1, family: 1, species: 1, genus: 1, genera: 1, part: 1, kind: 1, form: 1, name: 1, group: 1, type: 1, order: 1, class: 1 };
    const words = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
    const before = [], after = [];
    let hit = false;
    words.forEach(w => {
      if (boundary[w]) { hit = true; return; }
      let lemma = w.endsWith('s') && w.length > 4 && !w.endsWith('ss') ? w.slice(0, -1) : w;
      if (lemma === headWord || meta[lemma] || !lex.hasPos(lemma, 'n') || lex.hasPos(lemma, 'a')) return;
      (hit ? after : before).push(lemma);
    });
    const noun = (before.length ? before : after).slice(-1)[0];
    if (!noun) return '';
    const det = 'aeiou'.indexOf(noun.charAt(0)) >= 0 ? 'an' : 'a';
    const sub = 'aeiou'.indexOf(headWord.charAt(0)) >= 0 ? 'An' : 'A';
    return sub + ' ' + headWord + ' is ' + det + ' ' + noun + '.';
  }
  const api = { SCHEMA, CLAUSE, compile, clause, clauseCached, readings, splitClauses, supplement, forgetTarget, glossClauses, kindSentence, FILLER, ADJUNCT };
  if (isNode) module.exports = api; else root.KQFrame = api;
})(typeof self !== 'undefined' ? self : this);
