# PR #6 — Geometry-first UXML/RVM workreport

## Identity and scope
Repository: reallakshman19/3DM; PR: https://github.com/reallakshman19/3DM/pull/6; base 5a2792f8989855bedb505940c13314ff72338bd0; tested production candidate ad68cb549d784c1f7de61ba65a4db0bdd053074f. Branch codex/geometry-first-uxml-rvm. Workstream GEO-01–05, Basic Coding Hygiene approved. Initial PR_PENDING report preceded implementation; renamed after PR assignment. Owner declined IR onboarding; draft, unmerged and no deployment.

## Implementation
Common authoritative geometry contract; binary code-11 facet writer/readback, native analytic writer integration, geometry-kind compiler, direct workbench worker/CLI, decoded wireframe preview, warning ledger, legacy route retained. Navis legacy test expectation corrected to accept facet code 11 and still reject unsupported mesh/torus/frustum aliases.

## Engineering validation
Real WT01 repo UXML 36 components, 69 source anchors preserved, 71 output/legacy anchors; 17 emitted, 19 unresolved explicitly (11 supports, 4 elbows, 2 flanges, 1 reducer, 1 valve). RVM 1,282,760 bytes, 15,984 facets; separate Python reader max world deviation 0.0003845 mm, real hollow pipe analytic volume error 0.07137%, mesh serialization max relative volume error 1.19e-7. 20 constructed conformance bodies, 5 critical + 2 general groups passed; native old-file omission detected, rename invariance, transform/rebase, mixed validity, degenerate topology, role/profile, edit parity. CLI PRIM payloads and ATT identical. String/blob UXML semantic parity; legacy source untouched. 3 earlier repository-generated RVM reads (not external native viewer reference). BM_CII 40-element inventory only. Nine process scale runs (10k/50k/100k ×3), all occurrence readbacks; compile p50 0.612/2.450/4.109s; max RSS ~1003 MiB. Browser replay NOT_RUN due Chromium absent; native Navisworks NOT_RUN. First 3DM CI 253/254, stale facet unsupported assertion, corrected locally 6/6. GLB full CI pending at report. Original 27 candidate code/test blobs matched local exact bytes; correction is test-only.

## Status
PARTIAL (GEO-01–05). Direct parameter/mesh authoring is not BREP/CSG; qualified code-4 torus, external envelope profile, source advanced geometry, actual browser and native viewer, 5 model end-to-end and 30 paired timing objectives remain open. No guessed shapes. No merge.

## Evidence and roadmap
- https://drive.google.com/file/d/1h4vOiCMThT7TNp2HaYbVTqAgThHPYwp1/view
- https://docs.google.com/document/d/1Xb8KYcsg_gi4hHWTl6xQLNUKzT6kAA9j/edit
- https://docs.google.com/spreadsheets/d/1bOvI4ePx7P_4yBbsH6y482hrM2IVo8BXAcRxlopXEl0/edit#gid=251224
- GEO-06 authoritative source geometry, GEO-07 kernel operations and native references, GEO-08 actual browser settings, GEO-09 scale, GEO-10 full fidelity. Next priority: source geometry authority over family recipes.

