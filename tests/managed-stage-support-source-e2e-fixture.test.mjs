import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ISONOTE_SUPPORT_SOURCE_OVERLAY_ROOT,
  STAGED_JSON_SUPPORT_SOURCE_OVERLAY_ROOT,
  applyManagedStageSupportSourcePreview
} from '../src/managed-stage-support-source-preview-bridge.js';
import {
  MANAGED_STAGE_SUPPORT_MAPPER_PRESET_IDS,
  MANAGED_STAGE_SUPPORT_SOURCE_MODES
} from '../src/managed-stage-support-mapper-config.js';

const mapperConfig = {
  mapperPresetId: MANAGED_STAGE_SUPPORT_MAPPER_PRESET_IDS.STAGED_JSON_GENERIC,
  axisBasis: {
    axes: {
      '-X': { engineeringDirection: 'NORTH', canvasAxis: '+Z' }
    }
  }
};

function makePipe({ fromNode = '10', toNode = '20', apos = { x: 0, y: 0, z: 0 }, lpos = { x: 1000, y: 0, z: 0 } } = {}) {
  const pipe = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  pipe.name = `PIPE_${fromNode}_TO_${toNode}`;
  pipe.userData = {
    TYPE: 'MANAGED_STAGE_RAW_PREVIEW',
    primitiveKind: 'raw-staged-source-line',
    stagedType: 'PIPE',
    dtxr: 'PIPE',
    rawType: 'PIPE',
    sourceName: pipe.name,
    sourcePath: `/BRANCH/${pipe.name}`,
    fromNode,
    toNode,
    sourceAposMm: apos,
    sourceLposMm: lpos,
    attrs: { OUTSIDE_DIAMETER_MM: '100' }
  };
  return pipe;
}

function findOverlay(scene, name) {
  return scene.children.find((child) => child.name === name) || null;
}

function findSupportByFamily(overlay, family) {
  return overlay?.children.find((child) => child.userData?.supportVisual?.family === family) || null;
}

const isonoteScene = new THREE.Scene();
isonoteScene.add(makePipe());
const isonoteText = 'NODE,ISONOTE\n20,"/PS-E2E-ISONOTE:ISONOTE LINE STOP AXIS -X GAP 2mm"';
const isonoteResult = applyManagedStageSupportSourcePreview(isonoteScene, {
  sourceMode: 'isonote',
  isonoteText,
  mapperConfig: {
    ...mapperConfig,
    mapperPresetId: MANAGED_STAGE_SUPPORT_MAPPER_PRESET_IDS.ISONOTE_GENERIC
  }
});
assert.equal(isonoteResult.status, MANAGED_STAGE_SUPPORT_SOURCE_MODES.ISONOTE);
assert.equal(isonoteResult.diagnostics.sourceMode, MANAGED_STAGE_SUPPORT_SOURCE_MODES.ISONOTE);
assert.equal(isonoteResult.diagnostics.stagedJsonSymbolCount, 0);
assert.equal(isonoteResult.diagnostics.isonoteSymbolCount, 1);
assert.equal(isonoteResult.diagnostics.activeSourceExclusive, true);
assert.equal(isonoteResult.diagnostics.axisBasisAppliedCount, 1);
assert.equal(isonoteResult.diagnostics.supportCanvasAxisHistogram['+Z'], 1);
assert.equal(isonoteResult.diagnostics.gapCarryForwardViolationCount, 0);
assert.equal(Boolean(findOverlay(isonoteScene, STAGED_JSON_SUPPORT_SOURCE_OVERLAY_ROOT)), false);
const isonoteOverlay = findOverlay(isonoteScene, ISONOTE_SUPPORT_SOURCE_OVERLAY_ROOT);
assert.ok(isonoteOverlay, 'ISONOTE-only mode should create the ISONOTE overlay');
assert.equal(isonoteOverlay.children.length, 1);
const isonoteLineStop = findSupportByFamily(isonoteOverlay, 'LINE_STOP');
assert.ok(isonoteLineStop, 'ISONOTE fixture should emit the mapped line-stop support');
assert.equal(isonoteLineStop.userData.isonoteMapperRecord.axis.sourceAxis, '-X');
assert.equal(isonoteLineStop.userData.isonoteMapperRecord.axis.canvasAxis, '+Z');
assert.equal(isonoteLineStop.userData.supportVisual.explicitAxis.axis, 'Z');
assert.equal(isonoteLineStop.userData.supportVisual.explicitAxis.sign, '+');
assert.equal(isonoteLineStop.userData.supportVisual.gapMm, 2);
assert.equal(isonoteLineStop.userData.supportVisual.gapVisualSeparationMm, 20);

const offResult = applyManagedStageSupportSourcePreview(isonoteScene, { sourceMode: 'off' });
assert.equal(offResult.status, MANAGED_STAGE_SUPPORT_SOURCE_MODES.OFF);
assert.equal(offResult.diagnostics.sourceMode, MANAGED_STAGE_SUPPORT_SOURCE_MODES.OFF);
assert.equal(offResult.diagnostics.supportSymbolCount, 0);
assert.equal(offResult.diagnostics.supportRulePreviewRows.length, 0);
assert.equal(offResult.diagnostics.pass, true);
assert.equal(Boolean(findOverlay(isonoteScene, ISONOTE_SUPPORT_SOURCE_OVERLAY_ROOT)), false);
assert.equal(Boolean(findOverlay(isonoteScene, STAGED_JSON_SUPPORT_SOURCE_OVERLAY_ROOT)), false);

console.log('managed-stage-support-source-e2e-fixture tests passed');
