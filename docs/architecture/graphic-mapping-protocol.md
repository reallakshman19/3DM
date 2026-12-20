# Graphic Mapping Protocol v1 (`GraphicMappingProtocol.v1`)

A basis-independent, renderer-agnostic specification for **Supports/Restraints** and **Piping Components** (`VALVE`, `FLANGE`, `REDUCER`, `TEE`, `OLET`, `ELBOW`, `PIPE`) targeting **2D SVG**, **Three.js / WebGL / GLB**, and **AVEVA RVM + ATT / Navisworks CAD** from a single Intermediate Representation (IR).

---

## 1. Architectural Layering

All platforms MUST follow this strict three-stage pipeline:

```text
Raw Engineering Source (UXML / InputXML / StagedJSON / ISONOTE / PCF)
        │
        ▼
  Stage 1: Semantic & Unit Normalizer (pure JSON, authoring basis, record-scoped)
        │
        ▼
  Stage 2: Geometric Symbol IR Solver (3D vectors in mm, basis-independent, NO DOM / NO THREE / NO RVM)
        │
        ├──▶ Stage 3A: SVG Adapter      (2D Plan / Elev / Iso / UI Badge projection + foreshortening fallback)
        ├──▶ Stage 3B: Three.js Adapter (scene scale, Mesh/Tube/Cone/Torus/Shape, raycast userData)
        └──▶ Stage 3C: RVM/CAD Adapter  (ONLY boundary allowed to apply Navis/RVM basis transform; code 2/4/7/8/9)
```

> **Boundary rule:** Per [coordinate-basis-policy.md](./coordinate-basis-policy.md), authoring coordinate basis remains untouched through Stage 1 and Stage 2. Axis swaps (`Y-up <-> Z-up`, `W -> -X`, `N -> +Y`, `Top -> +Z`) occur **only** at Stage 3C (`rvm-adapter.js`) or camera projection (`svg-adapter.js`).

---

## 2. Basis-Independent Pipe & Gravity Frame

Never hardcode world axis letters (`+Y`, `X`, `Z`) inside engineering symbol rules. Instead, inject explicit `worldUp` (unit vector opposing gravity, e.g., `[0,1,0]` in Three.js/glTF or `[0,0,1]` in CAD/UXML/RVM) and compute a pipe-local frame from `pipeTangent` ($\hat{t}$):

1. `isVertical = |dot(t, worldUp)| > 0.92`
2. If **non-vertical** (horizontal or sloped/skewed):
   - $\hat{l}_h = \text{normalize}(t \times \text{worldUp})$ — horizontal lateral perpendicular to both pipe and gravity.
   - $\hat{l}_v = \text{normalize}(\hat{l}_h \times t)$ — in-plane vertical normal aligned with `worldUp`.
3. If **vertical**:
   - $\{\hat{e}_1, \hat{e}_2\}$ — the orthonormal pair of horizontal basis axes orthogonal to `worldUp` (`X, Z` in Y-up; `X, Y` in Z-up).

---

## 3. Support & Restraint Mapping Rules (`SupportGraphicMappingProtocol.v1`)

### 3.1 Supported Families & Vector Rules