## GEO-06–10 development delta — 2026-12-20 Asia/Muscat
- Static browser-only architecture retained; no new server/backend or paid API. Both PRs remain draft; no deployment or merge. Independent review not commissioned (owner declined).
- GEO-06: real WT01_C2 native model 17 -> 22 of 36 occurrences resolved (4 elbows + 1 reducer); 14 explicit no-body (missing authority). Six actual native UXML fixtures: 26/26 eligible RVM bodies, 67 explicitly without geometry, stable IDs and source anchors unchanged. Tangent recovery is explicit opt-in with configurable match tolerance.
- GEO-07: generic GLB, arbitrary explicit polygon extrusion with holes, placed-section sweeps, torus segments and faceted analytics; 20 volume witnesses, max relative error 0.143%; five critical and two general kernel falsifiers. Actual RHBG and BM CII GLB sources 283 and 372 occurrences imported, respectively, without catalogue classification. Native torus code 4 and general Boolean/BREP operations not qualified; no guessed geometry.
- GEO-08: static geometry authoring workbench, configurable output profile and tessellation, worker progress and cancellation, preview budget; actual browser journeys added to existing CI. Local Chromium unavailable; CI browser outcome must be confirmed separately.
- GEO-09: 30 baseline/candidate pairs (10k, 50k, 100k repeated source cylinder occurrence stress tests), PRIM and ATT hashes match every pair. Median compiler time 428 -> 371 ms (13.2%), 2265 -> 1793 ms (20.8%), 4569 -> 3452 ms (24.4%). Not an industrial large-model benchmark; stop further small-scale optimization under 20% improvement.
- GEO-10: 3 positive native UXML chains and 2 distinct direct GLB positive exports; 3 other actual native UXML sources topology-only. Five complete native UXML exchanges and three independent AVEVA native RVM viewer references remain outstanding. No external viewer or independent engineering review claimed.
- Evidence: https://drive.google.com/drive/folders/1Q_HAhRJo0Hvz9ibtXyuAK5YqgKlpIK0v ; live checkpoint and evidence receipt: https://docs.google.com/spreadsheets/d/1bOvI4ePx7P_4yBbsH6y482hrM2IVo8BXAcRxlopXEl0/edit#gid=251224

- First GEO-06–10 CI: 256/256 suites and static build passed; Pages publish skipped. Browser provisioning failed on ubuntu26.04-x64 (Playwright did not support that runner). Pin test job to ubuntu-24.04 and retry actual Chromium; no production code or deployment change.

- Chromium on pinned Ubuntu 24.04: 11 actual app journeys passed (including 372-body original BM CII GLB → RVM/ATT); mobile 390 px viewport failed overflow assertion, leaving cancel and reopen unexecuted. Correct wide unbroken written bounds/summary and mobile grid minimum, retain overflow diagnostics, retry. 256/256 suites + build passed; first screenshot and partial browser receipts retained in Actions artifact 17348248259.

## GEO-11–15 — continuing development (2026-12-20)
Plan: recover only source-authoritative bodies, introduce owner-authored generic assemblies and material Boolean operations, replay real native models and independent RVM input, verify cross-app browser and identity/ATT evidence. No server, default changes, IR, merge or deployment. Missing engineering dimensions remain unresolved; evidence and index maintained.

- GEO-11/12/13: native source resolution rises to 28/93 across six original UXML fixtures. Unmodified independent cdyk/rvmparser at 0121659 reads Huldra native binary 2,757 primitives and 28/28 produced model primitives. 20 binary analytic/faceted witnesses including 4 explicit experimental code-4 records: max relative volume 0.0580%; axis-aligned bounds agree for these witnesses. Code 4 remains experimental; no AVEVA viewer certification and no three native source references. Reused editor material-shell/BSP modules byte-identically; 21 independently dimensioned box overlap/disjoint/coincident/nested/rotated/large-origin cases, 6 critical/2 general controls, no invalid material result written in these cases. Direct physical authored mesh/sweep receives bounded material validation; Boolean operations run in existing cancellable worker, result and original operands separately identified. Settings explicitly available; no change to legacy pipeline.
- GEO-14/15: three positive original native-model transfers plus two explicitly authored model extensions, 32/32 eligible bodies, original IDs/anchors/raw attributes retained, ATT body digest parity. 65 source omissions remain unresolved. Cross-app actual Chromium test runs pinned editor candidate independently of deployment; results to be captured separately. Both PRs draft/unmerged.
- Curved development qualification: 12 additional operations on dimensioned nested/parallel/orthogonal cylinders: 11 numerical successes, maximum relative material error 0.4278%; equal-radius orthogonal difference contacts are deliberately unresolved (non-manifold touching shells), no result/proxy emitted. All 21 straight-boundary comparisons pass. Imported physical surfaces warn explicitly; optional configurable material validation checks closed imported bodies and retains invalid/unresolved input with ledger, without suppressing valid siblings. Automated suite includes the curved and invalid-import controls.
- Cross-app browser packaging correction: pinned exact editor static-worker candidate 75370e97d1b29e2838252e3d7b3e2d0e05519ee3; build its existing browser-shimmed worker before replay. First direct unbundled worker attempt retained in CI receipts. No Pages publication.

