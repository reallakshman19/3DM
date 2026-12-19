# Agent Instructions — Portable `GraphicMappingProtocol.v1` Kit

This package provides a **zero-dependency, cross-platform piping & support graphic mapping protocol** ready to drop into any **SVG**, **Three.js / WebGL / GLB**, or **RVM / ATT / CAD** application.

## 1. Included Package Contents

```text
AGENT_INSTRUCTIONS.md                                   <-- Start here
docs/
  architecture/
    graphic-mapping-protocol.md                         <-- Full formal protocol spec
    coordinate-basis-policy.md                          <-- Boundary rule: export transform only at CAD/RVM writer
  graphic-mapping-protocol/
    AGENT_INSTRUCTIONS.md
    SUPPORT_GRAPHIC_ADAPTER_BASIS.txt                   <-- Support/restraint geometric & vector basis
    VALVE_FLANGE_FITTING_ADAPTER_BASIS.txt              <-- Valve/flange/fitting span, operator & subtype basis
    SVG_THREE_RVM_PLATFORM_ADAPTERS_BASIS.txt           <-- SVG / Three.js / RVM projection & export basis
  SUPPORT_MAPPING.md                                    <-- Original 9-rule contract summary
  support-basis-conversion-contract.md                  <-- Active support basis policy (stagedJson/isonote/off)
src/
  graphic-mapping/
    index.js                                            <-- Unified ES module barrel
    math.js                                             <-- Pure 3D/2D vector math, worldUp pipe frame & transforms
    supports.js                                         <-- Support semantic + record-scoped gap + IR compiler
    components.js                                       <-- Piping component IR compiler + [0,L] continuity validator
    svg-adapter.js                                      <-- DOM-free SVG projector (foreshortening + 2D axial lane)
    three-adapter.js                                    <-- Dependency-injected Three.js mesh builder
    rvm-adapter.js                                      <-- Writer-safe RVM primitive + ATT compiler
    model-bridge.js                                     <-- Adapter bridging UXML/InputXML/StagedJSON models -> IR list
tests/
  graphic-mapping-protocol.test.mjs                     <-- Self-contained Node test suite
```

## 2. Architecture Rules an Agent Must Preserve

1. **Zero DOM / Framework Globals in Core (`math.js`, `supports.js`, `components.js`, `svg-adapter.js`, `rvm-adapter.js`)**
   - Do not import `three`, `window`, or `document` in core protocol files.
   - `three-adapter.js` accepts `THREE` via dependency injection: `buildThreeObjectsFromGraphicIR(THREE, irList, options)`.
2. **Authoring Coordinates Remain Unrotated Until Export/Projection**
   - Do not apply `Y-up <-> Z-up` or Navisworks axis swaps (`canvasEngineeringToNavis`) inside `supports.js` or `components.js`.
   - Pass explicit `worldUp` (`WORLD_UP_PRESETS.Y_UP = [0,1,0]` or `WORLD_UP_PRESETS.Z_UP = [0,0,1]`) into IR compilation.
   - Apply axis swaps **only** at `compileGraphicIrToRvmPrimitives(ir, { basisTransform })` or camera projection in `renderGraphicIrToSvg(ir, { view })`.
3. **Never Guess Unsigned `SINGLE AXIS`**
   - If a record specifies an axis without `+` or `-` (e.g., `SINGLE AXIS X`, `family: 'AXIS_RESTRAINT', axis: 'Y'`), compile with `resolutionState: 'UNRESOLVED_SIGN'`, `popupRequired: true`, and preserve `axisLineDir` using a warning badge + dashed cue.
4. **Enforce Contact First -> Post-Contact `OD×2/3` Visual Lane on Axial Arrows Only**
   - Compute radial contact (`OD/2 + gapMm`) for `REST`, `HOLDDOWN`, `GUIDE`, or axial centerline tip contact (`sep = gapMm > 0 ? clamp(10 * gapMm, 0.25 * OD, 2.0 * OD) : 0`) first.
   - Offset radially onto an unoccupied perpendicular lane (`max(OD * 2/3, contactRadius + headRadius * 1.2)`) ONLY when `|dot(arrow.dir, tangent)| > 0.85`.
5. **Enforce Strict Inline `[0, L]` Span Conservation on Valves, Flanges, Reducers & Tees**
   - Verify `ir.spanContinuity.ok === true` via `validateComponentSpanContinuity`.
   - Always record `dimensionsAudit.*.source` (`EXPLICIT`, `CATALOGUE`, or `PROPORTIONAL_FALLBACK`).

## 3. Quick Adoption Steps in Another Repo

1. Copy `src/graphic-mapping/*` and `tests/graphic-mapping-protocol.test.mjs` into the target ES module project.
2. Run verification immediately (requires Node 18+ and `three` if running Three.js assertions):
   ```sh
   node tests/graphic-mapping-protocol.test.mjs
   ```
3. Map your domain model items into `compileSupportGraphicIR` and `compileComponentGraphicIR` (see `src/graphic-mapping/model-bridge.js` as reference template).
4. Feed the resulting IR list into whichever target renderer(s) your app needs:
   - **2D SVG / P&ID / Ortho / Iso UI:** `renderGraphicIrToSvg(irList, { view: 'iso_ne' | 'iso_z_up' | 'plan_xz' | 'plan_xy' | 'elev_xz' | 'elev_yz' })`
   - **3D WebGL / GLB:** `buildThreeObjectsFromGraphicIR(THREE, irList, { sceneScale: 0.01 })`
   - **CAD / RVM / ATT:** `compileGraphicIrToRvmNode(ir, { basisTransform: 'canvasEngineeringToNavis', arrowHeadStyle: 'snout' | 'compact-bar' })`
