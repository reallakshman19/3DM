import { writeAtt } from './att-writer.js';
import { assertRvmChunkHierarchy } from './rvm-chunk-hierarchy-validator.js';
import { buildRvmAxisBasis, normalizeRvmAxisBasis } from './rvm-axis-basis-policy.js';
import { assertRvmMaterialLayerContract } from './rvm-material-layer-contract.js';
import { assertRvmMaterialTableContract } from './rvm-material-table-contract.js';
import { scanRvmPrimitivePayloads } from './rvm-primitive-payload-decoder.js';
import { auditManagedStageRvmPayloadSemantics } from './managed-stage-rvm-payload-semantics-audit.js';
import { auditManagedStageRvmGeometry } from './managed-stage-rvm-geometry-audit.js';
import { auditManagedStageRvmElbows } from './managed-stage-rvm-elbow-audit.js';
import { auditManagedStageRvmVisualGapWarnings } from './managed-stage-rvm-visual-gap-warning-audit.js';
import { summarizeManagedStageRvmAudit } from './managed-stage-rvm-audit-summary.js';
import { writeRvm } from './rvm-writer.js';
import { evaluateRvmCode4ElbowEmissionCandidate } from './rvm-code4-elbow-emission-candidate-policy.js';
import { assertManagedStageRvmAuditGate } from './managed-stage-rvm-audit-gate.js';
import { assertManagedStageTopologyProofGate } from './managed-stage-topology-audit-gate.js';
import { buildManagedStageRvmExportModel } from './managed-stage-rvm-export-model.js';
import { parseManagedStageProfile } from './managed-stage-profile-parser.js';
import { parseStagedJsonSourceContract } from './stagedjson-source-contract.js';
import { auditManagedStageTopology } from './managed-stage-topology-audit.js';
import {
  applyManagedStageSupportBasisToContract,
  resolveManagedStageSupportBasisOptions
} from './managed-stage-support-basis-contract.js';
import {
  assertManagedStageRvmStitchManifest,
  buildManagedStageRvmStitchManifest
} from './managed-stage-rvm-stitch-manifest.js';
import { applyRvmPostAxisTransform } from './rvm-post-axis-transform.js';
import { exportModelToGraphicIrList } from './graphic-mapping/model-bridge.js';
import { applySupportOverridesToStagedContract } from './graphic-mapping/support-overrides.js';

export const MANAGED_STAGE_CODE4_RVM_OPTIONS = Object.freeze({
  experimentalRvmPrimitiveCodes: ['code4-elbow'],
  allowExperimentalCode4ElbowEmission: true,
  allowManagedStageCode4Elbows: true,
  excludeBendsWhileProcessingInputXmlBasedJson: false
});

