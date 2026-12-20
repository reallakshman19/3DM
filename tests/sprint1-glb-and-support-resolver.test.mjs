import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import {
  DEFAULT_GLB_SCENE_SCALE,
  buildScaledGlbExportScene,
  exportDefaultThreeSceneToGlbBuffer
} from '../src/glb-scene-exporter.js';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { createRvmPreviewScene, createGraphicProtocolPreviewScene } from '../src/rvm-preview.js';
import {
  applySupportOverridesToModel,
  renderGraphicIrToSvg
} from '../src/graphic-mapping/index.js';
import { buildSupportResolutionSectionHtml } from '../src/support-resolution-ui-helper.js';

function parseGlbJsonChunk(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  assert.equal(view.getUint32(0, true), 0x46546c67, 'GLB magic must be glTF');
  assert.equal(view.getUint32(4, true), 2, 'GLB version must be 2');
  const jsonLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  assert.equal(chunkType, 0x4e4f534a, 'First GLB chunk must be JSON');
  const jsonBytes = new Uint8Array(arrayBuffer, 20, jsonLength);
  return JSON.parse(new TextDecoder().decode(jsonBytes));
}

// 1. Sprint 1A: Metric GLB Export (0.001 scale) for UXML & StagedJSON without mutating source scene
const uxmlText = readFileSync(new URL('../samples/WT01_C2.uxml', import.meta.url), 'utf8');
const uxmlResult = await convertInputXmlToRvmAtt(uxmlText, { sourceName: 'WT01_C2.uxml' });
const uxmlPreview = createRvmPreviewScene(uxmlResult.exportModel, { recenter: false, showIsonoteBoards: true });
const origPos = uxmlPreview.position.clone();
const origScale = uxmlPreview.scale.clone();

const uxmlGlbBuffer = await exportDefaultThreeSceneToGlbBuffer(uxmlPreview, { sceneScale: DEFAULT_GLB_SCENE_SCALE });
assert.equal(DEFAULT_GLB_SCENE_SCALE, 0.001);
assert.ok(uxmlGlbBuffer instanceof ArrayBuffer && uxmlGlbBuffer.byteLength > 10000);
assert.ok(uxmlPreview.position.equals(origPos), 'GLB export must not mutate preview position');
assert.ok(uxmlPreview.scale.equals(origScale), 'GLB export must not mutate preview scale');

const uxmlGltf = parseGlbJsonChunk(uxmlGlbBuffer);
const scaleRootNode = (uxmlGltf.nodes || []).find((n) => n.name === 'GLB_UNIT_SCALE_ROOT');
assert.ok(scaleRootNode, 'GLB must include GLB_UNIT_SCALE_ROOT node');
const diagScale = scaleRootNode.scale || [scaleRootNode.matrix?.[0], scaleRootNode.matrix?.[5], scaleRootNode.matrix?.[10]];
assert.deepEqual(diagScale, [0.001, 0.001, 0.001]);

const protocolScene = createGraphicProtocolPreviewScene(uxmlResult.graphicProtocol.items);
const protocolGlb = await exportDefaultThreeSceneToGlbBuffer(protocolScene, { sceneScale: 0.001 });
assert.equal(new DataView(protocolGlb).getUint32(0, true), 0x46546c67);

const stagedText = readFileSync(new URL('../src/BM_CII_INPUT_managed_stage.json', import.meta.url), 'utf8');
const stagedResult = convertManagedStageJsonToRvmAtt(stagedText);
const stagedPreview = createRvmPreviewScene(stagedResult.exportModel, { recenter: false });
const stagedGlb = await exportDefaultThreeSceneToGlbBuffer(stagedPreview, { sceneScale: 0.001 });
assert.ok(stagedGlb.byteLength > 10000);
assert.equal(new DataView(stagedGlb).getUint32(0, true), 0x46546c67);

const wrappedTest = buildScaledGlbExportScene(THREE, protocolScene, 0.001);
assert.equal(wrappedTest.userData.unitName, 'metre');

