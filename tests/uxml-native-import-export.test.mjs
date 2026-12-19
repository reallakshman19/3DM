import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { detectSourceType, parseMarkupSource } from '../src/source-parser.js';
import { parseNativeUxmlXml, decodeXmlEntitiesOnce } from '../src/uxml-native-xml.js';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { createRvmPreviewScene } from '../src/rvm-preview.js';
import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { createBmCiiManagedStageSampleJson } from '../src/managed-stage-bm-cii-json-sample-data.js';

function resolveRvmParserExecutable() {
  const fromEnv = process.env.RVMPARSER_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const probe = spawnSync(whichCmd, ['rvmparser'], { encoding: 'utf8' });
  if (probe.status === 0) {
    const candidate = String(probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const SCRATCH_READBACK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), '3dm2-uxml-readback-'));
process.on('exit', () => {
  try { fs.rmSync(SCRATCH_READBACK_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
});

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildNativeUxmlXml({
  schemaVersion = 'uxml-topology-v1',
  profile = 'UXML-TOPOLOGY-FULL',
  units = { coordinates: 'MM', bore: 'MM', length: 'MM', weight: 'KG', pressure: 'kPa', temperature: 'C', rotation: 'DEGREES' },
  header = { projectId: 'TEST', modelId: 'M1', createdBy: 'piping-adapter', createdAt: '2026-12-18T00:00:00Z' },
  adapter = { schema: 'piping-adapter/v1', importSessionId: '', idNamespace: 'CEG', datasetVersions: {} },
  components = [],
  anchors = [],
  ports = [],
  segments = [],
  supports = [],
  prolog = ''
} = {}) {
  const sec = (name, items) => {
    if (!items.length) return `  <${name}>\n  </${name}>`;
    return `  <${name}>\n${items.map((item) => `    <Item data="${escapeXml(JSON.stringify(item))}"/>`).join('\n')}\n  </${name}>`;
  };
  return [
    prolog,
    `<UXML schemaVersion="${escapeXml(schemaVersion)}" profile="${escapeXml(profile)}">`,
    `  <Header data="${escapeXml(JSON.stringify(header))}"/>`,
    `  <Units data="${escapeXml(JSON.stringify(units))}"/>`,
    `  <Adapter data="${escapeXml(JSON.stringify(adapter))}"/>`,
    '  <Sources></Sources>',
    '  <Mappings></Mappings>',
    '  <Pipelines></Pipelines>',
    sec('Components', components),
    sec('Anchors', anchors),
    sec('Ports', ports),
    sec('Segments', segments),
    sec('Supports', supports),
    '  <TopologyHints></TopologyHints>',
    '  <RayEvidence></RayEvidence>',
    '  <LossContract></LossContract>',
    '  <Diagnostics></Diagnostics>',
    '</UXML>'
  ].filter(Boolean).join('\n');
}

function parseGlbBoundsAndVertices(glbBuffer) {
  const view = new DataView(glbBuffer.buffer, glbBuffer.byteOffset, glbBuffer.byteLength);
  const magic = view.getUint32(0, true);
  assert.equal(magic, 0x46546c67, 'Expected glTF magic');
  const jsonLen = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  assert.equal(jsonType, 0x4e4f534a, 'Expected JSON chunk');
  const gltf = JSON.parse(glbBuffer.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeaderOffset = 20 + jsonLen;
  const binLen = view.getUint32(binHeaderOffset, true);
  const binStart = binHeaderOffset + 8;
  const bin = glbBuffer.subarray(binStart, binStart + binLen);

  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const acc of gltf.accessors || []) {
    if (acc.type !== 'VEC3' || !acc.min || !acc.max) continue;
    // Note: accessor min/max here may be in local mesh space if node matrices exist; compute world points via node transforms below.
  }

  // Transform all POSITION vertices using node world matrices to verify exact world bounds.
  const worldMin = [Infinity, Infinity, Infinity];
  const worldMax = [-Infinity, -Infinity, -Infinity];
  const matMul = (a, b) => {
    const out = new Array(16).fill(0);
    for (let col = 0; col < 4; col += 1) {
      for (let row = 0; row < 4; row += 1) {
        let sum = 0;
        for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[col * 4 + k];
        out[col * 4 + row] = sum;
      }
    }
    return out;
  };
  const nodeMatrix = (node) => {
    if (node.matrix) return node.matrix;
    const t = node.translation || [0, 0, 0];
    const s = node.scale || [1, 1, 1];
    const q = node.rotation || [0, 0, 0, 1];
    const [x, y, z, w] = q;
    const x2 = x + x; const y2 = y + y; const z2 = z + z;
    const xx = x * x2; const xy = x * y2; const xz = x * z2;
    const yy = y * y2; const yz = y * z2; const zz = z * z2;
    const wx = w * x2; const wy = w * y2; const wz = w * z2;
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  };
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodeTransforms = [];
  const visit = (nodeIndex, parentMat) => {
    const node = gltf.nodes[nodeIndex];
    const m = matMul(parentMat, nodeMatrix(node));
    nodeTransforms[nodeIndex] = { node, m };
    for (const child of node.children || []) visit(child, m);
  };
  const scene = gltf.scenes?.[gltf.scene ?? 0];
  for (const rootIdx of scene?.nodes || []) visit(rootIdx, ident);

  for (const { node, m } of nodeTransforms.filter(Boolean)) {
    if (node.mesh == null) continue;
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives || []) {
      const posAccIdx = prim.attributes?.POSITION;
      if (posAccIdx == null) continue;
      const acc = gltf.accessors[posAccIdx];
      const bv = gltf.bufferViews[acc.bufferView];
      const stride = bv.byteStride || 12;
      const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      for (let i = 0; i < acc.count; i += 1) {
        const off = base + i * stride;
        const px = view.getFloat32(binStart + off, true);
        const py = view.getFloat32(binStart + off + 4, true);
        const pz = view.getFloat32(binStart + off + 8, true);
        const wx = m[0] * px + m[4] * py + m[8] * pz + m[12];
        const wy = m[1] * px + m[5] * py + m[9] * pz + m[13];
        const wz = m[2] * px + m[6] * py + m[10] * pz + m[14];
        if (wx < worldMin[0]) worldMin[0] = wx;
        if (wy < worldMin[1]) worldMin[1] = wy;
        if (wz < worldMin[2]) worldMin[2] = wz;
        if (wx > worldMax[0]) worldMax[0] = wx;
        if (wy > worldMax[1]) worldMax[1] = wy;
        if (wz > worldMax[2]) worldMax[2] = wz;
      }
    }
  }
  return { gltf, worldMin, worldMax };
}

function approxEqual(a, b, tol, msg = '') {
  assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b} ± ${tol}, got ${a}`);
}

console.log('1) Testing content detection, BOM, XML prolog/comments, single-pass XML entity decoding...');
{
  assert.equal(decodeXmlEntitiesOnce('A &amp;quot; B &lt;tag&gt;'), 'A &quot; B <tag>', 'Single-pass entity decoding must not double-decode');

  const bomXml = buildNativeUxmlXml({
    prolog: '\uFEFF<?xml version="1.0" encoding="utf-8"?>\n<!-- leading comment -->',
    components: [{
      id: 'P1',
      type: 'PIPE',
      normalizedType: 'PIPE',
      pipelineRef: 'L1',
      bore: 200,
      boreUnit: 'MM',
      rawAttributes: { NOTE: 'A "quoted" & B <test>' },
      derived: { engineeringGeometry: { odMm: 219.1, wallThicknessMm: 8.18 } },
      anchorIds: ['A1', 'A2'],
      segmentIds: ['S1']
    }],
    anchors: [
      { id: 'A1', componentId: 'P1', role: 'EP1', point: { x: 0, y: 0, z: 0 } },
      { id: 'A2', componentId: 'P1', role: 'EP2', point: { x: 1000, y: 0, z: 0 } }
    ],
    segments: [{ id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'A2', bore: 200, lengthUnit: 'MM' }]
  });

  // Content detection must win regardless of filename suffix.
  assert.deepEqual(detectSourceType(bomXml, 'renamed.xml'), { kind: 'uxml', label: 'UXML', transport: 'xml' });
  const parsed = parseNativeUxmlXml(bomXml);
  assert.equal(parsed.components[0].rawAttributes.NOTE, 'A "quoted" & B <test>');

  const m = parseMarkupSource(bomXml, { filename: 'renamed.xml' });
  assert.equal(m.sourceKind, 'UXML');
  assert.deepEqual([m.elements[0].from.x, m.elements[0].from.y, m.elements[0].from.z], [0, 0, 0], 'Explicit origin {0,0,0} preserved');
  assert.equal(m.elements[0].props.odMm, 219.1);
  assert.equal(m.elements[0].props.nominalBoreMm, 200);
}

console.log('2) Testing inch-unit normalization (100 in -> 2540 mm) & oblique nonzero-origin geometry...');
{
  // Inch-unit pipe: (10, 20, 30) in -> (110, 20, 30) in = 100 in run (= 2540 mm), explicit OD 8.625 in (= 219.075 mm), nominal bore 8 in (= 203.2 mm).
  const inchXml = buildNativeUxmlXml({
    units: { coordinates: 'IN', bore: 'IN', length: 'IN', rotation: 'DEGREES' },
    components: [{
      id: 'INCH_PIPE_1',
      type: 'PIPE',
      normalizedType: 'PIPE',
      pipelineRef: 'INCH-LINE',
      bore: 8,
      boreUnit: 'IN',
      rawAttributes: { od: 8.625, MATERIAL: 'A106-B' },
      derived: { engineeringGeometry: { wallThicknessMm: 8.18 } },
      anchorIds: ['A_START', 'A_END'],
      portIds: ['P_1', 'P_2'],
      segmentIds: ['SEG_1']
    }],
    anchors: [
      { id: 'A_START', componentId: 'INCH_PIPE_1', role: 'EP1', point: { x: 10, y: 20, z: 30 } },
      { id: 'A_END', componentId: 'INCH_PIPE_1', role: 'EP2', point: { x: 110, y: 20, z: 30 } }
    ],
    ports: [
      { id: 'P_1', componentId: 'INCH_PIPE_1', anchorId: 'A_START', role: 'PIPE_END_1', bore: 8 },
      { id: 'P_2', componentId: 'INCH_PIPE_1', anchorId: 'A_END', role: 'PIPE_END_2', bore: 8 }
    ],
    segments: [{ id: 'SEG_1', componentId: 'INCH_PIPE_1', startAnchorId: 'A_START', endAnchorId: 'A_END', length: 100, lengthUnit: 'IN' }]
  });

  const inchRes = convertInputXmlToRvmAtt(inchXml, { filename: 'inch_run.uxml', nodeLabels: false });
  const el = inchRes.model.elements[0];
  approxEqual(el.from.x, 254, 1e-6, '10 in -> 254 mm');
  approxEqual(el.from.y, 508, 1e-6, '20 in -> 508 mm');
  approxEqual(el.from.z, 762, 1e-6, '30 in -> 762 mm');
  approxEqual(el.to.x, 2794, 1e-6, '110 in -> 2794 mm');
  approxEqual(el.dx, 2540, 1e-6, '100 in run -> 2540 mm');
  approxEqual(el.props.odMm, 219.075, 1e-6, '8.625 in OD -> 219.075 mm');
  approxEqual(el.props.nominalBoreMm, 203.2, 1e-6, '8 in bore -> 203.2 mm');
  assert.ok(inchRes.att.includes("OD_MM := '219.075'"), 'ATT records OD_MM');
  assert.ok(inchRes.att.includes("NOMINAL_BORE_MM := '203.2'"), 'ATT keeps nominal bore distinct');
  assert.ok(inchRes.att.includes("SOURCE_UNIT_COORDS := 'IN'"), 'ATT preserves original unit');

  // Asymmetric nonzero-origin oblique pipe in MM
  const p1 = { x: 1250, y: -750, z: 3400 };
  const p2 = { x: 4650, y: 2150, z: 5800 };
  const obliqueXml = buildNativeUxmlXml({
    components: [{
      id: 'OBLIQUE_PIPE',
      type: 'PIPE',
      normalizedType: 'PIPE',
      pipelineRef: 'OBL-1',
      bore: 300,
      boreUnit: 'MM',
      derived: { engineeringGeometry: { odMm: 323.9, wallThicknessMm: 9.53 } },
      anchorIds: ['OB1', 'OB2'],
      segmentIds: ['OB_SEG']
    }],
    anchors: [
      { id: 'OB1', componentId: 'OBLIQUE_PIPE', role: 'EP1', point: p1 },
      { id: 'OB2', componentId: 'OBLIQUE_PIPE', role: 'EP2', point: p2 }
    ],
    segments: [{ id: 'OB_SEG', componentId: 'OBLIQUE_PIPE', startAnchorId: 'OB1', endAnchorId: 'OB2', bore: 300, lengthUnit: 'MM' }]
  });
  const oblRes = convertInputXmlToRvmAtt(obliqueXml, { filename: 'oblique_run.uxml', nodeLabels: false });
  assert.equal(oblRes.audit.componentCount, 1);

  const rvmParserPath = resolveRvmParserExecutable();
  if (rvmParserPath) {
    const outDir = path.join(SCRATCH_READBACK_DIR, 'units');
    fs.mkdirSync(outDir, { recursive: true });

    // Check inch_run in rvmparser
    fs.writeFileSync(path.join(outDir, 'inch_run.rvm'), Buffer.from(inchRes.rvm));
    fs.writeFileSync(path.join(outDir, 'inch_run.att'), inchRes.att, 'utf8');
    execFileSync(rvmParserPath, [
      '--tolerance=0.0005',
      `--output-gltf=${path.join(outDir, 'inch_run.glb')}`,
      '--output-gltf-center=false',
      '--output-gltf-rotate-z-to-y=false',
      `--output-json=${path.join(outDir, 'inch_run.json')}`,
      path.join(outDir, 'inch_run.rvm'),
      path.join(outDir, 'inch_run.att')
    ]);
    const inchGlb = parseGlbBoundsAndVertices(fs.readFileSync(path.join(outDir, 'inch_run.glb')));
    const spanXMm = (inchGlb.worldMax[0] - inchGlb.worldMin[0]) * 1000;
    const spanYMm = (inchGlb.worldMax[1] - inchGlb.worldMin[1]) * 1000;
    const spanZMm = (inchGlb.worldMax[2] - inchGlb.worldMin[2]) * 1000;
    approxEqual(inchGlb.worldMin[0] * 1000, 254, 1, 'rvmparser worldMin X (mm)');
    approxEqual(inchGlb.worldMax[0] * 1000, 2794, 1, 'rvmparser worldMax X (mm)');
    approxEqual(spanXMm, 2540, 1, '100 in run X extent in metres*1000');
    approxEqual(spanYMm, 219.075, 1, 'OD diameter extent Y (mm)');
    approxEqual(spanZMm, 219.075, 1, 'OD diameter extent Z (mm)');

    // Check oblique_run in rvmparser (cyl axis delta = (3.4, 2.9, 2.4)m)
    fs.writeFileSync(path.join(outDir, 'oblique_run.rvm'), Buffer.from(oblRes.rvm));
    fs.writeFileSync(path.join(outDir, 'oblique_run.att'), oblRes.att, 'utf8');
    execFileSync(rvmParserPath, [
      '--tolerance=0.0005',
      `--output-gltf=${path.join(outDir, 'oblique_run.glb')}`,
      '--output-gltf-center=false',
      '--output-gltf-rotate-z-to-y=false',
      path.join(outDir, 'oblique_run.rvm'),
      path.join(outDir, 'oblique_run.att')
    ]);
    const oblGlb = parseGlbBoundsAndVertices(fs.readFileSync(path.join(outDir, 'oblique_run.glb')));
    const ux = 3400 / Math.hypot(3400, 2900, 2400);
    const uy = 2900 / Math.hypot(3400, 2900, 2400);
    const uz = 2400 / Math.hypot(3400, 2900, 2400);
    const r = 323.9 / 2;
    const expectedMinX = 1250 - r * Math.sqrt(1 - ux * ux);
    const expectedMaxX = 4650 + r * Math.sqrt(1 - ux * ux);
    const expectedMinY = -750 - r * Math.sqrt(1 - uy * uy);
    const expectedMaxY = 2150 + r * Math.sqrt(1 - uy * uy);
    const expectedMinZ = 3400 - r * Math.sqrt(1 - uz * uz);
    const expectedMaxZ = 5800 + r * Math.sqrt(1 - uz * uz);
    approxEqual(oblGlb.worldMin[0] * 1000, expectedMinX, 1.5, 'Oblique worldMin X');
    approxEqual(oblGlb.worldMax[0] * 1000, expectedMaxX, 1.5, 'Oblique worldMax X');
    approxEqual(oblGlb.worldMin[1] * 1000, expectedMinY, 1.5, 'Oblique worldMin Y');
    approxEqual(oblGlb.worldMax[1] * 1000, expectedMaxY, 1.5, 'Oblique worldMax Y');
    approxEqual(oblGlb.worldMin[2] * 1000, expectedMinZ, 1.5, 'Oblique worldMin Z');
    approxEqual(oblGlb.worldMax[2] * 1000, expectedMaxZ, 1.5, 'Oblique worldMax Z');
    console.log('   rvmparser v1.0.4 world-coordinate readback verified for inch + oblique runs!');
  } else {
    console.log('   SKIP: rvmparser executable not found (set RVMPARSER_PATH to enable independent binary readback).');
  }
}

console.log('3) Testing repeated display node labels, branch topology, support reconciliation, and WT01_C2.uxml...');
{
  const branchXml = buildNativeUxmlXml({
    components: [
      { id: 'T1', type: 'TEE', normalizedType: 'TEE', pipelineRef: 'BR-1', bore: 200, branchBore: 100, derived: { engineeringGeometry: { odMm: 219.1, branchOdMm: 114.3 } }, anchorIds: ['T_EP1', 'T_CP', 'T_EP2', 'T_BP'], portIds: ['PT1', 'PT2', 'PTB'], segmentIds: ['ST1'] },
      { id: 'P_BR', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'BR-2', bore: 100, derived: { engineeringGeometry: { odMm: 114.3 } }, anchorIds: ['PB1', 'PB2'], portIds: ['PPB1', 'PPB2'], segmentIds: ['SPB'] },
      { id: 'SUP_1', type: 'SUPPORT', normalizedType: 'SUPPORT', pipelineRef: 'BR-2', bore: 100, supportId: 'SUP_1:SUPPORT', anchorIds: ['A_SUP'], portIds: ['PSUP'], segmentIds: [] }
    ],
    anchors: [
      { id: 'T_EP1', componentId: 'T1', role: 'EP1', nodeLabel: '100', point: { x: 0, y: 0, z: 0 } },
      { id: 'T_CP', componentId: 'T1', role: 'CP', nodeLabel: '105', point: { x: 150, y: 0, z: 0 } },
      { id: 'T_EP2', componentId: 'T1', role: 'EP2', nodeLabel: '100', point: { x: 300, y: 0, z: 0 } }, // REPEATED nodeLabel '100'
      { id: 'T_BP', componentId: 'T1', role: 'BP', nodeLabel: '110', point: { x: 150, y: 120, z: 0 } },
      { id: 'PB1', componentId: 'P_BR', role: 'EP1', point: { x: 150, y: 120, z: 0 } },
      { id: 'PB2', componentId: 'P_BR', role: 'EP2', point: { x: 150, y: 1120, z: 0 } },
      { id: 'A_SUP', componentId: 'SUP_1', role: 'SUPPORT_POINT', point: { x: 150, y: 620, z: 0 } }
    ],
    ports: [
      { id: 'PT1', componentId: 'T1', anchorId: 'T_EP1', role: 'TEE_RUN_IN', connectsTo: 'ENDPOINT' },
      { id: 'PT2', componentId: 'T1', anchorId: 'T_EP2', role: 'TEE_RUN_OUT', connectsTo: 'ENDPOINT' },
      { id: 'PTB', componentId: 'T1', anchorId: 'T_BP', role: 'TEE_BRANCH_OUT', connectsTo: 'PPB1', connectionConfidence: 'EXPLICIT_ENGINEERING' },
      { id: 'PPB1', componentId: 'P_BR', anchorId: 'PB1', role: 'PIPE_END_1', connectsTo: 'PTB', connectionConfidence: 'EXPLICIT_ENGINEERING' },
      { id: 'PPB2', componentId: 'P_BR', anchorId: 'PB2', role: 'PIPE_END_2', connectsTo: 'ENDPOINT', connectionConfidence: 'ADVISORY' },
      { id: 'PSUP', componentId: 'SUP_1', anchorId: 'A_SUP', role: 'SUPPORT_POINT' }
    ],
    segments: [
      { id: 'ST1', componentId: 'T1', type: 'TEE_MAIN_RUN', startAnchorId: 'T_EP1', endAnchorId: 'T_EP2', bore: 200 },
      { id: 'SPB', componentId: 'P_BR', type: 'PIPE_AXIS', startAnchorId: 'PB1', endAnchorId: 'PB2', bore: 100 }
    ],
    supports: [{
      id: 'SUP_1:SUPPORT',
      componentId: 'SUP_1',
      supportAnchorId: 'A_SUP',
      supportKind: 'REST',
      hostCandidates: [{ componentId: 'P_BR', segmentId: 'SPB', stationMm: 500, distanceMm: 0, confidence: 'EXPLICIT_ENGINEERING' }],
      restraint: { kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true, gap: null, additionalRestraints: [{ kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false, gap: 4 }] }
    }]
  });

  const res = convertInputXmlToRvmAtt(branchXml, { filename: 'branch_repeat_label.uxml' });
  const tee = res.model.elements.find((e) => e.id === 'T1');
  assert.notEqual(tee.fromNode, tee.toNode, 'Distinct anchors with repeated nodeLabel must have distinct internal node keys');
  assert.equal(tee.from.x, 0);
  assert.equal(tee.to.x, 300);
  assert.equal(res.audit.uxml.physicalSupportCount, 1, 'Support in both Components & Supports must reconcile to 1');
  assert.equal(res.audit.uxml.restraintCount, 2, 'Primary REST + additional GUIDE = 2 restraint records');
  assert.ok(res.att.includes("HOST_COMPONENT_ID := 'P_BR'"), 'ATT carries explicit support host ID');
  assert.ok(res.att.includes("GAP_MM := '4'"), 'ATT carries additional restraint gap');

  // Verify bundled WT01_C2.uxml full conversion with curved corner elbows + trimmed pipes
  const wtRaw = fs.readFileSync('samples/WT01_C2.uxml', 'utf8');
  const wtRes = convertInputXmlToRvmAtt(wtRaw, { filename: 'WT01_C2.uxml' });
  assert.equal(wtRes.audit.componentCount, 25);
  assert.equal(wtRes.audit.supportCount, 12);
  assert.equal(wtRes.audit.uxml.physicalSupportCount, 11);
  assert.equal(wtRes.audit.uxml.synthesizedCornerElbowCount, 4);
  assert.equal(wtRes.audit.uxml.trimmedPipeCount, 7);
  assert.equal(wtRes.audit.uxml.omittedItems.length, 0);
  const vPipe = wtRes.model.elements.find((e) => e.id.includes('85b1ee96'));
  assert.deepEqual(vPipe.props.trimmedStartMm, [3000, 0, 1250]);
  assert.deepEqual(vPipe.props.trimmedEndMm, [3000, 0, 3750]);
  const plantGroup = wtRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'PLANT_GEOMETRY');
  const elbowNodes = plantGroup.children.filter((c) => c.attributes?.ENGINEERING_TYPE === 'BEND');
  assert.equal(elbowNodes.length, 4);
  assert.equal(elbowNodes[0].primitives.length, 12);
  assert.equal(elbowNodes[0].material, 6);
  assert.equal(wtRes.audit.navisworks.recommendedBaseName, 'WT01_C2');
}

console.log('4) Testing negative & fail-closed guards (malformed XML, DTD/ENTITY, bad schema/units, missing anchor/OD/zero-length)...');
{
  assert.throws(() => parseMarkupSource('<UXML schemaVersion="uxml-topology-v1"><Components/></UXML>', { filename: 'missing_profile.uxml' }), /Missing required profile attribute/i);
  assert.throws(() => parseMarkupSource('<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"><Components><broken/></Components>', { filename: 'm.uxml' }), /unsupported section|unclosed|unexpected/i);
  assert.throws(() => parseMarkupSource('<!DOCTYPE uxml SYSTEM "http://evil"><UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"></UXML>', { filename: 'dtd.uxml' }), /DTD|DOCTYPE|forbidden/i);
  assert.throws(() => parseMarkupSource('<?xml version="1.0"?><!ENTITY xxe SYSTEM "file:///x"><UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"></UXML>', { filename: 'ent.uxml' }), /ENTITY|forbidden/i);
  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({ schemaVersion: 'uxml-v99' }), { filename: 'bad_schema.uxml' }), /Unsupported UXML schemaVersion/i);
  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({ profile: 'UXML-MINIMAL' }), { filename: 'bad_profile.uxml' }), /Unsupported UXML profile/i);
  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({ units: { coordinates: 'FURLONG', bore: 'MM', length: 'MM' } }), { filename: 'bad_unit.uxml' }), /Unsupported unit "FURLONG"/i);
  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({
    components: [{ id: 'P1', type: 'PIPE', bore: 200, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', componentId: 'P1', point: { x: 0, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'MISSING_A2' }]
  }), { filename: 'missing_anchor.uxml' }), /missing END anchor|MISSING_A2/i);

  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({
    components: [{ id: 'P1', type: 'PIPE', bore: 200, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', componentId: 'P1', point: null }, { id: 'A2', componentId: 'P1', point: { x: 100, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'A2' }]
  }), { filename: 'null_point.uxml' }), /Missing or invalid coordinates/i);

  assert.throws(() => convertInputXmlToRvmAtt(buildNativeUxmlXml({
    components: [{ id: 'P_ZERO', type: 'PIPE', bore: 200, derived: { engineeringGeometry: { odMm: 219.1 } }, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', point: { x: 100, y: 0, z: 0 } }, { id: 'A2', point: { x: 100, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P_ZERO', startAnchorId: 'A1', endAnchorId: 'A2' }]
  }), { filename: 'zero_len.uxml' }), /Degenerate zero-length endpoints/i);

  assert.throws(() => convertInputXmlToRvmAtt(buildNativeUxmlXml({
    components: [{ id: 'P_NODIM', type: 'PIPE', bore: null, derived: { engineeringGeometry: {} }, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', point: { x: 0, y: 0, z: 0 } }, { id: 'A2', point: { x: 1000, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P_NODIM', startAnchorId: 'A1', endAnchorId: 'A2' }]
  }), { filename: 'no_od.uxml' }), /Missing required physical outside diameter/i);
}

console.log('5) Testing upgraded VALVE/REDUCER/FLANGE/TEE/OLET geometry, supportScale, & overlayIsonote (canvas + RVM + ATT)...');
{
  const wtRaw = fs.readFileSync('samples/WT01_C2.uxml', 'utf8');
  const baseRes = convertInputXmlToRvmAtt(wtRaw, { filename: 'WT01_C2.uxml', supportScale: 1, overlayIsonote: false });
  const scaledIsonoteRes = convertInputXmlToRvmAtt(wtRaw, {
    filename: 'WT01_C2.uxml',
    supportScale: 2,
    overlayIsonote: true,
    isonoteText: 'S-01: REST +Z FIELD CHECK'
  });

  const plantNodes = baseRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'PLANT_GEOMETRY')?.children || [];
  const valveNode = plantNodes.find((n) => n.name.includes('VALVE'));
  const redNode = plantNodes.find((n) => n.name.includes('RED1'));
  const inletFlange = plantNodes.find((n) => n.name.includes('INLET_FLANGE'));
  const outletFlange = plantNodes.find((n) => n.name.includes('OUTLET_FLANGE'));
  const tee1Node = plantNodes.find((n) => n.name.includes('T1'));
  const oletNode = plantNodes.find((n) => n.attributes?.ENGINEERING_TYPE === 'OLET');

  assert.ok(valveNode, 'Expected VALVE node in WT01_C2');
  assert.ok(valveNode.primitives.some((p) => p.name.includes('_NECK_1') && p.kind === 'snout'), 'VALVE has conical neck snout');
  assert.ok(valveNode.primitives.some((p) => p.name.includes('_BONNET')), 'VALVE has bonnet cylinder');
  assert.ok(valveNode.primitives.some((p) => p.name.includes('_STEM')), 'VALVE has stem cylinder');
  const hwRim = valveNode.primitives.filter((p) => p.name.includes('_HW_RIM_'));
  assert.equal(hwRim.length, 12, 'VALVE has 12-segment handwheel rim');
  const maxHwZ = Math.max(...hwRim.map((p) => p.center[2]));
  assert.ok(maxHwZ > 1650 && maxHwZ < 2000, `Expected upright handwheel Z around 1750-1900mm, got ${maxHwZ}`);

  assert.ok(redNode, 'Expected RED1 reducer node');
  assert.equal(redNode.primitives.length, 1);
  assert.equal(redNode.primitives[0].kind, 'snout');
  assert.ok(Math.abs(redNode.primitives[0].radiusBottom - 109.55) < 0.05);
  assert.ok(Math.abs(redNode.primitives[0].radiusTop - 84.15) < 0.05);

  assert.ok(inletFlange && outletFlange, 'Expected INLET_FLANGE and OUTLET_FLANGE');
  assert.ok(inletFlange.primitives.some((p) => p.kind === 'snout' && p.name.includes('WELD_NECK_HUB')));
  assert.equal(inletFlange.primitives.filter((p) => p.name.includes('_BOLT_')).length, 8);
  const inFace = inletFlange.primitives.find((p) => p.name.includes('_FLANGE_FACE'));
  const outFace = outletFlange.primitives.find((p) => p.name.includes('_FLANGE_FACE'));
  assert.ok(inFace.center[0] > 820 && outFace.center[0] < 1180, 'Mating flange faces orient correctly toward valve gaskets');

  assert.ok(tee1Node, 'Expected T1 TEE');
  assert.ok(tee1Node.primitives.some((p) => p.kind === 'sphere' && p.name.includes('_CROTCH_BODY')));
  assert.ok(tee1Node.primitives.some((p) => p.kind === 'snout' && p.name.includes('_BRANCH_SADDLE')));
  assert.ok(oletNode && oletNode.primitives.some((p) => p.kind === 'snout' && p.name.includes('_OLET_SADDLE')));

  // Verify rvmparser parses the multi-snout WT01_C2 RVM cleanly
  const rvmParserPath = resolveRvmParserExecutable();
  if (rvmParserPath) {
    const wtReadbackDir = path.join(SCRATCH_READBACK_DIR, 'wt01_c2');
    fs.mkdirSync(wtReadbackDir, { recursive: true });
    fs.writeFileSync(path.join(wtReadbackDir, 'wt.rvm'), Buffer.from(scaledIsonoteRes.rvm));
    fs.writeFileSync(path.join(wtReadbackDir, 'wt.att'), scaledIsonoteRes.att, 'utf8');
    const resParser = spawnSync(rvmParserPath, [
      `--output-gltf=${path.join(wtReadbackDir, 'wt.glb')}`,
      '--output-gltf-center=false',
      '--output-gltf-rotate-z-to-y=false',
      path.join(wtReadbackDir, 'wt.rvm'),
      path.join(wtReadbackDir, 'wt.att')
    ], { encoding: 'utf8' });
    assert.equal(resParser.status, 0, `rvmparser exited with ${resParser.status}: ${resParser.stderr}`);
    const combinedOut = `${resParser.stdout || ''}\n${resParser.stderr || ''}`;
    const snoutMatch = combinedOut.match(/Snouts\s+(\d+)/);
    const pyrMatch = combinedOut.match(/Pyramids\s+(\d+)/);
    const boxMatch = combinedOut.match(/Boxes\s+(\d+)/);
    const cylMatch = combinedOut.match(/Cylinders\s+(\d+)/);
    assert.ok(snoutMatch && Number(snoutMatch[1]) >= 36, `Expected >=36 Snouts (fittings + support arrow heads) in rvmparser output, got: ${snoutMatch?.[0]}`);
    assert.equal(Number(pyrMatch?.[1] || 0), 0, 'UXML RVM uses conical code-7 snout arrowheads (0 code-1 pyramids)');
    assert.equal(Number(boxMatch?.[1] || 0), 11, 'Expected 11 ISONOTE plaque boxes in rvmparser output');
    assert.ok(Number(cylMatch?.[1] || 0) >= 600, `Expected >=600 cylinders including 3D vector text strokes, got ${cylMatch?.[0]}`);
  }

  // Verify UXML support symbols use conical snout heads (not code-1 pyramids),
  // vertical spring 580 clears pipe OD laterally, and anchor 550 has 3-axis arrows
  const supNodes = baseRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'SUPPORTS_RESTRAINTS')?.children || [];
  const allSupPrims = supNodes.flatMap((n) => n.primitives || []);
  assert.equal(allSupPrims.filter((p) => p.kind === 'pyramid').length, 0, 'UXML support arrows must not emit code-1 pyramids');
  assert.ok(allSupPrims.filter((p) => p.kind === 'snout' && p.name.includes('_HEAD')).length >= 28, 'UXML support arrows emit conical code-7 snout heads');
  const springNode = supNodes.find((n) => n.attributes?.NODE === '580' && n.attributes?.FAMILY === 'SPRING');
  assert.ok(springNode && springNode.primitives.some((p) => p.name.includes('_SPRING_BRACKET')), 'Vertical SPRING 580 offsets outside pipe with bracket');
  const maxSpringOffset = Math.max(...springNode.primitives.map((p) => Math.hypot((p.center[0] - 7000), (p.center[1] - 3000))));
  assert.ok(maxSpringOffset > 84.15, `Vertical SPRING 580 coils sit outside 168.3mm OD pipe (radial offset ${maxSpringOffset}mm > 84.15mm)`);
  const anchor550 = supNodes.find((n) => n.attributes?.NODE === '550' && n.attributes?.FAMILY === 'ANCHOR');
  assert.equal(anchor550?.primitives?.filter((p) => p.kind === 'snout').length, 6, 'ANCHOR 550 has 6 cone arrowheads across X, Y, and Z');

  // Verify supportScale doubles support extents in both exportModel and canvas preview
  const supportLenAvg = (exportModel) => {
    const supGroup = exportModel.root.children.find((c) => c.attributes?.ROLE === 'SUPPORTS_RESTRAINTS');
    const stems = (supGroup?.children || []).flatMap((n) => n.primitives || []).filter((p) => p.kind === 'cylinder');
    return stems.reduce((sum, p) => sum + Number(p.length || 0), 0) / Math.max(stems.length, 1);
  };
  const ratio = supportLenAvg(scaledIsonoteRes.exportModel) / supportLenAvg(baseRes.exportModel);
  assert.ok(ratio > 1.9 && ratio < 2.1, `Expected supportScale=2 to double support stem lengths (~2.0x), got ${ratio}`);

  // Verify ISONOTE overlay appears in RVM+ATT and canvas preview with custom override preserved
  const baseBoards = baseRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'ANNOTATIONS')?.children?.filter((n) => n.attributes?.TYPE === 'ISONOTE_NAME_PLATE') || [];
  const scaledBoards = scaledIsonoteRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'ANNOTATIONS')?.children?.filter((n) => n.attributes?.TYPE === 'ISONOTE_NAME_PLATE') || [];
  assert.equal(baseBoards.length, 0);
  assert.equal(scaledBoards.length, 11);
  assert.ok(scaledBoards.some((b) => b.primitives.some((p) => p.name.includes('ISONOTE_CALLOUT_STEM_'))), 'ISONOTE node includes callout stem cylinder');
  assert.ok(scaledBoards.every((b) => b.children?.length === 1 && b.children[0].attributes?.TYPE === 'ISONOTE_TEXT' && b.children[0].material === 29), 'Every ISONOTE board emits an ISONOTE_TEXT child node in contrasting material 29');
  assert.ok(scaledBoards.every((b) => b.children[0].primitives.length >= 15), 'Every ISONOTE_TEXT node contains 3D stroke cylinder primitives');
  const s02Board = scaledBoards.find((b) => b.attributes?.NODE === '520');
  const s02Box = s02Board?.primitives?.find((p) => p.kind === 'box');
  assert.ok(s02Box && (s02Box.center[0] + s02Box.lengths[0] / 2) < 2890, 'Vertical-riser S-02 plaque sits cleanly clear left of 219.1mm vertical pipe');
  assert.ok(scaledIsonoteRes.att.includes("TYPE := 'ISONOTE_NAME_PLATE'"));
  assert.ok(scaledIsonoteRes.att.includes('REST +Z FIELD CHECK'));
  assert.ok(scaledIsonoteRes.att.includes("SUPPORT_SCALE := '2'"));

  const scaledScene = createRvmPreviewScene(scaledIsonoteRes.exportModel, { recenter: false, showIsonoteBoards: true });
  const textBoards = [];
  const strokeHexes = new Set();
  scaledScene.traverse((obj) => {
    if (obj.name?.endsWith('_TEXT_BOARD')) textBoards.push(obj);
    if (obj.isMesh && obj.name?.startsWith('ISONOTE_TEXT_')) strokeHexes.add(obj.material?.color?.getHexString?.());
  });
  assert.equal(textBoards.length, 11, 'Canvas scene renders all 11 ISONOTE text boards');
  assert.ok(textBoards.every((b) => b.userData?.preserveRvmCalloutLayout === true), 'ISONOTE boards opt out of tiny clamping');
  assert.equal(strokeHexes.has('111827'), true, 'Canvas renders 3D ISONOTE_TEXT stroke cylinders in dark charcoal 111827');

  // Verify StagedJSON BM_CII supports scaling + ISONOTE overlay & color parity
  const bmSource = createBmCiiManagedStageSampleJson();
  const bmBase = convertManagedStageJsonToRvmAtt(bmSource, { filename: 'BM_CII_INPUT_managed_stage.json' });
  const bmScaled = convertManagedStageJsonToRvmAtt(bmSource, { filename: 'BM_CII_INPUT_managed_stage.json', supportScale: 2, overlayIsonote: true });
  assert.equal(bmBase.audit.isonoteBoardCount, 0);
  assert.ok(bmScaled.audit.isonoteBoardCount > 0, 'StagedJSON overlayIsonote emits ISONOTE boards');
  assert.equal(bmScaled.audit.supportScale, 2);
  assert.ok(bmScaled.att.includes("TYPE := 'ISONOTE_NAME_PLATE'"));
  assert.ok(bmScaled.att.includes("TYPE := 'ISONOTE_TEXT'"));

  const bmScaledScene = createRvmPreviewScene(bmScaled.exportModel, { recenter: false, showIsonoteBoards: true });
  const bmBox = [];
  bmScaledScene.traverse((obj) => {
    if (obj.isMesh && obj.name?.startsWith('ISONOTE_BOARD_BOX_')) bmBox.push(obj.material?.color?.getHexString?.());
  });
  assert.ok(bmBox.length > 0 && bmBox.every((hex) => hex === 'f8c34a'), `StagedJSON material 9 renders yellow f8c34a in Canvas, got ${bmBox.join(',')}`);

  // Regression 6a: PIPE with odMm: null and non-null bore: 200 fails closed (no nominal bore fallback)
  assert.throws(() => convertInputXmlToRvmAtt(buildNativeUxmlXml({
    components: [{ id: 'P_BORE_ONLY', type: 'PIPE', bore: 200, boreUnit: 'MM', derived: { engineeringGeometry: { odMm: null } }, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', point: { x: 0, y: 0, z: 0 } }, { id: 'A2', point: { x: 1000, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P_BORE_ONLY', startAnchorId: 'A1', endAnchorId: 'A2', bore: 200 }]
  }), { filename: 'pipe_bore_only.uxml' }), /Missing required physical outside diameter/i);

  // Regression 6b: DN20 ('20' MM) -> 26.7mm vs NPS 20 ('20' IN) -> 508.0mm, plus mixed length: FT / bore: IN OD
  const dnVsNpsModel = parseMarkupSource(buildNativeUxmlXml({
    units: { coordinates: 'FT', bore: 'IN', length: 'FT', rotation: 'DEGREES' },
    components: [
      { id: 'P_DN20', type: 'PIPE', bore: 20, boreUnit: 'MM', rawAttributes: { SIZE: '20', SCHEDULE: '40' }, normalized: { dn: '20', schedule: '40' }, derived: { engineeringGeometry: {} }, segmentIds: ['S_DN20'] },
      { id: 'P_NPS20', type: 'PIPE', bore: 20, boreUnit: 'IN', rawAttributes: { SIZE: '20', SCHEDULE: '40' }, normalized: { nps: '20', schedule: '40' }, derived: { engineeringGeometry: {} }, segmentIds: ['S_NPS20'] },
      { id: 'P_MIXED', type: 'PIPE', bore: 8, boreUnit: 'IN', rawAttributes: { OUTSIDE_DIAMETER: 8.625 }, derived: { engineeringGeometry: {} }, segmentIds: ['S_MIXED'] }
    ],
    anchors: [
      { id: 'A1', point: { x: 0, y: 0, z: 0 } }, { id: 'A2', point: { x: 1, y: 0, z: 0 } },
      { id: 'B1', point: { x: 0, y: 1, z: 0 } }, { id: 'B2', point: { x: 1, y: 1, z: 0 } },
      { id: 'C1', point: { x: 0, y: 2, z: 0 } }, { id: 'C2', point: { x: 1, y: 2, z: 0 } }
    ],
    segments: [
      { id: 'S_DN20', componentId: 'P_DN20', startAnchorId: 'A1', endAnchorId: 'A2' },
      { id: 'S_NPS20', componentId: 'P_NPS20', startAnchorId: 'B1', endAnchorId: 'B2' },
      { id: 'S_MIXED', componentId: 'P_MIXED', startAnchorId: 'C1', endAnchorId: 'C2' }
    ]
  }), { filename: 'dn_vs_nps.uxml' });
  assert.equal(dnVsNpsModel.elements.find((e) => e.id === 'P_DN20')?.props.odMm, 26.7, 'DN20 resolves to 26.7mm, not NPS20 508mm');
  assert.equal(dnVsNpsModel.elements.find((e) => e.id === 'P_NPS20')?.props.odMm, 508.0, 'NPS20 IN resolves to 508.0mm');
  assert.ok(Math.abs((dnVsNpsModel.elements.find((e) => e.id === 'P_MIXED')?.props.odMm || 0) - 219.075) < 0.01, 'Mixed FT length / IN bore raw OD scales by 25.4');

  // Regression 6c: overlayIsonote: false stays disabled even with custom isonoteText, and rawPlateT >= fullLength skips hub snout
  const disabledIsoRes = convertInputXmlToRvmAtt(buildNativeUxmlXml({
    components: [{
      id: 'BLIND_FL',
      type: 'FLANGE',
      bore: 200,
      derived: { engineeringGeometry: { flangeOdMm: 345, flangeThicknessMm: 35 } },
      anchorIds: ['F1', 'F2'],
      segmentIds: ['SF1']
    }],
    anchors: [{ id: 'F1', point: { x: 0, y: 0, z: 0 } }, { id: 'F2', point: { x: 35, y: 0, z: 0 } }],
    segments: [{ id: 'SF1', componentId: 'BLIND_FL', startAnchorId: 'F1', endAnchorId: 'F2' }],
    supports: [{ id: 'SUP_X', supportAnchorId: 'F1', supportKind: 'REST', restraint: { kind: 'REST', frame: 'GLOBAL', direction: 'Z' } }]
  }), { filename: 'blind_flange.uxml', overlayIsonote: false, isonoteText: 'F1: SHOULD STAY OFF' });
  assert.equal(disabledIsoRes.audit.isonoteBoardCount, 0, 'Explicit overlayIsonote=false keeps boards disabled despite isonoteText');
  const flNode = disabledIsoRes.exportModel.root.children.find((c) => c.attributes?.ROLE === 'PLANT_GEOMETRY')?.children?.[0];
  assert.ok(!flNode.primitives.some((p) => p.kind === 'snout'), 'Plate flange rawPlateT >= fullLength does not invent weld-neck snout');

  // Regression 6d: BEND material 6 renders #67d4ef in Canvas matching UXML_RVM_MATERIAL_COLORS[6]
  const wtBaseScene = createRvmPreviewScene(baseRes.exportModel, { recenter: false });
  const bendHexes = [];
  wtBaseScene.traverse((obj) => {
    if (obj.isMesh && obj.name?.includes('ELBOW_SEG_')) bendHexes.push(obj.material?.color?.getHexString?.());
  });
  assert.ok(bendHexes.length > 0 && bendHexes.every((hex) => hex === '67d4ef'), `UXML BEND renders #67d4ef matching COLR table, got ${bendHexes[0]}`);

  // Regression 6e: unknown bore unit throws, while inch quote " parses as inches; uppercase <?XML fails
  assert.throws(() => parseMarkupSource(buildNativeUxmlXml({
    components: [{ id: 'P_BAD_BORE', type: 'PIPE', bore: '8 foo', boreUnit: 'MM', derived: { engineeringGeometry: { odMm: 219.1 } }, segmentIds: ['S1'] }],
    anchors: [{ id: 'A1', point: { x: 0, y: 0, z: 0 } }, { id: 'A2', point: { x: 100, y: 0, z: 0 } }],
    segments: [{ id: 'S1', componentId: 'P_BAD_BORE', startAnchorId: 'A1', endAnchorId: 'A2' }]
  }), { filename: 'bad_bore_unit.uxml' }), /Unsupported unit/i);
  assert.throws(() => parseMarkupSource('<?XML version="1.0"?><UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"></UXML>', { filename: 'bad_decl.uxml' }), /XML declaration/i);
}

console.log('✅ All native UXML import, unit, topology, negative guard, fitting geometry, scaling, and RVM+ATT export tests passed.');