export function convertManagedStageJsonToRvmAtt(sourceText, options = {}) {
  const profile = parseManagedStageProfile(sourceText);
  const supportBasisOptions = resolveManagedStageSupportBasisOptions(options);
  const rawSourceContract = parseStagedJsonSourceContract(sourceText, {
    filename: options.filename || options.sourceName || profile.source || '',
    isonoteText: supportBasisOptions.isonoteText || '',
    supportMapperConfig: supportBasisOptions.supportMapperConfig || {}
  });
  const basisSourceContract = applyManagedStageSupportBasisToContract(rawSourceContract, supportBasisOptions);
  const { sourceContract, applied: supportOverridesApplied } = applySupportOverridesToStagedContract(basisSourceContract, options.supportOverrides);
  const topology = auditManagedStageTopology(profile.geometryRecords);
  const writerOptions = {
    ...MANAGED_STAGE_CODE4_RVM_OPTIONS,
    warningOnlyManagedStageGates: true,
    nonBlockingGeometryGates: true,
    supportSourceMode: supportBasisOptions.supportSourceMode,
    supportMapperConfig: supportBasisOptions.supportMapperConfig,
    isonoteText: supportBasisOptions.isonoteText,
    sourceContract,
    ...options
  };

  const previewExportModel = buildManagedStageRvmExportModel(profile, writerOptions);
  const postAxisTransform = applyRvmPostAxisTransform(previewExportModel, writerOptions);
  const rvmExportModel = postAxisTransform.exportModel;
  writerOptions.postRvmAxisTransformAudit = postAxisTransform.audit;

  const rvm = writeRvm(rvmExportModel, writerOptions);
  const att = writeAtt(rvmExportModel);
  const primitivePayloads = scanRvmPrimitivePayloads(rvm);
  const primitivePayloadContract = assertManagedStagePrimitivePayloadCompatibility(primitivePayloads, writerOptions);
  const primitivePayloadSemanticsAudit = auditManagedStageRvmPayloadSemantics(primitivePayloads);
  const materialLayerContract = assertRvmMaterialLayerContract(rvmExportModel);
  const materialTableContract = assertRvmMaterialTableContract(rvm, materialLayerContract);
  const boundingExtentsMm = computeExportModelBoundingExtents(rvmExportModel);
  const chunkHierarchy = assertRvmChunkHierarchy(rvm, att, rvmExportModel);
  const stitchManifest = buildManagedStageRvmStitchManifest(profile, rvmExportModel, primitivePayloads);
  const rvmGeometryAudit = auditManagedStageRvmGeometry(stitchManifest, primitivePayloadSemanticsAudit);
  const torusOrientationAssumptions = collectTorusAssumptions(rvmExportModel.root);
  const rvmCode4ElbowAudit = auditManagedStageRvmElbows(torusOrientationAssumptions, primitivePayloadSemanticsAudit);
  const explicitCode4BendInvariantAudit = auditExplicitManagedStageCode4BendEmission(rvmExportModel, primitivePayloadContract, torusOrientationAssumptions);
  const rvmVisualGapWarningAudit = auditManagedStageRvmVisualGapWarnings(rvmExportModel, primitivePayloads);
  const stitchManifestGate = warningOnlyGate('ManagedStageRvmStitchManifest', () => assertManagedStageRvmStitchManifest(stitchManifest), writerOptions);
  const supportRvmExportAudit = previewExportModel.audit?.supportRvmExportAudit || null;
  const supportTopologyAudit = previewExportModel.audit?.supportTopologyAudit || null;
  const componentPrimitiveSymbolExportAudit = previewExportModel.audit?.componentPrimitiveSymbolExportAudit || null;
  const audit = {
    schema: 'ManagedStageRvmConverterAudit.v2',
    source: profile.source,
    profile: profile.profile,
    units: profile.units,
    generationMode: 'managed-stage-cylinder-torus',
    modelFlow: {
      schema: 'ManagedStageRvmModelFlow.v1',
      canvasPreviewUses: 'rawExportModel',
      rvmBinaryUses: 'rvmExportModel',
      attUses: 'rvmExportModel',
      canvasPreviewTransformed: false,
      rvmBinaryTransformed: Boolean(postAxisTransform.audit?.transformed)
    },
    supportSourceBasis: sourceContract.supportSourceBasis || null,
    reviewHierarchy: previewExportModel.audit?.reviewHierarchy || null,
    postRvmAxisTransform: postAxisTransform.audit,
    inputCounts: {
      geometryComponents: profile.geometryRecords.length,
      geometryContractsEmitted: previewExportModel.audit?.componentCount || profile.geometryRecords.length,
      geometryContractsSkipped: previewExportModel.audit?.skippedGeometryContractCount || 0,
      supportRecordsSkippedFromGeometry: profile.supportRecords.length,
      supportRecordsEmittedToRvm: supportRvmExportAudit?.supportRecordCount || sourceContract.supports?.length || 0,
      supportSourceBasis: sourceContract.supportSourceBasis || null,
      postRvmAxisTransform: postAxisTransform.audit,
      stats: profile.inputStats,
      statsRestraintsMismatch: Number(profile.inputStats?.validRestraints ?? profile.inputStats?.restraints ?? 0) !== profile.supportRecords.length
    },
    topology,
    supportTopologyAudit,
    processingConfig: previewExportModel.audit?.processingConfig || null,
    geometryContractAudit: contractAuditWithPostAxisTransform(previewExportModel.audit?.geometryContractAudit, postAxisTransform.audit),
    elbowTangentHintAudit: previewExportModel.audit?.elbowTangentHintAudit || null,
    inputXmlBendExclusionAudit: previewExportModel.audit?.inputXmlBendExclusionAudit || null,
    inputXmlNodeLocalElbowAudit: previewExportModel.audit?.inputXmlNodeLocalElbowAudit || null,
    rvmBendRecoveryAudit: previewExportModel.audit?.rvmBendRecoveryAudit || null,
    explicitCode4BendInvariantAudit,
    inputXmlBendEndpointLockAudit: previewExportModel.audit?.inputXmlBendEndpointLockAudit || null,
    inputXmlBranchFittingInferenceAudit: previewExportModel.audit?.inputXmlBranchFittingInferenceAudit || null,
    supportRvmExportAudit,
    componentPrimitiveSymbolExportAudit,
    primitiveHistogram: primitivePayloadContract.codeCounts,
    primitiveBodyLengths: primitivePayloads.map((primitive) => ({ code: primitive.code, bodyLength: primitive.bodyLength })),
    supportScale: previewExportModel.audit?.supportScale ?? 1,
    overlayIsonote: previewExportModel.audit?.overlayIsonote === true,
    isonoteBoardCount: previewExportModel.audit?.isonoteBoardCount || 0,
    rvmPrimitivePayloadSemanticsAudit: primitivePayloadSemanticsAudit,
    rvmGeometryAudit,
    rvmCode4ElbowAudit,
    rvmVisualGapWarningAudit,
    torusOrientationAssumptions,
    genericInputXmlBendAssumptions: collectGenericInputXmlBendAssumptions(rvmExportModel.root),
    genericInputXmlNodeLocalElbowAssumptions: collectGenericInputXmlNodeLocalElbowAssumptions(rvmExportModel.root),
    genericInputXmlBranchFittingAssumptions: collectGenericInputXmlBranchFittingAssumptions(rvmExportModel.root),
    exportedSupportRecords: sourceContract.supports.map((support) => ({ name: support.supportName || support.name || support.supportId, type: support.type, supportKind: support.supportFamily || support.supportKindNormalized || '', sourceMode: support.sourceMode || '', activeBasis: support.activeBasis || '', geometryEmitted: true, rvmExported: true })),
    skippedSupportRecords: skippedSupportRecordsForBasis(profile, sourceContract),
    materialLayerContract,
    materialTableContract,
    boundingExtentsMm,
    chunkHierarchy,
    stitchManifest,
    stitchManifestGate,
    rvmPrimitivePayloadContract: primitivePayloadContract,
    rvmBytes: rvm.byteLength,
    attBytes: new TextEncoder().encode(att).byteLength,
    cntbCoordinatePolicy: 'CNTB x/y/z fields are RMSS coordinate fields, not bbox fields'
  };
  audit.managedStageTopologyProofGate = warningOnlyGate('ManagedStageTopologyProofGate', () => assertManagedStageTopologyProofGate(audit, options.strictAuditExpectations || {}), writerOptions);
  audit.managedStageStrictGate = warningOnlyGate('ManagedStageRvmAuditGate', () => assertManagedStageRvmAuditGate(audit, options.strictAuditExpectations || {}), writerOptions);
  audit.rvmAuditSummary = summarizeManagedStageRvmAudit(audit);
  const graphicProtocol = exportModelToGraphicIrList({
    profile,
    sourceContract,
    exportModel: previewExportModel,
    sourceKind: 'stagedJson'
  }, {
    supportScale: options.supportScale ?? 1,
    detailTier: 'compact_5p',
    overridesPreApplied: true
  });
  audit.supportOverridesApplied = supportOverridesApplied;
  audit.graphicMappingProtocol = {
    ...graphicProtocol.summary,
    defaultSvgView: graphicProtocol.defaultSvgView,
    worldUp: graphicProtocol.worldUp
  };
  return {
    profile,
    sourceContract,
    exportModel: previewExportModel,
    previewExportModel,
    rvmExportModel,
    transformedExportModel: rvmExportModel,
    graphicProtocol,
    rvm,
    att,
    audit
  };
}