// 2. Sprint 1B: Interactive Support Override Resolution across InputXML, UXML, StagedJSON, & UI
const unresolvedModel = {
  sourceKind: 'InputXML',
  elements: [
    { id: 'P1', type: 'PIPE', fromNode: '10', toNode: '20', from: [0, 0, 0], to: [1200, 0, 0], props: { odMm: 114.3, wtMm: 6.02 } }
  ],
  restraints: [
    {
      id: '10:SINGLE_AXIS',
      node: '10',
      typeCode: '1',
      family: 'AXIS_RESTRAINT_UNRESOLVED',
      direction: 'X',
      sign: 'UNKNOWN',
      popupRequired: true,
      warningText: 'SINGLE AXIS X requires + or - sign'
    }
  ]
};
const { model: resolvedModel, applied } = applySupportOverridesToModel(unresolvedModel, {
  '10:SINGLE_AXIS': { resolvedSign: '-', resolvedAxis: 'X' }
});
assert.equal(applied.length, 1);
assert.equal(resolvedModel.restraints[0].family, 'AXIS_RESTRAINT');
assert.equal(resolvedModel.restraints[0].axis, '-X');
assert.equal(resolvedModel.restraints[0].sign, '-');
assert.equal(resolvedModel.restraints[0].popupRequired, false);
assert.equal(resolvedModel.restraints[0].userOverridden, true);

// UXML spring override updates popupRequiredCount 1 -> 0 across RVM, ATT, and SVG
assert.equal(uxmlResult.graphicProtocol.summary.popupRequiredCount, 1);
const springIr = uxmlResult.graphicProtocol.items.find((item) => item.kind === 'SUPPORT' && item.popupRequired);
assert.ok(springIr);
const uxmlResolved = await convertInputXmlToRvmAtt(uxmlText, {
  sourceName: 'WT01_C2.uxml',
  supportOverrides: {
    [springIr.id]: { resolvedFamily: 'REST' }
  }
});
assert.equal(uxmlResolved.graphicProtocol.summary.popupRequiredCount, 0);
assert.equal(uxmlResolved.audit.supportOverridesApplied.length, 1);
assert.match(uxmlResolved.att, /USER_OVERRIDDEN := 'true'/);
const svgResolved = renderGraphicIrToSvg(uxmlResolved.graphicProtocol.items, { view: 'iso_z_up' });
assert.match(svgResolved, /<svg\b/);

// StagedJSON override updates support & ATT USER_OVERRIDDEN
const firstMarker = stagedResult.sourceContract.supports[0];
const stagedOverridden = convertManagedStageJsonToRvmAtt(stagedText, {
  supportOverrides: {
    [firstMarker.supportMarkerId]: { resolvedFamily: 'LINE_STOP', resolvedSign: '+', resolvedAxis: 'X' }
  }
});
assert.equal(stagedOverridden.audit.supportOverridesApplied.length, 1);
assert.match(stagedOverridden.att, /USER_OVERRIDDEN := 'true'/);

// UI Helper renders disambiguation buttons for unresolved supports + Reset when overridden
const unresolvedHtml = buildSupportResolutionSectionHtml({
  TYPE: 'SUPPORT_RESTRAINT',
  ID: '10:SINGLE_AXIS',
  NODE: '10',
  DIRECTION: 'X',
  POPUP_REQUIRED: 'true',
  WARNING_TEXT: 'SINGLE AXIS X requires + or - sign'
});
assert.match(unresolvedHtml, /data-support-override-btn="1"/);
assert.match(unresolvedHtml, /data-resolved-sign="\+"/);
assert.match(unresolvedHtml, /data-resolved-sign="-"/);
assert.match(unresolvedHtml, /\+X Axis/);
assert.match(unresolvedHtml, /-X Axis/);
assert.match(unresolvedHtml, /open/);

const overriddenHtml = buildSupportResolutionSectionHtml({
  TYPE: 'SUPPORT_MARKER',
  SUPPORT_MARKER_ID: 'SUPPORT_MARKER/stagedJson/35/REST/0',
  NODE: '35',
  USER_OVERRIDDEN: 'true',
  POPUP_REQUIRED: 'false'
});
assert.match(overriddenHtml, /data-support-override-reset="1"/);
assert.match(overriddenHtml, /Reset Override/);

console.log('sprint1-glb-and-support-resolver.test.mjs: all assertions passed');
