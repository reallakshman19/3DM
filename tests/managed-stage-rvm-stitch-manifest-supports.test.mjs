import assert from 'node:assert/strict';

import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { bmCiiManagedStageRvmExpectations } from '../scripts/managed-stage-bm-cii-rvm-expectations.mjs';
import { assertManagedStageRvmAuditGate } from '../src/managed-stage-rvm-audit-gate.js';
import { createBmCiiManagedStageFixture } from './managed-stage-bm-cii-profile-fixture.mjs';

const result = convertManagedStageJsonToRvmAtt(JSON.stringify(createBmCiiManagedStageFixture()), {
  strictAuditExpectations: bmCiiManagedStageRvmExpectations()
});

const manifest = result.audit.stitchManifest;
assert.equal(result.audit.managedStageStrictGate.ok, true);
assert.equal(manifest.supportOverlayPrimitiveCount, 92);
assert.deepEqual(manifest.supportOverlayAllowedPrimitiveCodes, [2, 8, 9]);
assert.equal(manifest.supportOverlayPrimitives.filter((primitive) => primitive.emittedCode === 1).length, 0);
assert.equal(manifest.supportOverlayPrimitives.filter((primitive) => primitive.kind === 'pyramid').length, 0);
assert.equal(manifest.supportOverlayPrimitives.filter((primitive) => primitive.emittedCode === 8).length, 80);
assert.ok(manifest.supportOverlayPrimitives.every((primitive) => primitive.expectedCode === primitive.emittedCode));
assert.deepEqual(result.audit.primitiveHistogram, { 4: 7, 7: 6, 8: 155, 9: 18 });
assert.deepEqual(result.audit.supportRvmExportAudit.supportPrimitiveCodeHistogram, { 8: 80, 9: 12 });
const support = result.audit.supportRvmExportAudit;
assert.equal(support.supportConePrimitiveCount, 0);
assert.equal(support.supportMaxClusterOffsetMm, 0, 'markers stay on their support point');
assert.equal(support.supportMaxPrimitiveSpanMm, 68.58, 'the arrow shaft of a 114.3 mm pipe, as drawn');
assert.equal(support.supportMaxBarRadiusMm, 17.145, 'its arrow head, as drawn');
assert.ok(support.supportMaxSpanRatio <= 1 && support.supportMaxRadiusRatio <= 0.25, 'in proportion to the pipe');

const componentAudit = result.exportModel.audit.componentPrimitiveSymbolExportAudit;
assert.equal(componentAudit.supportNodeCount, 12);
assert.ok(componentAudit.flangeNodeCount >= 8, 'BM_CII fixture must keep flange/flange-pair RVM primitive coverage');
assert.equal(componentAudit.valveNodeCount, 6);
assert.ok(componentAudit.weldNeckFlangePrimitiveCount >= 12, 'BM_CII fixture must keep weld-neck flange primitive coverage');
assert.equal(componentAudit.ballValvePrimitiveCount, 30);
assert.equal(manifest.geometryPrimitiveCount, 94);
assert.equal(manifest.primitiveCount, 186);

// The limits follow the support scale, and still catch a marker out of proportion to its pipe.
const convert = (text, options = {}) => convertManagedStageJsonToRvmAtt(text, options).audit;
const source = JSON.stringify(createBmCiiManagedStageFixture());
assert.equal(convert(source, { supportScale: 4 }).managedStageStrictGate.ok, true);
const tooBig = structuredClone(result.audit);
tooBig.supportRvmExportAudit.supportMaxSpanRatio = 1.2;
assert.throws(() => assertManagedStageRvmAuditGate(tooBig), /supportMaxSpanRatio: expected <= 1/);

// A support of no known kind gets a warning plate, a box; piping never does.
const unknown = convert(source.replace(/\bREST\b/g, 'Y'));
assert.equal(unknown.primitiveHistogram[2], 7);
assert.equal(unknown.managedStageStrictGate.ok, true);
assert.equal(unknown.rvmGeometryAudit.ok, true);
const boxInPiping = structuredClone(unknown);
boxInPiping.primitiveHistogram[2] += 1;
assert.throws(() => assertManagedStageRvmAuditGate(boxInPiping), /only supports may use/);

console.log('managed-stage stitch manifest covers the piping and its support markers');