export function assertManagedStagePrimitivePayloadCompatibility(primitives = [], options = MANAGED_STAGE_CODE4_RVM_OPTIONS) {
  const codeCounts = {};
  const statusCounts = {};
  const rejected = [];
  for (const primitive of primitives) {
    const code = Number(primitive.code);
    codeCounts[code] = (codeCounts[code] || 0) + 1;
    statusCounts[primitive.compatibilityStatus || 'unknown'] = (statusCounts[primitive.compatibilityStatus || 'unknown'] || 0) + 1;
    if ([2, 7, 8, 9].includes(code) && primitive.supportedForEmission === true) continue;
    if (code === 1 && primitive.emittedKind === 'pyramid' && primitive.lengthMatchesKnownLayout) continue;
    if (code === 4 && evaluateRvmCode4ElbowEmissionCandidate(primitive, options).experimentalEmissionCandidateAllowed) continue;
    rejected.push(primitive);
  }
  if (rejected.length && options.warningOnlyManagedStageGates !== true) throw new Error(`Managed-stage RVM rejected primitive code(s): ${rejected.map((p) => p.code).join(', ')}`);
  return { schema: 'ManagedStageRvmPrimitivePayloadContract.v3', primitiveCount: primitives.length, allowedPrimitiveCodes: [1, 2, 4, 7, 8, 9], forbiddenPrimitiveCodesPresent: [5, 6, 11].filter((code) => codeCounts[code]), unsupportedPrimitivePayloadsPresent: rejected.length > 0, warningOnlyUnsupportedPrimitivePayloads: rejected.map((primitive) => ({ code: primitive.code, bodyLength: primitive.bodyLength })), codeCounts, statusCounts };
}

