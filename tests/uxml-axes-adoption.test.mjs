import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import * as UxmlAxes from '../vendor/uxml-axes/uxml-axes.mjs';
import { detectSourceType, parseMarkupSource } from '../src/source-parser.js';
import {
  convertSourceTopologyToStoredUxml,
  parseNativeUxmlXml,
  prepareUxmlDocumentForAxesWrite,
  serializeNativeUxmlXml
} from '../src/uxml-native-xml.js';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';

function approx(a, b, tol = 1e-4, msg = '') {
  assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b} ± ${tol}, got ${a}`);
}

function approxVec(actual, expected, tol = 1e-4, msg = '') {
  assert.equal(actual.length, 3, msg);
  approx(actual[0], expected[0], tol, `${msg}[0]`);
  approx(actual[1], expected[1], tol, `${msg}[1]`);
  approx(actual[2], expected[2], tol, `${msg}[2]`);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildUxmlXml({ header = {}, units = { coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' }, sources = [], components = [], anchors = [], ports = [], segments = [], supports = [] }) {
  const sec = (name, items) => (items.length
    ? `  <${name}>\n${items.map((x) => `    <Item data="${escapeXml(JSON.stringify(x))}"/>`).join('\n')}\n  </${name}>`
    : `  <${name}></${name}>`);
  return [
    '<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">',
    `  <Header data="${escapeXml(JSON.stringify(header))}"/>`,
    `  <Units data="${escapeXml(JSON.stringify(units))}"/>`,
    sec('Sources', sources),
    sec('Components', components),
    sec('Anchors', anchors),
    sec('Ports', ports),
    sec('Segments', segments),
    sec('Supports', supports),
    '</UXML>'
  ].join('\n');
}

console.log('1) Shared vendor/uxml-axes integrity and upstream 9/9 test execution...');
{
  const expectedHashes = {
    'uxml-axes.mjs': '37aafc844b675ad9a2bbea5722d60d6feda78e9148ef6f3ecb7c6b27acc5368c',
    'uxml-axes.cases.json': 'b3401ce11869835710706a2e3c611ed9409697a53a93722ae2e222f42c8e62a9',
    'uxml-axes.test.mjs': 'a6744844ac8a9fc041453555ac28fefaf981a6e812a60183d7df2eab8021114a',
    'uxml-axes-1.schema.json': '7059c2d8e1ac78180324bbf64033bacbe93f008d5e6c5701407d6b901c807c13'
  };
  for (const dir of ['vendor/uxml-axes', 'docs/uxml-axes']) {
    for (const [file, hash] of Object.entries(expectedHashes)) {
      const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex');
      assert.equal(actual, hash, `${dir}/${file} must remain unedited`);
    }
  }
  const run = spawnSync(process.execPath, ['--test', 'vendor/uxml-axes/uxml-axes.test.mjs'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /(?:#|ℹ) pass 9\b/);
  assert.match(run.stdout, /(?:#|ℹ) fail 0\b/);
}

console.log('2) Real file WT01_C2.uxml: AXES_NOT_STATED warning, 7000x8000x3000 span, save round-trip, problems(doc)=[]...');
{
  const wtRaw = fs.readFileSync('samples/WT01_C2.uxml', 'utf8');
  const parsed = parseMarkupSource(wtRaw, { filename: 'WT01_C2.uxml' });
  assert.equal(parsed.axes.stated, false);
  assert.match(parsed.axes.warning, /^AXES_NOT_STATED/);
  assert.ok(parsed.uxmlAudit.warnings.some((w) => w.startsWith('AXES_NOT_STATED')));

  const rawAnchors = parsed.doc.anchors;
  const span = (list) => ({
    x: Math.max(...list.map((a) => a.point.x)) - Math.min(...list.map((a) => a.point.x)),
    y: Math.max(...list.map((a) => a.point.y)) - Math.min(...list.map((a) => a.point.y)),
    z: Math.max(...list.map((a) => a.point.z)) - Math.min(...list.map((a) => a.point.z))
  });
  assert.deepEqual(span(rawAnchors), { x: 7000, y: 8000, z: 3000 });

  const savedXml = serializeNativeUxmlXml(parsed.doc);
  const reloadedDoc = parseNativeUxmlXml(savedXml);
  assert.deepEqual(span(reloadedDoc.anchors), { x: 7000, y: 8000, z: 3000 });
  assert.deepEqual(reloadedDoc.header.axes, UxmlAxes.axesBlock('UXML without axes', '+Z'));
  assert.deepEqual(UxmlAxes.problems(reloadedDoc), []);

  const reparsed = parseMarkupSource(savedXml, { filename: 'WT01_C2.saved.uxml' });
  assert.equal(reparsed.axes.stated, true);
  assert.ok(!reparsed.uxmlAudit.warnings.some((w) => w.startsWith('AXES_NOT_STATED')));
}

console.log('3) Twins: Y-up and Z-up source models produce identical stored coordinates and restraint rows...');
{
  const yUpSource = {
    schemaVersion: 'uxml-topology-v1',
    profile: 'UXML-TOPOLOGY-FULL',
    header: { projectId: 'TWINS', createdBy: 'test-twin-y' },
    units: { coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' },
    components: [{
      id: 'P1', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 200,
      derived: { engineeringGeometry: { odMm: 219.1, operatorDir: { x: 0, y: 1, z: 0 } } },
      anchorIds: ['A1', 'A2'], portIds: ['PT1', 'PT2'], segmentIds: ['S1']
    }],
    anchors: [
      { id: 'A1', componentId: 'P1', role: 'EP1', point: { x: 1000, y: 2000, z: -3000 } },
      { id: 'A2', componentId: 'P1', role: 'EP2', point: { x: 2500, y: 2000, z: -3000 } },
      { id: 'AS1', componentId: 'SUP1', role: 'SUPPORT_POINT', point: { x: 1500, y: 2000, z: -3000 } }
    ],
    ports: [
      { id: 'PT1', componentId: 'P1', anchorId: 'A1', role: 'PIPE_END_1', point: { x: 1000, y: 2000, z: -3000 } },
      { id: 'PT2', componentId: 'P1', anchorId: 'A2', role: 'PIPE_END_2', point: { x: 2500, y: 2000, z: -3000 } }
    ],
    segments: [{ id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'A2', bore: 200 }],
    supports: [{
      id: 'SUP1:SUPPORT',
      supportAnchorId: 'AS1',
      hostCandidates: [{ componentId: 'P1', segmentId: 'S1', stationMm: 500, confidence: 'EXPLICIT_ENGINEERING' }],
      restraint: {
        ...UxmlAxes.rowFromCii(14, null, '+Y'),
        additionalRestraints: [
          UxmlAxes.rowFromCii(8, { x: 1, y: 0, z: 0 }, '+Y'),
          // Raw source vector before toStored turning:
          { kind: 'RESTRAINT', frame: 'GLOBAL', direction: 'CUSTOM', unilateral: false, vector: { x: 0.6, y: 0, z: 0.8 } }
        ]
      }
    }]
  };

  const zUpSource = {
    schemaVersion: 'uxml-topology-v1',
    profile: 'UXML-TOPOLOGY-FULL',
    header: { projectId: 'TWINS', createdBy: 'test-twin-z' },
    units: { coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' },
    components: [{
      id: 'P1', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 200,
      derived: { engineeringGeometry: { odMm: 219.1, operatorDir: { x: 0, y: 0, z: 1 } } },
      anchorIds: ['A1', 'A2'], portIds: ['PT1', 'PT2'], segmentIds: ['S1']
    }],
    anchors: [
      { id: 'A1', componentId: 'P1', role: 'EP1', point: { x: 1000, y: 3000, z: 2000 } },
      { id: 'A2', componentId: 'P1', role: 'EP2', point: { x: 2500, y: 3000, z: 2000 } },
      { id: 'AS1', componentId: 'SUP1', role: 'SUPPORT_POINT', point: { x: 1500, y: 3000, z: 2000 } }
    ],
    ports: [
      { id: 'PT1', componentId: 'P1', anchorId: 'A1', role: 'PIPE_END_1', point: { x: 1000, y: 3000, z: 2000 } },
      { id: 'PT2', componentId: 'P1', anchorId: 'A2', role: 'PIPE_END_2', point: { x: 2500, y: 3000, z: 2000 } }
    ],
    segments: [{ id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'A2', bore: 200 }],
    supports: [{
      id: 'SUP1:SUPPORT',
      supportAnchorId: 'AS1',
      hostCandidates: [{ componentId: 'P1', segmentId: 'S1', stationMm: 500, confidence: 'EXPLICIT_ENGINEERING' }],
      restraint: {
        ...UxmlAxes.rowFromCii(15, null, '+Z'),
        additionalRestraints: [
          UxmlAxes.rowFromCii(8, { x: 1, y: 0, z: 0 }, '+Z'),
          { kind: 'RESTRAINT', frame: 'GLOBAL', direction: 'CUSTOM', unilateral: false, vector: { x: 0.6, y: -0.8, z: 0 } }
        ]
      }
    }]
  };

  const storedY = convertSourceTopologyToStoredUxml(yUpSource, { up: '+Y', format: 'CII 11.0', plantNorth: '-Z' });
  const storedZ = convertSourceTopologyToStoredUxml(zUpSource, { up: '+Z', format: 'PSI116', plantNorth: '+Y' });

  assert.deepEqual(storedY.anchors[0].point, { x: 1000, y: 3000, z: 2000 });
  assert.deepEqual(storedY.anchors, storedZ.anchors);
  assert.deepEqual(storedY.ports, storedZ.ports);
  assert.deepEqual(storedY.supports, storedZ.supports);
  assert.deepEqual(storedY.supports[0].restraint.additionalRestraints[1], UxmlAxes.rowFromCii(2, { x: 0.6, y: 0, z: 0.8 }, '+Y'));
  assert.deepEqual(storedY.components[0].derived.engineeringGeometry.operatorDir, { x: 0, y: 0, z: 1 });
  assert.deepEqual(storedY.components[0].derived.engineeringGeometry.operatorDir, storedZ.components[0].derived.engineeringGeometry.operatorDir);
  assert.deepEqual(UxmlAxes.problems(storedY), []);
  assert.deepEqual(UxmlAxes.problems(storedZ), []);

  const rvmY = convertInputXmlToRvmAtt(serializeNativeUxmlXml(storedY), { filename: 'twin_y.uxml' });
  const rvmZ = convertInputXmlToRvmAtt(serializeNativeUxmlXml(storedZ), { filename: 'twin_z.uxml' });
  assert.equal(rvmY.model.restraints.length, 3);
  assert.deepEqual(rvmY.model.restraints.map((r) => r.heldDirections), rvmZ.model.restraints.map((r) => r.heldDirections));
}

console.log('4) Refused: mirror map X,Z,Y, stored +Y, and InputXML-sourced UXML without block...');
{
  const refuseCase = (doc, expectedCode) => {
    const xml = buildUxmlXml(doc);
    let caught = null;
    try { parseMarkupSource(xml, { filename: `${expectedCode}.uxml` }); } catch (err) { caught = err; }
    assert.ok(caught, `Expected ${expectedCode} to throw`);
    assert.equal(caught.code, expectedCode, `Expected error code ${expectedCode}, got ${caught.code}: ${caught.message}`);
  };

  refuseCase({
    header: {
      axes: {
        version: 'uxml-axes/1',
        stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm' },
        source: { format: 'X', up: '+Y', map: 'X,Z,Y', plantNorth: null }
      }
    }
  }, 'AXES_MAP_WRONG');

  refuseCase({
    header: {
      axes: {
        version: 'uxml-axes/1',
        stored: { id: 'PSI116_XYZ_MM', up: '+Y', unit: 'mm' },
        source: { format: 'X', up: '+Y', map: 'X,-Z,Y', plantNorth: null }
      }
    }
  }, 'AXES_STORED_NOT_Z_UP');

  refuseCase({
    header: {
      axes: {
        version: 'uxml-axes/2',
        stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm' },
        source: { format: 'X', up: '+Z', map: 'X,Y,Z', plantNorth: null }
      }
    }
  }, 'AXES_VERSION_UNKNOWN');

  refuseCase({
    header: { projectId: 'FROM_INPUTXML' },
    sources: [{ id: 'S1', format: 'CAESARII_INPUTXML' }]
  }, 'AXES_MISSING_INPUTXML');
}

console.log('5) Kept unchanged on open/save & non-blocking not-understood restraints...');
{
  const customAxes = UxmlAxes.axesBlock('CII 11.0', '+Y', '-Z');
  const limitStopRow = { kind: 'LIMITSTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false };
  const badGuideRow = { kind: 'GUIDE', frame: 'GLOBAL', direction: 'X', unilateral: false };
  const xml = buildUxmlXml({
    header: { projectId: 'KEEP', unknownCustomField: { tag: 'PRESERVE-ME', rev: 7 }, axes: customAxes },
    components: [
      { id: 'P1', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 150, derived: { engineeringGeometry: { odMm: 168.3 } }, segmentIds: ['S1'] },
      { id: 'P2', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 150, derived: { engineeringGeometry: { odMm: 168.3 } }, segmentIds: ['S2'] }
    ],
    anchors: [
      { id: 'A1', point: { x: 0, y: 0, z: 0 } },
      { id: 'A2', point: { x: 1000, y: 0, z: 0 } },
      { id: 'A3', point: { x: 2000, y: 0, z: 0 } },
      { id: 'AS1', point: { x: 500, y: 0, z: 0 } },
      { id: 'AS2', point: { x: 1000, y: 0, z: 0 } },
      { id: 'AS3', point: { x: 1500, y: 0, z: 0 } }
    ],
    segments: [
      { id: 'S1', componentId: 'P1', startAnchorId: 'A1', endAnchorId: 'A2', bore: 150 },
      { id: 'S2', componentId: 'P2', startAnchorId: 'A2', endAnchorId: 'A3', bore: 150 }
    ],
    supports: [
      {
        id: 'SUP_LIMITSTOP',
        supportAnchorId: 'AS1',
        hostCandidates: [{ componentId: 'P1', segmentId: 'S1', stationMm: 500.1234567, confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: limitStopRow
      },
      {
        id: 'SUP_BAD_ROW',
        supportAnchorId: 'AS2',
        hostCandidates: [{ componentId: 'P1', segmentId: 'S1', stationMm: 1000, confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: badGuideRow
      },
      {
        id: 'SUP_MULTI_HOST',
        supportAnchorId: 'AS3',
        hostCandidates: [
          { componentId: 'P1', segmentId: 'S1', confidence: 'EXPLICIT_ENGINEERING' },
          { componentId: 'P2', segmentId: 'S2', confidence: 'EXACT_SOURCE' }
        ],
        restraint: { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }
      }
    ]
  });

  const res = convertInputXmlToRvmAtt(xml, { filename: 'kept_and_not_understood.uxml' });
  assert.equal(res.audit.componentCount, 2, 'Invalid/unknown restraint rows must not block rest of file');
  assert.equal(res.model.restraints.length, 3);
  assert.ok(res.model.restraints.every((r) => r.notUnderstood && r.family === 'UNKNOWN_RESTRAINT'));
  assert.equal(res.model.restraints[0].hostStationMm, 500.1234567, 'stationMm must not be rounded');
  assert.equal(res.graphicProtocol.summary.popupRequiredCount, 3);

  const savedXml = serializeNativeUxmlXml(res.model.rawUxml);
  const reloaded = parseNativeUxmlXml(savedXml);
  assert.deepEqual(reloaded.header.axes, customAxes, 'header.axes preserved unchanged');
  assert.deepEqual(reloaded.header.unknownCustomField, { tag: 'PRESERVE-ME', rev: 7 }, 'Unknown header fields preserved unchanged');
  assert.deepEqual(reloaded.supports[0].restraint, limitStopRow, 'LIMITSTOP row preserved unchanged');
}

console.log('6) Skewed pipe guide, 45-deg sloped rest (+Z only), two-way/one-way/CUSTOM restraints...');
{
  const xml = buildUxmlXml({
    header: { axes: UxmlAxes.axesBlock('CII 11.0', '+Z') },
    components: [
      { id: 'P_SKEW', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 200, derived: { engineeringGeometry: { odMm: 219.1 } }, segmentIds: ['S_SKEW'] },
      { id: 'P_SLOPE', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L2', bore: 200, derived: { engineeringGeometry: { odMm: 219.1 } }, segmentIds: ['S_SLOPE'] }
    ],
    anchors: [
      { id: 'A1', point: { x: 0, y: 0, z: 0 } },
      { id: 'A2', point: { x: 1000, y: 1000, z: 0 } },
      { id: 'A3', point: { x: 0, y: 0, z: 0 } },
      { id: 'A4', point: { x: 1000, y: 0, z: 1000 } },
      { id: 'AS_G', point: { x: 500, y: 500, z: 0 } },
      { id: 'AS_R', point: { x: 500, y: 0, z: 500 } },
      { id: 'AS_C', point: { x: 250, y: 250, z: 0 } },
      { id: 'AS_ZN', point: { x: 750, y: 750, z: 0 } }
    ],
    segments: [
      { id: 'S_SKEW', componentId: 'P_SKEW', startAnchorId: 'A1', endAnchorId: 'A2', bore: 200 },
      { id: 'S_SLOPE', componentId: 'P_SLOPE', startAnchorId: 'A3', endAnchorId: 'A4', bore: 200 }
    ],
    supports: [
      {
        id: 'G_SKEW', supportAnchorId: 'AS_G',
        hostCandidates: [{ componentId: 'P_SKEW', segmentId: 'S_SKEW', confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }
      },
      {
        id: 'R_SLOPE', supportAnchorId: 'AS_R',
        hostCandidates: [{ componentId: 'P_SLOPE', segmentId: 'S_SLOPE', confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: { kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true }
      },
      {
        id: 'C_SKEW', supportAnchorId: 'AS_C',
        hostCandidates: [{ componentId: 'P_SKEW', segmentId: 'S_SKEW', confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: { kind: 'RESTRAINT', frame: 'GLOBAL', direction: 'CUSTOM', vector: { x: 0.6, y: -0.8, z: 0 }, unilateral: false }
      },
      {
        id: 'R_ZMINUS', supportAnchorId: 'AS_ZN',
        hostCandidates: [{ componentId: 'P_SKEW', segmentId: 'S_SKEW', confidence: 'EXPLICIT_ENGINEERING' }],
        restraint: { kind: 'RESTRAINT', frame: 'GLOBAL', direction: 'Z-', unilateral: true }
      }
    ]
  });

  const res = convertInputXmlToRvmAtt(xml, { filename: 'skew_slope_restraints.uxml' });
  const supGroup = res.exportModel.root.children.find((c) => c.attributes?.ROLE === 'SUPPORTS_RESTRAINTS');

  const guideNode = supGroup.children.find((n) => n.attributes?.PHYSICAL_SUPPORT_ID === 'G_SKEW');
  const guideDir = guideNode.primitives.find((p) => p.kind === 'snout')?.direction;
  approx(Math.abs(guideDir[0]), Math.SQRT1_2, 1e-3, 'Skewed 45deg horizontal pipe guide X');
  approx(Math.abs(guideDir[1]), Math.SQRT1_2, 1e-3, 'Skewed 45deg horizontal pipe guide Y');
  approx(guideDir[2], 0, 1e-3, 'Skewed guide stays horizontal Z=0');

  const slopeRestNode = supGroup.children.find((n) => n.attributes?.PHYSICAL_SUPPORT_ID === 'R_SLOPE');
  const slopeRestHead = slopeRestNode.primitives.find((p) => p.kind === 'snout');
  approxVec(slopeRestHead.direction, [0, 0, 1], 1e-3, 'Sloped 45deg pipe REST stays strictly vertical +Z');

  const customNode = supGroup.children.find((n) => n.attributes?.PHYSICAL_SUPPORT_ID === 'C_SKEW');
  assert.equal(customNode.primitives.filter((p) => p.kind === 'snout').length, 2, 'Two-way CUSTOM emits 2 opposed arrows');

  const zMinusNode = supGroup.children.find((n) => n.attributes?.PHYSICAL_SUPPORT_ID === 'R_ZMINUS');
  const zMinusHead = zMinusNode.primitives.find((p) => p.kind === 'snout');
  approxVec(zMinusHead.direction, [0, 0, -1], 1e-3, 'Z- one-way pushes downward (-Z) from top wall');
  assert.equal(res.graphicProtocol.summary.popupRequiredCount, 0);
}

console.log('7) CLI --write-uxml end-to-end check on WT01_C2.uxml...');
{
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), '3dm2-uxml-cli-'));
  try {
    execFileSync(process.execPath, ['bin/convert.mjs', 'samples/WT01_C2.uxml', '--out', tmpOut, '--write-uxml', '--svg', 'iso_z_up', '--sheet'], { encoding: 'utf8' });
    const normXml = fs.readFileSync(path.join(tmpOut, 'WT01_C2.normalized.uxml'), 'utf8');
    const doc = parseNativeUxmlXml(normXml);
    assert.deepEqual(UxmlAxes.problems(doc), []);
    assert.equal(detectSourceType(normXml, 'WT01_C2.normalized.uxml').kind, 'uxml');
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
}

console.log('✅ All uxml-axes/1 adoption contract tests passed.');
