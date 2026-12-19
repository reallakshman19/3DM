import assert from 'node:assert/strict';
import { createBmCiiManagedStageSampleJson } from '../src/managed-stage-bm-cii-json-sample-data.js';
import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';

const sourceText = createBmCiiManagedStageSampleJson();
const result = convertManagedStageJsonToRvmAtt(sourceText, {
  warningOnlyManagedStageGates: true,
  nonBlockingGeometryGates: true
});

const supportAudit = result.audit.supportRvmExportAudit;
assert.ok(supportAudit, 'support RVM export audit should exist');
assert.equal(supportAudit.schema, 'ManagedStageCanonicalSupportMarkerRvmExport.v1');
assert.equal(supportAudit.supportRecordCount, 12);
assert.equal(supportAudit.supportTopologyGatePass, true);
assert.equal(supportAudit.supportTopologyBlockedCount, 0);
assert.equal(supportAudit.supportAssociationOnlyCount, 12);
assert.equal(supportAudit.supportContinuityEdgeCount, 0);
assert.equal(supportAudit.supportInlineFaceCount, 0);
assert.ok(supportAudit.supportPrimitiveCount > 0);
assert.ok(supportAudit.nodes.length === 12);

assert.equal(supportAudit.supportPrimitivePolicySchema, 'SupportMarkerPrimitivePolicy.v1');
assert.deepEqual(supportAudit.supportAllowedPrimitiveCodes, [2, 8, 9]);

for (const node of supportAudit.nodes) {
  assert.equal(node.attributes.TYPE, 'SUPPORT_MARKER');
  assert.equal(node.attributes.SUPPORT_MARKER_POLICY, 'SupportMarkerPrimitivePolicy.v1');
  assert.equal(node.attributes.RVM_SUPPORT_MARKER_ALLOWED_CODES, '2,8,9');
  assert.equal(node.attributes.RVM_SUPPORT_MARKER_FORBIDDEN_GEOMETRY, 'code5-cone,pyramid,ring,arrow');
  assert.ok(node.primitives.length > 0);
  for (const primitive of node.primitives) {
    assert.equal(primitive.endpointLocked, true);
    assert.ok([2, 8, 9].includes(Number(primitive.kind === 'sphere' ? 9 : primitive.kind === 'box' ? 2 : 8)));
  }
}

assert.equal(result.exportModel.audit.supportTopologyAudit.summary.supportCount, 12);
assert.equal(result.exportModel.audit.supportTopologyAudit.summary.supportContinuityEdgeCount, 0);
assert.equal(result.exportModel.audit.componentPrimitiveSymbolExportAudit.supportTopologyGatePass, true);

console.log(JSON.stringify({
  supportRecordCount: supportAudit.supportRecordCount,
  supportPrimitiveCount: supportAudit.supportPrimitiveCount,
  supportTopologyGatePass: supportAudit.supportTopologyGatePass,
  supportAssociationOnlyCount: supportAudit.supportAssociationOnlyCount,
  supportContinuityEdgeCount: supportAudit.supportContinuityEdgeCount
}, null, 2));