function auditExplicitManagedStageCode4BendEmission(exportModel = {}, primitivePayloadContract = {}, torusOrientationAssumptions = []) {
  const recoveryAudit = exportModel.audit?.rvmBendRecoveryAudit || {};
  const plans = Array.isArray(recoveryAudit.plans) ? recoveryAudit.plans : [];
  const emittedByBend = new Map();
  for (const assumption of torusOrientationAssumptions || []) {
    const key = String(assumption.element || '').replace(/_EXPLICIT_CODE4$/i, '');
    if (!key) continue;
    const current = emittedByBend.get(key) || [];
    current.push(assumption);
    emittedByBend.set(key, current);
  }
  const rows = plans.map((plan) => {
    const emitted = emittedByBend.get(plan.bendName) || [];
    return {
      bendName: plan.bendName,
      sourceElementId: plan.sourceElementId || '',
      node: plan.node,
      adjacentName: plan.adjacentName,
      turnAngleDeg: plan.turnAngleDeg,
      bendRadiusMm: plan.bendRadiusMm,
      pipeRadiusMm: plan.pipeRadiusMm,
      trimMm: plan.trimMm,
      planned: true,
      emittedCode4PrimitiveCount: emitted.length,
      status: emitted.length === 1 ? 'EMITTED_CODE4' : emitted.length > 1 ? 'DUPLICATE_CODE4' : 'MISSING_CODE4_PRIMITIVE',
      reason: emitted.length === 1 ? '' : emitted.length > 1 ? 'More than one code-4 primitive was emitted for this explicit BEND plan.' : 'A managedStageCode4BendPlan existed but no matching kind=elbow/code-4 primitive was found in the exported model/RVM histogram.'
    };
  });
  const code4Count = Number(primitivePayloadContract.codeCounts?.[4] || 0);
  const duplicateRows = rows.filter((row) => row.emittedCode4PrimitiveCount > 1);
  const missingRows = rows.filter((row) => row.emittedCode4PrimitiveCount === 0);
  return {
    schema: 'ManagedStageExplicitCode4BendInvariantAudit.v1',
    explicitBendRecordCount: Number(recoveryAudit.explicitBendCount || 0),
    plannedCode4BendCount: Number(recoveryAudit.plannedCode4BendCount || plans.length),
    emittedCode4PrimitiveCount: code4Count,
    missingCode4BendPlanCount: Number(recoveryAudit.missingCode4BendPlanCount || 0),
    missingCode4PrimitiveCount: missingRows.length,
    duplicateCode4PrimitiveCount: duplicateRows.length,
    perBendStatusRows: rows,
    issues: [
      ...(Array.isArray(recoveryAudit.issues) ? recoveryAudit.issues.map((issue) => `${issue.bendName || 'BEND'}:${issue.code || 'ISSUE'}:${issue.message || ''}`) : []),
      ...missingRows.map((row) => `${row.bendName}: ${row.reason}`),
      ...duplicateRows.map((row) => `${row.bendName}: ${row.reason}`),
      ...(code4Count !== rows.reduce((sum, row) => sum + row.emittedCode4PrimitiveCount, 0) ? [`Primitive histogram code4 count ${code4Count} does not match per-bend emitted total ${rows.reduce((sum, row) => sum + row.emittedCode4PrimitiveCount, 0)}`] : [])
    ],
    ok: Number(recoveryAudit.missingCode4BendPlanCount || 0) === 0 && missingRows.length === 0 && duplicateRows.length === 0 && code4Count === rows.length
  };
}

