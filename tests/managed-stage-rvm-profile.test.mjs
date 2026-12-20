import assert from 'node:assert/strict';

import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { bmCiiManagedStageRvmExpectations } from '../scripts/managed-stage-bm-cii-rvm-expectations.mjs';
import { createBmCiiManagedStageFixture } from './managed-stage-bm-cii-profile-fixture.mjs';

const result = convertManagedStageJsonToRvmAtt(JSON.stringify(createBmCiiManagedStageFixture()), {
  strictAuditExpectations: bmCiiManagedStageRvmExpectations()
});

assert.equal(result.audit.managedStageStrictGate.ok, true);
assert.equal(result.audit.managedStageTopologyProofGate.ok, true);
assert.equal(result.audit.processingConfig.excludeBendsWhileProcessingInputXmlBasedJson, false);
assert.equal(result.audit.inputXmlBendExclusionAudit.enabled, false);
assert.equal(result.audit.inputXmlNodeLocalElbowAudit.enabled, false);
assert.equal(result.audit.rvmPrimitivePayloadContract.schema, 'ManagedStageRvmPrimitivePayloadContract.v3');
assert.deepEqual(result.audit.rvmPrimitivePayloadContract.allowedPrimitiveCodes, [1, 2, 4, 7, 8, 9]);
assert.deepEqual(result.audit.primitiveHistogram, { 4: 7, 7: 6, 8: 155, 9: 18 });
assert.equal(result.audit.chunkHierarchy.cntbCount, 56);
assert.equal(result.audit.chunkHierarchy.primCount, 186);
assert.equal(result.audit.stitchManifest.geometryPrimitiveCount, 94);
assert.equal(result.audit.stitchManifest.supportOverlayPrimitiveCount, 92);
assert.equal(result.audit.stitchManifest.primitiveCodeHistogram[4], 7);
assert.equal(result.audit.stitchManifest.primitiveCodeHistogram[7], 6);
assert.equal(result.audit.stitchManifest.primitiveCodeHistogram[8], 155);
assert.equal(result.audit.stitchManifest.primitiveCodeHistogram[9], 18);
assert.deepEqual(result.audit.supportRvmExportAudit.supportPrimitiveCodeHistogram, { 8: 80, 9: 12 });

const componentAudit = result.exportModel.audit.componentPrimitiveSymbolExportAudit;
assert.equal(componentAudit.schema, 'ManagedStageComponentPrimitiveRvmExport.v1');
assert.ok(componentAudit.flangeNodeCount >= 8);
assert.equal(componentAudit.valveNodeCount, 6);
assert.equal(componentAudit.supportPrimitiveCount, 92);
assert.ok(componentAudit.weldNeckFlangePrimitiveCount >= 12);
assert.equal(componentAudit.ballValvePrimitiveCount, 30);

const geometryPrimitives = result.audit.stitchManifest.elements.flatMap((element) => element.primitives);
assert.equal(geometryPrimitives.filter((primitive) => primitive.kind === 'elbow').length, 7);
assert.equal(geometryPrimitives.filter((primitive) => primitive.kind === 'snout').length, 6);
assert.equal(geometryPrimitives.filter((primitive) => primitive.kind === 'sphere').length, 6);
assert.equal(geometryPrimitives.filter((primitive) => primitive.kind === 'cylinder').length, 75, '68 in fittings and pipes, 7 straight runs leading into the bends');
assert.equal(result.audit.stitchManifest.supportOverlayPrimitives.every((primitive) => ['cylinder', 'sphere'].includes(primitive.kind)), true, 'pins, bars and arrows');
assert.equal(result.audit.rvmGeometryAudit.ok, true);
assert.equal(result.audit.torusOrientationAssumptions.length, 7);
assert.equal(result.audit.genericInputXmlBendAssumptions.length, 7, 'the straight runs leading into the bends');
assert.equal(result.audit.genericInputXmlNodeLocalElbowAssumptions.length, 0);

console.log('Managed-stage BM_CII RVM export emits code-4 bends plus flange snouts, valve spheres and support pins');
