# Forge Mobile

Forge is a symbolic reasoning engine. It runs on the phone as an installable progressive web app, and it is published at [https://bogaertn.github.io/forge-mobile/](https://bogaertn.github.io/forge-mobile/). A question is compiled into a Pāṇinian kāraka frame, recalled against memory and a symbolic world, derived with checked rules, on-device simulators, and admitted mechanisms, then spoken only when fixed gates pass. The same grammar that realized the sentence parses it again.

Forge uses no language model, no neural net, and no embeddings. Ask results record `calls_llm: false`. Understanding a sentence is separate from permission to store it, send it, or run it.

**Version 4.9.297**, the contents of [`source/VERSION`](source/VERSION). The published build record is [`build-info.json`](https://bogaertn.github.io/forge-mobile/build-info.json). Service-worker cache `forge-mobile-v4.9.297`. Feature registry 402. The live publish gate for this build is 1021 passed of 1021, 0 failed, 0 not run.

Copyright (c) 2026 Nic Bogaert / Ai.Web. All Rights Reserved. See [`LICENSE`](LICENSE).

## Contents

- [What Forge is](#what-forge-is)
- [Quick start](#quick-start)
- [Architecture](#architecture)
- [The Ask pipeline](#the-ask-pipeline)
- [Language](#language)
- [Agents and roles](#agents-and-roles)
- [On-device simulators](#on-device-simulators)
- [Sources and admission](#sources-and-admission)
- [World model](#world-model)
- [Learned rules](#learned-rules)
- [Sealed sandbox and dream state](#sealed-sandbox-and-dream-state)
- [Creative mode](#creative-mode)
- [Memory, vault, and the app](#memory-vault-and-the-app)
- [Supabase verified-fact store](#supabase-verified-fact-store)
- [Verification](#verification)
- [Privacy and egress](#privacy-and-egress)
- [Boundaries](#boundaries)
- [Roadmap](#roadmap)
- [Further reading](#further-reading)
- [License](#license)

## What Forge is

Forge Mobile is a deterministic language kernel plus a recursive reasoning spine (RMC). The Language Core compiles supported English into symbolic meaning and realizes selected meaning back into a sentence. RMC constructs candidate meanings, applies warrants and gates, and selects what may be spoken. External tools and simulators supply provenance-bearing evidence. A returned result is not truth, permission, memory, or a publisher.

A lookup stays evidence. A lasting memory write requires an explicit request. Creative and imagined replies are labelled and are not stored as facts. Money movement stays disabled. Letter-pack publish from the phone stays gated.

The live Ask path is `rmc_engine_v1.rmc_core.run`. The phone client is `source/src/rmc_client.js`. Modules whose names mention a model (`language_core_grok_infer.py`, `llm_renderer.py`) do not call a model host. The renderer lane is blocked. Legacy model commands are refused.

This is controlled English for the constructions the grammar takes. It is not unrestricted natural-language understanding.

## Quick start

Open the live app:

[https://bogaertn.github.io/forge-mobile/](https://bogaertn.github.io/forge-mobile/)

The site installs on a phone and then runs from its cache (`source/manifest.json`, `source/sw.js`). Ask is the conversation. The prompt says it will not execute commands. Voice input uses the device speech recognizer and is marked unverified.

To run from a clone (Node 20 and Python 3):

```
git clone https://github.com/BogaertN/forge-mobile.git
cd forge-mobile
sh source/tools/prepare_clone.sh
cd source && python3 -m http.server 8765
```

Then open `http://127.0.0.1:8765/`. The service worker registers only on `http` or `https`.

The full local gate, from the repository root:

```
sh source/tools/release.sh
```

That script prepares the clone, runs the full suite, builds `_release/site` and `_release/single`, and checks the artifact. GitHub Pages publishes `_release/site` only.

## Architecture

```mermaid
flowchart TD
  Q[Question] --> Parse[Parse: kāraka frame]
  Parse --> Recall[Recall: memory and world facts]
  Recall --> Derive[Derive: rules, math, simulators, mechanisms]
  Derive --> Gate[Gate: C 0.87, Echo 0.85, drift 0.35]
  Gate -->|spoken| Compile[Outward compile and grammar.js]
  Gate -->|held| Gap[Athena gap]
  Compile --> Echo[Echo: reparse the sentence]
  Echo --> Card[Ask card and path label]
  Gap --> Neo[Neo schedules the gap queue]
  Neo --> Athena[Athena researches open sources]
  Athena --> Gilligan[Gilligan validates]
  Gilligan --> Store[Admitted facts and learned rules]
  Store --> Recall
  Derive --> Sim[On-device simulators]
  Sim --> Receipts[Sealed receipts as evidence]
  Receipts --> Mech[Mechanism search]
  Mech --> Derive
  Idle[Idle dream search] --> Sandbox[Tainted sandbox]
  Sandbox -->|questions only| Gap
```

| Layer | Role |
|---|---|
| `source/src/qframe.js`, `grammar.js` | Parse inward, realize outward, Echo reparse |
| `source/engine/rmc_engine_v1/rmc_core.py` | One Ask run: parse, recall, derive, gate, compile |
| `world_model_v1.py`, `computed_math.py` | Symbolic Derive and checked math |
| `source/src/sim_device.js`, `sim_device.py` | Plan and solve on-device or Home PC jobs |
| `source/src/mechanisms.js`, `sim_receipts.js` | Receipts as evidence; admitted laws |
| `source/src/learning.js` | Gilligan-admitted kind and property rules |
| `source/src/sandbox.js`, `dream_branch.js` | Tainted imagination; questions may leave |
| `source/src/neo.js`, `app_curators.js` | Gap scheduling while the page is open |
| `source/src/sb_sync.js` | The only Supabase client; never part of reasoning |

The feature registry is [`source/data/feature_registry.json`](source/data/feature_registry.json): 402 claims at 4.9.297. Of those, 112 are Implemented, 206 Partial, 47 Out of scope or parked, 28 Not feasible on phone, and 9 Missing. System Status shows a claim as proved when the suites linked to it passed in the verification run that built the page.

## The Ask pipeline

One path runs from the question to a spoken reply. A stage that does not apply is recorded as skipped. An answer is not spoken by skipping Derive. The wiring list is [`docs/PIPELINE.md`](docs/PIPELINE.md).

1. **Parse.** `source/src/qframe.js` `compile` reads the utterance as a kāraka frame, or as a speech-act frame from `source/src/speech_acts.js`. Roles include kartṛ, karma, karaṇa, sampradāna, apādāna, adhikaraṇa, and kāla. An imperative is the same clause with the addressee as kartṛ.
2. **Recall and world model.** `memory_recaller.py` and `resonance_recall.py` rank memory. The phone's clauses ride on the rows. `world_model_v1.py` observes and derives: frames unify, chains run, polarity is kept, and recalled facts stay premises.
3. **Derive.** Symbolic math runs in `computed_math.py` when the frame is an operation. A simulator receipt is evidence on `memory.simulation`. An admitted mechanism answers first when the question sits inside its tested range. A learned kind-property rule may speak as `WM-INDUCED`, with its supporting instances as premises.
4. **Gate.** `rmc_core.py` `admit_gate` uses the fixed floors in `mobile_config.py` and `kmath.js`. Calibration may propose a stricter floor. It does not change these numbers, and it is not applied.

| Floor | Value | Effect |
|---|---|---|
| C_min | 0.87 | Coherence required to speak |
| Echo to speak | 0.85 | Structural reparse against the question |
| Echo to write lasting memory | 0.97 | Write gate, with negation, certainty, and condition classes |
| Drift admit | 0.35 | The only band in which memory may be written |
| Hard stop | 0.80 inclusive | Sealed, unless χ re-routes |

5. **Outward compile.** A spoken derive is realized atom by atom. `source/src/rmc_core.js` `outwardCompile` and `grammar.js` produce the sentence. Echo parses that sentence again. A mismatch blocks the reply.
6. **Learn.** After recall, `source/src/learning.js` `settle` runs. Gilligan validates a clean proposal and the same pass admits it into the learned-rule store. Derive and Parse only read that store.
7. **Idle.** Mirror `closeLoop` reads verified receipts and the calibration report. Its suggestion stays `needs_approval`. It does not write code or a gate.

A held question has parse, recall, derive, and gate, and no compile. The card says Athena gap. It does not repeat a stored sentence.

The Ask card shows the path label:

| Path | When it is set |
|---|---|
| `recalled` | The surviving claim is a recalled fact (`WM-RECALL`) |
| `computed` | A checked math result was spoken |
| `simulated` | A simulator receipt was evidence for the spoken turn |
| `derived` | Derive chained or applied a rule, a learned rule, or a mechanism |
| `creative` | An expressive act composed a labelled creative reply |
| `ask` | A missing measured slot is asked back, for example a depth or a density |
| `held` | Nothing was spoken; the card is the trace |

The card also shows C, Echo, drift, Derive status, and, when a reply is held with a gap, `Athena gap`.

## Language

The Language Core is a bidirectional compiler. Inward it tokenizes, tags, derives each reading, assigns kāraka roles, and keeps scope. Outward the same roles become a sentence, with agreement, tense, aspect, negation, and lists. Every choice is a recorded rule.

Closed-class words live in `grammar.js`. Open-class words come from the lexicon: a seed in `source/src/lexicon.js`, and Princeton WordNet 3.0 loaded lazily. The licence is `source/data/WORDNET_LICENSE.txt`. Meaning ids use Open English WordNet 2025 plus edition (CC BY 4.0). Wikidata QIDs are links only.

What the compiler handles includes stored-relation questions, role questions, pronouns with one fitting antecedent, lists, year order, cause walks, conservation and rates, Suppose branches, rule proposals, and math in `algebra.js` and `calculus.js` (exact rationals, polynomials, linear systems, polynomial derivatives and integrals, unit conversion). Degree above 4 is refused. A missing conversion or a mixed dimension yields no number.

Five household pathways use a controlled concept and a predicate-role frame: misplaced keys, a bandaged wound, a preheated oven, an unplugged kettle, and marinated tofu. Recognizing the frame does not run the action.

Speech-act replies such as a greeting are realized from `speech_acts.json`. They are fixed system forms. The shipped clause list for this behavior is [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md). Forge reads those sentences as clauses. It does not quote the page.

Phase, frequency, geometry, and resonance packets from the 4.9.197–4.9.204 line remain in the tree and on the Ask screen as labelled proposal cards. They do not replace the admit gate. Φ1–Φ9 is not proven cognition.

## Agents and roles

Three named roles share the learning loop. None of them calls a model.

**Athena** fills gaps and gathers research. A held Ask is noted as a gap. Athena queries enabled open sources, property handbooks, and, when a fact gives a body the solvers can measure, a simulation. A creative prompt gathers before it composes. A clause is admitted into world facts only when two independent publishers agree, the clause is readable, drift is clean, and the scale check passes. A single publisher can still be imagery. It is marked single-source and is not a fact.

**Gilligan** validates. On the learning loop he checks a proposed kind-property rule against current facts and the refuted ledger. A clean proposal is admitted in that same pass. He also checks mechanism candidates against held-out receipts and edge probes. ChristPing, when it runs, is Gilligan-only. Ask does not start it.

**Neo** schedules Athena's gap queue (`source/src/neo.js`). He does not spawn helpers and he does not write. One tick runs at most every 15 seconds while the page is open and visible. Ask pauses the tick. A repeated question is deduped. A gap that is not ready waits out its backoff.

On the phone, Athena and Gilligan run as curators while the page is open (`source/src/app_curators.js`). The Custody tab monitors that work. Status copy names Gilligan as the cold curator and Neo as the scheduler of Athena's gap queue. An optional Home PC can plan the same gap queue on an interval. It does not widen Neo's duty.

## On-device simulators

A what-if or a measured question is compiled into `FORGE-SIM-PROBLEM/v1`. The plan names the family, the solver, and where it runs. Nothing in a problem is an answer. A finished run is sealed as `FORGE-SIM-RECEIPT/v1`. Python classifies the measurements. The grammar realizes the effect sentence.

| Solver | Engine | Where it runs |
|---|---|---|
| `mujoco_wasm` | MuJoCo 3.17.0 WASM | Phone, rigid push and drop |
| `sympy_pyodide` | SymPy in Pyodide 0.27.7 | Phone, projectiles and kinematics |
| `chemistry_ondevice` | SymPy nullspace | Phone, reaction balance |
| `chemistry_kinetics` | SciPy `solve_ivp` | Phone; a missing SciPy still seals the closed form `c0 exp(-kt)` |
| `rdkit_wasm` | RDKit 2026.9.2 WASM | Phone, molecules |
| `biology_ondevice` | Biopython | Phone, sequences |
| `biology_kinetics` | SciPy Michaelis–Menten | Phone, well-mixed enzyme rates |
| `astronomy_ondevice` | Astropy constants | Phone, orbits |
| `quantum_ondevice` | SciPy `linalg.expm` | Phone, one qubit |
| `circuits_wasm` | ngspice via eecircuit-engine 1.9.0 | Phone, circuits |
| `buoyancy_ondevice` | Archimedes on device | Phone, float or sink |
| `thermal_ondevice` | `Q = m c ΔT` and phase | Phone, heat |
| `openfoam_cfd` | OpenFOAM | Home PC |
| `pyscf_abinitio` | PySCF Hartree–Fock / DFT | Home PC |

WASM engines load in the page worker and are pinned by hash. Pyodide packages load in the engine worker from a SHA-256 lock. After the first use they are cached for offline work. The portable single-file build runs the Pyodide families. The WASM families need the installed site.

Heavy CFD and Hartree–Fock stay on the optional Home PC slot (`source/server/home_pc/`). Custody holds the address, with Test Connection. The phone page can reach `https://` or `http://localhost` on the same device. When the slot is unset or unreachable, the question holds with `home_pc_required`. Spatial reaction-diffusion is a future Home PC slot. The phone runs well-mixed kinetics only. Installer wheels such as OpenMM or NEURON are optional on that machine and are not Ask solvers.

A simulator receipt is evidence for the turn. It is not a fact and not a publisher. `may_store_as_fact` is false.

## Sources and admission

Athena fans out across open references. The creative gather set in `athena_open.py` is Wikidata, Wikipedia, Wiktionary, DBpedia, GBIF, Encyclopedia of Life, PubChem, and OpenStax. Trusted-source fetchers also read NASA, NLM MeSH, PubChem, NIST CODATA, the World Bank, GeoNames, the BIPM SI Brochure, ChEBI, and Open English WordNet. In that trusted set, Wikidata is a cross-check and is not counted as a publisher. The CIA World Factbook fetcher is disabled. The IUPAC Gold Book fetcher is disabled. The registries are `athena_sources_222.json` and `athena_sources_223.json`.

Admission rules that the code enforces:

- Two independent publishers are required before a gathered clause is a world fact.
- Wikipedia, Wikidata, DBpedia, and Wiktionary are one Wikimedia lineage and low-trust. They count toward admission only beside a publisher outside that lineage.
- NASA's hosts count as one publisher. NLM MeSH and PubChem count as one publisher.
- Property fills block Wikipedia and Wikidata hosts. Density still needs agreeing figures.
- A Wikipedia-class excerpt on Ask is quarantined evidence. It is not a premise.
- A simulator result is evidence. It is never a publisher.
- When class densities disagree, the figures stay an interval. The buoyancy outcome is spoken only when that interval sits entirely above or below the fluid. A crossing asks for the kind.

A missing density may be derived as mass divided by a volume the geometry solver already computes, when mass and dimensions come from agreeing lineages. The steps stay on the trace. The result is derived evidence.

## World model

The world model keeps facts, evidence, hypotheses, and mechanisms apart. Presence is not truth.

**Durable sealed receipts.** `source/src/sim_receipts.js` keeps a structured record: the scene, quantities and units, the outcome, and the mechanism atoms the solver spoke. Reloading the page reads the same records back. The store holds at most 200 receipts. Nothing here writes a world fact or a gate.

**Mechanism search.** `source/src/mechanisms.js` reads a regularity off those receipts. The search tries products and ratios of the scene's own quantities, including dimensionless Buckingham groups from the units. Gilligan checks held-out receipts and probes beside the threshold. A continuous output is fit as a scale times a product, a square root, or an exponential, and is admitted only when train and held-out relative error are within 0.02.

Laws the current build has admitted from receipts, as evidence and not as facts:

| Law | Form | Notes |
|---|---|---|
| Tip | `(fraction × height × μ) / radius`, threshold 1.000 | Twenty new scenes agreed on 19 |
| Buoyancy | `rho_body / rho_fluid` | Admitted from buoyancy receipts |
| Series current | `V / R` | Admitted quantitative law; Derive uses it on a circuit with no scene |
| Orbital speed | `sqrt(GM / r)` | Continuous fit |
| First-order decay | `c0 exp(-k t)` | Closed form seals even without SciPy |

A thermal candidate `target_c / boil_c` fit the sample and was refuted by probes. It is not admitted. Orbit, reaction chemistry, and some kinetics grids had one outcome, so no threshold law was taken from them.

**Mechanism-first Derive.** Inside the tested range, Derive applies the admitted law and seals the turn as a learned mechanism. The card can say derived via learned mechanism. Outside that range the simulator runs. A receipt that still agrees widens the range. A receipt that disagrees archives the law.

**Counterfactuals.** A follow-up records abduction, the intervention, and the mechanism's prediction. The spoken reason is whether the group exceeds the threshold, or what the quantitative law predicts. Out of range, the simulator runs.

Remembered facts, `starter_pack`, `import_pack`, `confirmed_shared`, and hosted anchors remain separate provenances. Shared knowledge is the hosted read for every install. A successful remember can publish a world snapshot. Suppose, a conservation step, and a creative turn leave the committed head unchanged. Presence is not truth.

## Learned rules

`source/src/learning.js` induces a kind-property rule when at least three supporting clauses agree. Gilligan validates the proposal against current facts and the refuted ledger. A clean proposal is admitted in that same pass into a local store (`class` learned, not a hosted fact). Derive reads only admitted rows and speaks `WM-INDUCED`.

A later counterexample or ledger hit sets `valid_to` and archives the row. The next answer that depended on it is not spoken. Reloading the page reads the admitted store back. After a retraction, the archive is what comes back.

A failed parse plus a later correction can become a frame proposal. A held-out replay that matches admits the pattern. `qframe.js` uses that pattern only while it is admitted.

These linguistic rules are distinct from mechanism laws. Both are evidence. Neither is a publisher fact. Neither changes a gate.

## Sealed sandbox and dream state

Imagination stays inside a sealed sandbox (`source/src/sandbox.js`). Every atom made there carries the taint `sandbox`. The write barrier refuses that atom at memory, world facts, admitted rules, admitted manifests, and mechanisms. Leak tests cover those paths.

Idle search (`source/src/dream_branch.js`) varies an admitted law inside its tested range and one step past the edge. `evolve.js`, `ede.js`, and the RMC evolutionary explorer score the same branches. The best branch is kept. It is not a fact. In the browser the Python explorer can defer; the idle path still scores the branches it has.

The one-way door is questions only. The kept branch leaves idle as `dream_hypothesis` questions on Athena's gap queue, at most four, naming a variable of the mechanism that produced the branch. A later tick may resolve a question with a simulator. The tainted atom itself does not leave. Suites check that memory, admitted facts, and mechanisms stay closed to sandbox atoms.

Older dream quarantine still applies: a bare Suppose or imagine with no question attached stays out of memory and out of the world head.

## Creative mode

Parse sets `compose`, `narrate`, `describe`, or `prefer` from the verb and the object. A creative prompt gathers Athena sources, scores sandbox scene branches, and narrates grounded sentences with the grammar. When a density or a scene can be grounded, the story can run the matching simulator and say the consequence. A wading verb keeps the body on the bottom. After the first mention the topic is a pronoun. A causal connective is used only with a real mechanism atom.

The Ask card labels the reply **imagined**. `stored` is false. The creative text is not written to memory, world facts, or mechanisms. A gathered clause that two publishers already agreed can still be a world fact. The story itself is not.

"What happens next?" is a continuation. It keeps the last story topic and adds a new consequence. A factual question that happens to touch the search stays on the real path. The imagined branch is not spoken as fact.

This path is partial. Held-out creative traces live beside the standing set and are not part of the 48-question count. [`docs/CREATIVE_MODE.md`](docs/CREATIVE_MODE.md) records the earlier tree and the 4.9.260–4.9.266 additions. Later story, gather, and continuation behavior is in `source/CONFLICTS.md` for 4.9.287–4.9.297.

The older Ideas card is still present. "Invent a hypothesis" and "compose that idea" remain proposal speech. A composed idea can be spoken as a short paragraph. A Suppose story stays a speculative counterfactual. A tap may commit an idea record when drift is at or under 0.35. That commit does not write lasting memory, the world head, or confirmed knowledge.

## Memory, vault, and the app

Tabs: Ask, Custody, Memory, Ideas, Audit, Vault, Tools, Dry-Run, Library, and Status.

A plain statement may be kept as a working fact for the conversation. Lasting memory requires an explicit remember, the projectable band, a passed write-gate Echo of at least 0.97, and permission for `memory.write`. Research results, simulator receipts, learned rules, mechanisms, and imagined stories do not silently become confirmed memory.

A contradiction asks rather than overwriting. "Instead" or "actually" replaces the row. Forget moves the row to cold storage. Hard delete is unavailable. Cold storage here is a software tier.

When a turn is ambiguous, the conversation and Audit show `clarification-required`. The receipt lists every route that was not selected. Audit keeps Language corpus, Evidence, Memory, Trace/receipt, and Authority records apart, and each label says presence ≠ truth. The meaning manifest is reconstructed Doc 2. The Drive file was not recovered. Pattern Reflection is a separate layer from Gilligan. Verify packet checks a pasted packet offline. A requirement packet records the linked tests. A passing behavior run does not override a failed gate. A failure receipt is one of echo fail, language unexpressible, gate refusal, quarantine, or χ re-route.

The Identity Vault is a local encrypted store (`source/src/privacy.js`). Passwords, keys, card numbers, and the other sensitive shapes are replaced with the word "sealed" before reasoning. When a remember of such a value is allowed and the vault is unlocked, the value is encrypted on the device with AES-GCM. A locked vault drops the value. Backup is one portable file. A lost passphrase cannot be recovered.

Custody shows Athena and Gilligan, the Home PC setting, and the hosted knowledge count. Audit exports a turn packet and can verify a pasted packet offline. Tools is the declared Tool Bench. Each tool manifest sets `uses_model` false. Dry-Run runs the pipeline on an isolated copy of the stores, then discards that copy. Library holds packs and documents. Status shows the build manifest.

Rendered forms sit in `forge-rmc-output-envelope/v1`. Text, speech, memory, and the non-executing API action are implemented. JSON, the code forms, and the dashboard are partial. Glyph, field, and tone are prototypes: a coherence picture and a trace sonification. Harmonic Conductor Studio is a separate application. Forge Mobile does not emit `.hfield`.

## Supabase verified-fact store

`source/src/sb_sync.js` is the only module that talks to Supabase. The reasoning core never imports it. Answers are the same signed in or signed out.

The project URL and the publishable key in that file are public client material, by design, for GitHub Pages. Protection is Row Level Security and Edge Functions. The repository does not ship a service-role key or a secret writer token. Suites assert that.

Anonymous readers can fetch public `kb.anchors` and admitted `kb.contributions`. Direct client insert on contributions is revoked. A hosted write goes through the `memory-writer` Edge Function with a signed-in session and a registered device. Ask itself does not auto-write. With no session, a remember stays on the phone or pending.

Sign-in is a magic link plus device public-key registration. The account schema lives under `supabase/`.

## Verification

The publish gate is the targeted list in [`source/verify/targeted.json`](source/verify/targeted.json), release 4.9.297. GitHub Pages runs `sh source/tools/publish.sh`, which prepares the clone, runs `node source/verify/targeted.js`, builds, and checks the artifact. The live 4.9.297 record reports 1021 passed of 1021.

From the repository root, after `sh source/tools/prepare_clone.sh`:

```
node source/verify/targeted.js
node source/verify/run.js
node source/verify/novel_heldout/run.js
```

`run.js` is the full suite. A check with no authoritative reference is `NOT_RUN` and is never counted as passed. Held-out and mutation stay named outside the targeted total.

Held-out methodology is [`docs/HELD_OUT.md`](docs/HELD_OUT.md). `source/verify/novel_heldout/set.js` is the standing single-engine set of 48 questions. `composites.js` is the standing composite set of 22. Product code does not import them. The snapshots are not goldens.

| Set | Spoke | Held | n |
|---|---:|---:|---:|
| Standing single, 4.9.297 | 38 | 10 | 48 |
| Standing composite, 4.9.297 | 16 | 6 | 22 |

The remaining standing holds named in that document are missing depth or shape, cork density, a counterfactual with no prior scene, unknown names, and self-age. A fresh live set for a release is asked in Chrome against the deployed page. It is not committed, and it is not the standing file.

CI (`.github/workflows/test.yml`) runs the named suites, then the targeted gate, on pull requests and on `main`. Pages deploys only from `main` after `publish.sh`. After a local build of the same commit, `node source/tools/verify_live.js https://bogaertn.github.io/forge-mobile/` compares the live manifest with `_release/site`.

## Privacy and egress

Ask, Derive, gates, and memory run on the device. The Content Security Policy defaults to `'self'`. Referrer is `no-referrer`. Forms are disabled.

What can leave the phone, and only when that path is used:

- GitHub Pages, for the app, packs, and the service worker.
- `cdn.jsdelivr.net`, for the pinned Pyodide runtime, then cached.
- Supabase, for optional sign-in, public anchor and contribution reads, public sense and wheel packs, and an optional signed writer.
- Open reference HTTPS APIs that Athena and the archives list, including Wikimedia as a low-trust pointer.
- An optional Home PC or local helper at `https://` or localhost, for heavy solvers.

Research capture omits credentials, sends no referrer, and adds no custom headers. A user-built tool runs in a worker with no network, no page, and no storage. The vault stays on the device. A live lookup remains evidence.

## Boundaries

The reasoning core makes no language-model call, uses no embeddings, and runs no learned classifier.

Sale, transfer, payment, and token payouts are unavailable. Contribution counts are recognition. They are not currency. The economy switch defaults to off.

ProtoForge execution is unavailable here. A plan remains a proposal. A 3-D scene preview on the phone is labelled a preview. Genesis Node, a tool marketplace, and Harmonic Conductor Studio sit outside this app. An optional paired home node (`source/tools/forge_node.py`) is a helper.

Calibration records a later confirm or refutation. It does not change the admit floors.

The older kernel modules (`kernel.js`, `reason.js`, Tool Bench, containment, drift archive) remain in the tree and still serve memory, Audit, Tools, and Dry-Run. Live Ask answers from `rmc_core`.

## Roadmap

The approved path from this build, in order:

1. Richer stories, still labelled imagined and still unstored.
2. Fill the remaining held-out gaps: missing depth or shape, cork density, a counterfactual with no prior scene, unknown names, and self-age.
3. Time and persistent scene memory, so a later turn can resume a measured scene.
4. Prediction on checkable physics, spoken with uncertainty ranges.
5. A calibration loop that can apply a measured floor change only after that loop is built and approved. Today calibration proposes and does not apply.
6. Real-world and business prediction with statistical solvers, logistic regression and propensity matching chosen by the question's estimand. Those forecasts are hypothesis ranges. Money movement stays disabled.

## Further reading

The live product is 4.9.297. Per-release wiring notes stay in `docs/` and in [`source/CONFLICTS.md`](source/CONFLICTS.md). Those notes record how each layer landed. They are not a second description of the current Ask path.

Foundations of the RMC engine are in [`docs/ENGINE_182.md`](docs/ENGINE_182.md) (4.9.182). Wiring notes: 4.9.179 Forge2 [`docs/WIRING_179.md`](docs/WIRING_179.md); 4.9.180 [`docs/WIRING_180.md`](docs/WIRING_180.md); 4.9.181 [`docs/WIRING_181.md`](docs/WIRING_181.md); 4.9.183 [`docs/WIRING_183.md`](docs/WIRING_183.md); 4.9.184 [`docs/WIRING_184.md`](docs/WIRING_184.md); 4.9.185 [`docs/WIRING_185.md`](docs/WIRING_185.md); 4.9.186 [`docs/WIRING_186.md`](docs/WIRING_186.md); 4.9.187 [`docs/WIRING_187.md`](docs/WIRING_187.md); 4.9.188 [`docs/WIRING_188.md`](docs/WIRING_188.md); 4.9.189 [`docs/WIRING_189.md`](docs/WIRING_189.md); 4.9.190 [`docs/WIRING_190.md`](docs/WIRING_190.md); 4.9.191 [`docs/WIRING_191.md`](docs/WIRING_191.md); 4.9.193 [`docs/WIRING_193.md`](docs/WIRING_193.md); 4.9.194 [`docs/WIRING_194.md`](docs/WIRING_194.md); 4.9.195 [`docs/WIRING_195.md`](docs/WIRING_195.md); 4.9.196 [`docs/WIRING_196.md`](docs/WIRING_196.md); 4.9.197 [`docs/WIRING_197.md`](docs/WIRING_197.md); 4.9.198 [`docs/WIRING_198.md`](docs/WIRING_198.md); 4.9.199 [`docs/WIRING_199.md`](docs/WIRING_199.md); 4.9.200 [`docs/WIRING_200.md`](docs/WIRING_200.md); 4.9.201 [`docs/WIRING_201.md`](docs/WIRING_201.md). Frequency notes for 4.9.202, 4.9.203, and 4.9.204 sit beside them.

The 4.9.111 turn packet and failure receipt, the 4.9.112 clarification-required receipt, the 4.9.113 Language corpus labels, the 4.9.114 reconstructed Doc 2 manifest, the 4.9.115 Verify packet control, the 4.9.116 household frames, the 4.9.117 requirement packet, the 4.9.118 math-honesty research notes, and the 4.9.119 software-tier cold storage remain part of Audit. Creative proposals stay hypotheses or speculative branches: 4.9.120 invent, 4.9.121 compose a paragraph, 4.9.122 Suppose as a counterfactual simulation, 4.9.123 a developed paragraph. Starter and import packs landed in 4.9.124 and 4.9.125. The Ask shell polish is 4.9.126. Shared knowledge packs are 4.9.162, 4.9.164, 4.9.165, and 4.9.168. The idle mesh notes are 4.9.170, 4.9.171, 4.9.172, and 4.9.173. They still use `dream_idle`, `admitEnabled`, `maySpawn`, `pack_append`, and the answering pause. ChristPing stays Gilligan-only. The learning pipeline is 4.9.174. The write key is 4.9.175. Held admit is 4.9.176. Hosted recall is 4.9.177. The Gilligan Codex and Pattern Reflection note is 4.9.178.

## License

Copyright (c) 2026 Nic Bogaert / Ai.Web. All Rights Reserved.

See [`LICENSE`](LICENSE). Viewing this repository, and using the hosted progressive web app for personal non-commercial evaluation, is permitted. No other license is granted without prior written permission.

Third-party open-source files and public-domain or CC BY reference data under `vendor/` and `data/` remain under their original licenses.