## GEO-16–20 continuation (20 Dec 2026 09:56 Muscat)
Owner approved draft development only. Reuse common geometry envelope and material kernel. Pin editor candidate; verify actual native imports, binary exports, UI, negative controls, and explicit source omission/failure receipts. No merge, publication, default change or IR.
- GEO-18: 20 oblique analytical/facet binary placements across 5 body types, maximum point placement error 0.000104 mm; max relative volume error 0.0580%; local bounds error < 0.000001 mm. Experimental code4 stays opt-in and excluded from production. Optional configurable float32 placement-roundoff warning with rebase comparison; bodies remain writable. No new independently produced external native RVM source established; prior Huldra reference retained.
- GEO-19: synchronized strict disjoint-boundary containment algorithm; 24 independent analytic volumes max 0.3921% error; five critical contact controls and two general area/empty-result checks. 30 timed baseline/candidate pairs; 10 baseline unresolved, median improvement 88.5% on comparable resolved pairs. All existing local material operations pass.
- GEO-20: exact editor candidate pinned in 3DM browser CI, six previously inventoried actual native source models and two authored extensions, plus source-attached explicit trial; actual browser rerun required. Existing three original positive chains, 65 omissions, no source recovery claimed. Local Chromium launcher has no underlying binary; GitHub Chromium workflow selected for actual browser replay. Both PRs draft/unmerged; no viewer qualification or IR claim.
- Exact first GEO-16–20 3DM head 5729bb9: 259/259 CI, static build, 14 workbench +16 cross-app Chromium journeys, zero page errors and verified artifact 17350723537. Actual editor downloads (desktop and mobile) compiled 8/8 new generic bodies; SP02 source joint namespace loss identified and editor corrected with actual failing-output test. New final pin includes explicit fit-to-assembly, strict source joint custody, 14/14 source-authoritative tee-branch native fixture, and extra Chromium replay of configurable placement warning/rebase. Final exact CI still requires confirmation. Ten original native documents locally yield 42/139 bodies; 97 warned, 4 positive original chains; 17 exchanges, 11 positive candidates, 61 written including duplicates and 13 explicit trial bodies. Independent C++ parser read every positive candidate and 40 comparison bodies. No additional external AVEVA-native producer claim.

## GEO-21–25 consolidated development (2026-12-20 10:48 Muscat)
Owner authorized completion of prototype in existing draft PRs. Preserve static client-side architecture, configurable settings and explicit unsupported/source-missing outcomes. Editor candidate a712ec41edf6ffed00f3d4955b466b5a3964fe17 pinned for actual browser.
- GEO-21: convert/edit by explicit source occurrence and geometry hash; source/local placement and role preserved, immutable revision history; select actual written geometry by projected RVM edges and containing CNTB identity, overlapping candidates exposed (no guessed identity). Undo/redo, tolerance, and worker import wired.
- GEO-22: every source occurrence has a distinct ordinal receipt, including missing or conflicting IDs. Refuse ambiguous geometry only, preserve untouched siblings and source metadata; explicit attachment or new UID required to author missing geometry. 16 named custody controls pass including 36 original legacy WT01 records, source attachment, changed digest, binary name tampering, and edit rollback; 97 prior omissions remain source-unresolved, not invented.
- GEO-23: decoded binary groups linked to actual written owner, not ledger order; 20 oblique analytic/facet comparisons locally pass. Independent C++ native reader replay and additional real-model identity receipt planned. No target AVEVA viewer certification or newly obtained native references claimed.
- GEO-24: explicit Boolean source occurrence/body selection, preserve operands as references even within the same source occurrence, retained bystanders, immutable edits. 24 analytical volume comparisons and 16 custody controls locally pass (see Drive evidence).
- GEO-25: both actual workbench and cross-app browser tests extended, including source ordinal and binary name checks across real original models, scoped UXML export, reset/undo/redo, selection, mobile. Final exact-head CI and real browser receipts pending. No IR commissioned, merge or publication.