function collectTorusAssumptions(root) { const assumptions = []; visit(root, (node) => { for (const primitive of node.primitives || []) { if (primitive.kind === 'elbow') assumptions.push({ element: node.reviewName || node.name, primitive: primitive.name, primitiveCode: 4, bendRadiusMm: primitive.bendRadius, tubeRadiusMm: primitive.tubeRadius, sweepAngleRad: primitive.sweepAngleRad, declaredBendRadiusMm: primitive.declaredBendRadiusMm, declaredSweepAngleRad: primitive.declaredSweepAngleRad, minRadiusForChordMm: primitive.minRadiusForChordMm, radiusInflatedMm: primitive.radiusInflatedMm, endpointFitErrorMm: primitive.endpointFitErrorMm, chordLengthMm: primitive.chordLengthMm, solverState: primitive.solverState || '', orientationAssumption: primitive.orientationAssumption, tangentHintState: primitive.tangentHintState || '', tangentHintSources: primitive.tangentHintSources || null }); } }); return assumptions; }
function collectGenericInputXmlBendAssumptions(root) { const assumptions = []; visit(root, (node) => { for (const primitive of node.primitives || []) if (primitive.genericInputXmlBend) assumptions.push({ element: node.reviewName || node.name, primitive: primitive.name, primitiveCode: 8, segmentRole: primitive.genericInputXmlBendSegmentRole || '', genericBendRadiusMm: primitive.genericBendRadiusMm, genericBendTrimLengthMm: primitive.genericBendTrimLengthMm, originalBendRadiusMm: primitive.originalBendRadiusMm, startMm: primitive.startMm, endMm: primitive.endMm, sourceRouteTrimmedForNodeLocalElbow: primitive.sourceRouteTrimmedForNodeLocalElbow || false, orientationAssumption: primitive.orientationAssumption }); }); return assumptions; }
function collectGenericInputXmlNodeLocalElbowAssumptions(root) { const assumptions = []; visit(root, (node) => { for (const primitive of node.primitives || []) if (primitive.genericInputXmlNodeLocalElbow) assumptions.push({ element: node.reviewName || node.name, primitive: primitive.name, primitiveCode: 8, node: primitive.nodeLocalElbowNode, segmentIndex: primitive.nodeLocalElbowSegmentIndex, segmentCount: primitive.nodeLocalElbowSegmentCount, parentSourceContractNames: primitive.nodeLocalElbowParentSourceContractNames, startMm: primitive.startMm, endMm: primitive.endMm, orientationAssumption: primitive.orientationAssumption }); }); return assumptions; }
function collectGenericInputXmlBranchFittingAssumptions(root) { const assumptions = []; visit(root, (node) => { for (const primitive of node.primitives || []) if (primitive.genericInputXmlBranchFitting) assumptions.push({ element: node.reviewName || node.name, primitive: primitive.name, primitiveCode: 8, branchFittingClass: primitive.branchFittingClass, branchFittingNode: primitive.branchFittingNode, hostContractName: primitive.branchFittingHostContractName, startMm: primitive.startMm, endMm: primitive.endMm, orientationAssumption: primitive.orientationAssumption }); }); return assumptions; }

