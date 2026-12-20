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