- Candidate 83ea4d1: exact 260/260 tests and static build; 18/18 cross-app Chromium journeys with zero page errors. Actual workbench 25 assertions passed (including binary selection/edit/undo/redo and explicit Boolean input identity); next physical-only output expectation timed out after the earlier GLB import deliberately enabled reference export. The independently dimensioned union returns 1,600,000 mm³. Correct the test to explicitly exercise both physical+reference export (3 bodies) and physical-only export (1) before validating history. Keep the user-configured role behavior unchanged. Retain first browser ZIP and failing log. Pin newer editor 0f6c8c9 provenance correction. Actual local independent binary matrix and mesh vertex placement comparison passed 61 bodies across 11 positive exchanges, including 42 original bodies and 307,872 vertices; max world vertex deviation 0.000385 mm. 10 originals, 139 occurrences, 97 unresolved, four source-positive originals. 

## 2026-12-20 — GEO-IR-01 corrective development (owner-authorized)
Owner approval: corrective code and Basic Coding Hygiene; draft retained, no merge/deploy.
Preserve the sealed independent review separately. Reproduce source-authority and
exchange defects, correct targeted modules, replay actual originals and adversarial
falsifiers; distinguish developer verification from independent acceptance.

Corrective modules: deterministic reversible ATT key aliases (END/NEW grammar,
normalization collisions, separator/newline values); physical indexed-shell
orientation correction only for isolated negative exteriors with audit receipt;
distinguish no eligible geometry / not written / excluded role; local pinned
Manifold 3.3.2 standalone Apache-2.0 WASM runtime and explicitly selected hybrid
worker fallback (existing JavaScript selection unchanged).
Developer replay: all five positive original RVM+ATT files parsed by the
independent cdyk executable, 53/53 native group/source/body/hash identities
matched; binary source vertices max position deviation 0.0011461 mm, no
collapsed facets. Inverted witness native signed volume +480000.0684 mm^3.
Hybrid 24/24 analytic cases, including three former JS failures; edge/point
contact returns separate components, not a welded solid. Max volume discrepancy
0.000824 mm^3. Actual Chromium six hybrid operations, 6 undo checks, local
WASM HTTP 200 for both desktop and mobile; 10/10 actual WT01 cancel/reopen
journeys. Seven targeted test suites passed. 30 timing pairs on five originals
(not independently available 372-body GLB). No industrial viewer or extra
native reference qualification claimed; full exact-head CI/fresh IR pending.
No merge/deploy. Existing JS Boolean selection unchanged.

Post-commit CI reconciliation: initial 260/261 suites passed; one legacy
assertion expected the unsafe literal END_X_MM property. Updated that test to
require its exact reversible alias and explicitly reject END-prefixed attribute
lines. The previous native viewer defect makes keeping the old output incorrect.
Pinned cross-application CI checkout to the corrected exact Editor draft head.
Additional real-source BOOLEANS: 4 BM1 annular pipe source meshes × union,
difference, intersection = 12/12 vs analytic faceted-annulus/box calculation;
maximum relative volume discrepancy 0.0000289%; JS sufficient for these cases.

