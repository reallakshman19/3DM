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