| Family | Direction(s) | Contact / Placement Rule | Special Requirements |
|---|---|---|---|
| **`REST`** | `1` arrow along `+worldUp` (`pointsTowardPipe = true`) | Bottom wall: `point - worldUp * (OD/2 + gap)` | Vertical upward support reaction. |
| **`HOLDDOWN`** | `2` opposed arrows along `±worldUp` (`pointsTowardPipe = true`) | Top & bottom walls: `point ± worldUp * (OD/2 + gap)` | Double vertical restraint pair. |
| **`GUIDE`** | **Non-vertical pipe:** `±l_h` pair.<br>**Vertical pipe:** `4` arrows along `±e_1, ±e_2`. | Lateral pipe walls: `point ± dir * (OD/2 + gap)` (`pointsTowardPipe = true`) | Smoothly handles skewed pipes via `t × worldUp`. |
| **`LINE_STOP`** / **`LIMIT_STOP`** (`LIM`) | `±t` axial pair unless explicit signed stop direction exists | **Engineering contact first:** centerline corner/tip touch (`gap = 0`), or clamped `10×gap` separation (`gap > 0`). | Unify `LINE STOP`, `LIMIT`, and `LIM`. Explicit sign emits 1 unilateral arrow with `bidirectional = false`. |
| **`ANCHOR`** | Axial `±t` pair + horizontal/lateral pairs + vertical pair (or all orthogonal pairs on vertical pipe) | Axial arrows use tip contact + axial lane; lateral/vertical use `OD/2 + gap`. | Combines multi-DOF restraint cues cleanly at anchor node. |
| **`SINGLE_AXIS` (no `+/-`)** | Preserves `axisLineDir` without assuming sign | Emits `warning_badge` (`!`) + dashed bidirectional axis cue along `axisLineDir` | **Does NOT guess `+`/`-`**. Sets `resolutionState = 'UNRESOLVED_SIGN'`, `popupRequired = true`. |
| **`SPRING_CAN`** | Non-vertical pipe: `-worldUp` (`below pipe`).<br>Vertical pipe: `+l_h` outboard coil + side bracket. | Offset outside `OD/2 + gap`; warning state if spring travel/rate incomplete. | Never places coil inside a vertical pipe centerline. Distinct from `SPRING_HANGER` (`+worldUp` above pipe). |
| **`UNKNOWN_RESTRAINT`** | Warning marker at `OD` clearance along `+worldUp` | Warning badge / cross cue | Sets `popupRequired = true`, `resolutionState = 'UNKNOWN'`. |

### 3.2 Record-Scoped Gap Policy

- Gap values are normalized strictly from the **current record** (`carryForward: false`, no same-node inheritance).
- Negative or non-positive sentinels (`-1`, `0`, empty, bare load like `28kN`) normalize to `gapMm = 0`.

### 3.3 Axial Contact, Bounded `10×gap`, and Post-Contact `OD×2/3` Resolver

Execute strictly in this order for every support record:

1. **Engineering Contact First:**
   - Radial families (`REST`, `HOLDDOWN`, `GUIDE`): tips touch `OD/2 + radialGapMm`.
   - Axial families (`LINE_STOP`, `LIMIT_STOP`, axial part of `ANCHOR`, axial signed `AXIS_RESTRAINT`): tips meet along centerline with `OD/2` radial offset disabled (`axialNoOdHalfRadialContact = true`).
   - If `gapMm > 0` on an axial restraint, separate opposing tips symmetrically (`±sep / 2`) using bounded visual separation:
     $$\text{visualGapSeparationMm} = \text{clamp}(10 \times \text{gapMm},\ 0.25 \times \text{OD},\ 2.0 \times \text{OD})$$
     *(Audit preserves both raw `10 × gapMm` and clamped `visualGapSeparationMm`.)*
2. **Classify Final Symbol Orientation:** Check whether final emitted symbol direction is parallel to pipe tangent (`|dot(arrowDir, t)| > 0.85`).
3. **Post-Contact `OD × 2/3` Visual Lane Resolver:**
   - Apply radial offset lane **only** to final pipe-parallel arrows:
     $$\text{laneDistMm} = \max\left(\text{OD} \times \frac{2}{3},\ \frac{\text{OD}}{2} + \text{arrowHeadRadiusMm} \times 1.2\right)$$
   - When multiple supports occupy the same node (`slotIndex > 0`), rotate unoccupied perpendicular slots around `t` so `REST` (`-worldUp`) and `LINE_STOP` never collide.

---

## 4. Piping Components (`VALVE`, `FLANGE`, `REDUCER`, `TEE`, `OLET`, `ELBOW`, `PIPE`)

### 4.1 Strict Inline Span Conservation

Inline components (`EP1 -> EP2` of length $L$) MUST partition $[0, L]$ continuously with zero gaps or overlapping centerline bodies so pipes and elbows mate cleanly.

### 4.2 3-Tier Dimension Precedence