## 2026-12-20 — GEO-31–35 continuation
Owner authorized five corrective batches and actual-source Chromium validation;
PR6 must remain draft/unmerged. Prior remote tree be943b166caacf692ea0a0833e60a601c072c468.
Work: anchored exchange fidelity, native binary readback, optional geometry error
budget, direct edit interoperability and original-source replay. No default change,
no catalogue inference, no release. Independent re-review is separate.

GEO-32: independent cdyk binary parser accepted five positive original-source
exports including ATT; separate byte scanner checked 53 bodies, max recorded
vertex error 0.001146 mm. Independent parser-to-GLB and Blender actual import:
53/53 mesh objects, 94,992 triangles, maximum
aggregate bounding-box deviation 0.002221 mm. Native Huldra as-built reference
also imported through separate parser (2,185 mesh objects). Direct proprietary
AVEVA/Navisworks and two additional genuinely distinct native files not executed.
Tracked actual GLB: 372/372 occurrences, 129378 retained triangles, max independent
vertex discrepancy 0.000505 mm; Chromium desktop and mobile completed.
GEO-34: optional chord budget for analytic tessellation with fixed segment caps;
conservative two-parameter triangle interpolation bound, exact circular ring
sagitta, no retessellation of source meshes, explicit warning when tolerance
unverified or cap insufficient. 33/33 source/budget runs retained all eligible
bodies; 8 cap-limited cases warned, 108 independent formula cross-checks,
source GLB output after timestamp header identical across three budgets.
Converter pose-only edit preserves source asset hash/provenance; edited result
and undo/redo checked on actual source mesh. 14/14 precision/pose Chromium
journeys, 12 actual-source hollow Boolean and 12 role controls passed.
Prior defaults unchanged; 3DM workflow pins exact updated PR96 head befb8b19c14fa5be600515210ca822118a9c33cf.
Targeted geometry tests plus new regression pass; exact-head CI checked separately.
No new external service, no merge/deploy; fresh IR delta is separate.

Exact-head CI 37f743d: 262/262 suites and static build passed; the advisory
cross-app browser log stopped on the obsolete BM1 expected count (0) despite
actual publication of 11 source-authoritative pipes. Correct the fixture oracle
to 11, consistent with the actual preserved original and 20/20 local source
browser journeys. No production code or solver defaults changed in this
follow-up. Editor exact rebuilt-workbench browser file checks: 106/106 published
body/typed-anchor matches, 10/10 desktop/mobile downloads.

## 2026-12-20 — GEO-36–40 corrective continuation
Owner approved continued draft correction and actual original-model browser replay.
Baseline exact tree 174cf2674e19b35a9d2858dd38a20e2a31e64552.
Source evidence attachments must retain all source records and disclose provenance;
performance comparisons at matched precision, no invented dimensions, unchanged
defaults, no merge or deployment. Independent cold review is separately authored.

GEO-37: per-occurrence missing/contradictory/documented/authored evidence workflow
and same-owner explicit body attachment. Notes do not fabricate geometry; the
source record, anchors, ports and historical geometry remain intact. 20 actual
unresolved occurrence evidence records tested; 11 BM1 source-authoritative
body attachments tested (no new recovered original body), six negative
controls and 28/28 desktop/mobile browser checks.
GEO-38: allocation-free facet encoder preserves byte identity. 34/34 matched
actual-source/GLB payloads; cumulative encoder 3857.465 to 1696.787 ms
(56.013% lower, targeted encoder only, not full conversion). 33/33 matched
source/budget inventory; 8 caps warn; 30 unknown analytic bounds. Separate
tracked 372-body real GLB browser run: 372/372 at each viewport.
GEO-39: independent C++ RVM parser to GLB then Blender verified 53 bodies,
95k source triangles and max bbox difference 0.002221 mm. Direct separate
3DC browser worker found all 53 but decoded zero facets and matched zero
ATT owners; its 400 polygon cap and unsupported nested NEW/END ATT grammar
are receiver limitations. Not a native-viewer pass; do not alter reader or
degrade source. Actual original count unchanged: 53/139, 86 unresolved.
Public native reference Huldra structural read only; two additional
independent native reference files unavailable. No commercial viewer claim.
New targeted regression passed; full local suite sparse-checkout failures
retained and exact-head CI separate. CI pins exact editor head
6e3667c73f65ae849de5968f3a38cec7aeb93815. No merge/deployment.