function skippedSupportRecordsForBasis(profile, sourceContract) {
  const basis = sourceContract.supportSourceBasis || {};
  if (!basis.suppressedSupportCount) return [];
  return (profile.supportRecords || []).slice(0, basis.suppressedSupportCount).map((record, index) => ({
    name: record.name || `SUPPORT_${index + 1}`,
    type: record.type || '',
    reason: basis.suppressionReason || 'support-basis-suppressed',
    activeBasis: basis.activeBasis || ''
  }));
}

function contractAuditWithPostAxisTransform(contractAudit, postAxisTransform) {
  if (!contractAudit || typeof contractAudit !== 'object') return contractAudit;
  return {
    ...contractAudit,
    postRvmAxisTransformAppliedAfterExportModel: Boolean(postAxisTransform?.transformed),
    postRvmAxisTransformPreset: postAxisTransform?.presetId || '',
    postRvmAxisTransformMatrix: postAxisTransform?.matrixSummary || '',
    postRvmAxisTransformAffectsCanvasPreview: false
  };
}

function warningOnlyGate(schema, callback, options = {}) { try { return callback(); } catch (error) { if (options.warningOnlyManagedStageGates !== true) throw error; return { schema: `${schema}.warning-only`, ok: false, failClosed: false, warningOnly: true, nonBlockingAuditIssues: [error.message], nonBlockingAuditWarningCount: 1 }; } }
function visit(node, callback) { callback(node); for (const child of node.children || []) visit(child, callback); }
function computeExportModelBoundingExtents(exportModel) { const boxes = []; visit(exportModel.root, (node) => { for (const primitive of node.primitives || []) boxes.push(primitiveWorldBbox(primitive)); }); const bbox = unionBboxes(boxes); return { schema: 'ManagedStageRvmBoundingExtents.v1', primitiveCount: boxes.length, bboxMm: bbox ? bbox.map((value) => Number(value.toFixed(6))) : null, cntbBboxFieldsWritten: false, bboxSource: 'writer-ready primitive local bbox and transform basis' }; }
function primitiveWorldBbox(primitive) { const bbox = primitive.localBbox || [0, 0, 0, 0, 0, 0]; const basis = normalizeRvmAxisBasis(primitive.basis || buildRvmAxisBasis(primitive.direction || [0, 0, 1])); const center = primitive.center || [0, 0, 0]; const corners = []; for (const x of [bbox[0], bbox[3]]) for (const y of [bbox[1], bbox[4]]) for (const z of [bbox[2], bbox[5]]) corners.push(transformLocalPoint(center, basis, [x, y, z])); return unionBboxes(corners.map((corner) => [corner[0], corner[1], corner[2], corner[0], corner[1], corner[2]])); }
function transformLocalPoint(center, basis, local) { return [0, 1, 2].map((axis) => center[axis] + basis.x[axis] * local[0] + basis.y[axis] * local[1] + basis.z[axis] * local[2]); }
function unionBboxes(boxes) { if (!boxes.length) return null; const out = [...boxes[0]]; for (const box of boxes.slice(1)) { out[0] = Math.min(out[0], box[0]); out[1] = Math.min(out[1], box[1]); out[2] = Math.min(out[2], box[2]); out[3] = Math.max(out[3], box[3]); out[4] = Math.max(out[4], box[4]); out[5] = Math.max(out[5], box[5]); } return out; }