1. `EXPLICIT`: Source physical geometry fields (`odMm`, `flangeOdMm`, `flangeThicknessMm`, `flangeMatingFace`, `flangeBoltCount`, `flangeBoltCircleMm`, `cpPointMm`, `valveHandwheelDiaMm`, `valveOverallHeightMm`, `smallOdMm`, `branchOdMm`, `bendRadiusMm`).
2. `CATALOGUE`: Rated dimensional table lookup (when provided).
3. `PROPORTIONAL_FALLBACK`: Clamped ratios from pipe `odMm` and face-to-face span $L$.

Every resolved component stamps `dimensionsAudit` recording the provenance tier per field.

### 4.3 Valve & Flange Canonical Orientation & Detail Tiers

- **Asymmetric `cpPoint`:** When present and strictly inside $(0, L)$, project `cpPoint` onto `EP1 -> EP2` to anchor valve chest/ball center and bonnet instead of assuming $L/2$.
- **Gravity-Projected Operator / Stem (`operatorDir`):**
  1. Use explicit `operatorDir` if authored;
  2. Otherwise project `worldUp` orthogonal to `dir`;
  3. On vertical runs (`|dot(dir, worldUp)| > 0.92`), fall back deterministically to the first horizontal axis perpendicular to `dir` (`lateralH`).
- **Detail Tiers (`detailTier`):**
  - `schematic_2d`: Canonical P&ID / piping iso symbol hints (`GATE` `▷◁ + ┬`, `GLOBE` `▷●◁`, `BALL`/`PLUG` `▷○◁ + lever`, `CHECK` `▷| + flowArrow`, `BUTTERFLY` `|●| + lever`, `CONTROL` `▷◁ + dome`; Single/Pair/Blind Flange bars `|` / `||`).
  - `compact_5p`: Strict inline contiguous silhouette (`<= 5` valve parts, `<= 2` flange parts), omitting bolts/stems/handwheels for lightweight Review exports.
  - `engineering_3d`: Full 3D body + raised-face + taper hubs + optional bolt circle + bonnet + stem + operator (`handwheel` / `lever` / `actuator` / `flowArrow`).

---

## 5. Cross-Platform Adapter Requirements

### 5.1 SVG Adapter (`svg-adapter.js`)
- Projects 3D IR via `plan_xy`, `elev_xz`, `elev_yz`, `iso_ne`/`nw`/`se`/`sw`, or arbitrary camera matrix.
- **Anti-Collapse Foreshortening:**
  - Arrows nearly parallel to view normal (`|dot(dir, viewForward)| > 0.88`) swap to standard piping bullseye circles (`⊙` toward viewer, `⊗` away from viewer).
  - Axial support lanes whose 3D offset collapses in view space (`projOffset < 0.35 * OD`) re-project orthogonally in 2D screen space (`perp2D(tangent2D)`) so axial symbols never land on top of pipe centerlines.
  - Vertical valves/flanges seen end-on (`|dot(dir, viewForward)| > 0.88`) render concentric flange/bolt rings plus a radially projecting stem/operator bar.
- Applies `minStrokePx` / `minSymbolPx` floors for legibility at arbitrary zoom or small UI badge `viewBox` sizes.

### 5.2 Three.js Adapter (`three-adapter.js`)
- Dependency-injected (`THREE` passed as argument; zero hardcoded `import 'three'` in core).
- Scales mm -> `sceneScale`, emits clean `Mesh`/`Group` hierarchies with raycast-safe `userData` (`family`, `popupRequired`, `resolutionState`, `dimensionsAudit`).

### 5.3 RVM / CAD Adapter (`rvm-adapter.js`)
- Applies optional `exportBasisTransform` strictly at export compilation.
- Maps all IR primitives strictly to writer-safe RVM primitives: `cylinder` (code 8), `snout` (code 7), `box` (code 2), `sphere` (code 9) — with `compact-bar` fallback option for legacy viewers that restrict code-7/code-1 cones.
- Emits standardized ATT metadata (`GAP_RECORD_SCOPED`, `GAP_CARRY_FORWARD`, `POPUP_REQUIRED`, `DIMENSION_BASIS`, `PROTOCOL_SCHEMA`).