## 2026-12-20 — GEO-41–45 corrective continuation
Owner approved next five tasks with actual source/browser validation; keep draft unmerged. Exact prior tree 6916de1ce06cd8781bd6d78b5cc4decc187a8cf6 (head 69e639fa8deedfa6b5306a63c6050a88851e650d). Scope: native strict parsing/receiver qualification, source evidence/discrepancies, matched browser performance with exact physical ground truth. Third repository receiver repair separately authorized. No default/deploy changes. Independent review cold first.

### GEO-41–45 corrective implementation, 2026-12-20
- Scan binary chunk extents/order, nesting, terminal and padding before readback. Finite payloads and known primitive lengths validated; reject truncated originals and corrupt count/coordinate mutations rather than accepting a partial prefix. Native Huldra zero padding requires explicit allowance. Existing native facet decoder handles multi-contour polygons without triangulating them.
- Structured occurrence evidence fields, observed raw value, source locator, optional documented proposed value and explicit unit; user assertion remains distinct from independently verified dimensions. Evidence draft resets on selecting a different source owner. Missing source does not generate an inferred body.
- External 3DC reader investigated separately (no third-repo modification without authorization); separately identified native-name/ATT and facet-decoding/rendering defects. Candidate remains draft and unmerged; cross-app CI pins editor candidate.
- Original-source and actual tracked GLB browser results, matched timing and native readback retained privately; no private original assets committed.
- Independent GEO45 delta: unsupported chunk IDs, inverted primitive bounds and wrong END body marker are rejected by strict readback. Foreign/ambiguous native port anchors are explicit source warnings in the coverage ledger; independently explicit geometry may still be written. Browser double-normalization of structured evidence fields corrected; Node test reporter compatibility updated, no solver-default changes.

## 2026-12-20 — GEO-46–50 corrective campaign
Owner authorized next five tasks (geometry creation/recovery highest priority, actual original source and browser replay, all three PRs remain draft/unmerged). Retain source and editable authority; no inferred missing dimensions, solver defaults, or deployment. Exact previous draft heads are recorded in GEO-41–45 return. Target classify every outstanding occurrence, source-qualified recovery / explicit authored geometry, duplicate raw/typed diagnostics, repeat import lifecycle, independent native contour and receiver checks, exact-head verification. Independent Stage 1 source-only assessment initiated before candidate review.

### GEO-46–50 corrective continuation — 2026-12-20
- Retained explicit raw-vs-typed contradictions from native source through compiler source coverage; raw and typed structured evidence remains inspectable; source recovery class and missing field list visible in workbench.
- Actual 10 source models: 139 occurrences, 55 native written physical bodies, 84 unresolved with distinct source recovery reasons. 20 duplicate mutations/20 original controls; authored Q1 section and WT two-flange orientation variants converted through live desktop/mobile workbench; original coverage unchanged.
- Converter regression suite 264/264 passed using actual pinned Three.js 0.160.0 browser dependency (explicit local distribution in sandbox, no fake renderer); draft unmerged. Independent final review to reconcile actual receiver and authoring evidence; no release.
- Independent first-freeze corrections: dual aliases derived.dimensions, installed gasket raw + override duplicates, canonical values and documented amendment status; explicit contradictory source authority propagated through UXML workbench, structured source coverage and ATT SOURCE_GEOMETRY_AUTHORITY (write usable typed geometry with warning, do not certify). Missing/self/nonreciprocal native port target warns, original records retained. All actual five independent conflict mutations, five untouched controls, three connection falsifiers passed; final 264/264 converter suites passed.
