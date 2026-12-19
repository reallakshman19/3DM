import { parseMarkupSource } from './source-parser.js';
import { buildRvmExportModel } from './export-model.js';
import { applyRvmCatalogueExportParity } from './rvm-catalogue-export-wiring.js';
import { applySupportRestraintCatalogueExportParity } from './rvm-support-restraint-export-wiring.js';
import { normalizeNavisExportModelNames } from './navis-safe-export-model.js';
import { applyReviewStyleNodeNames } from './rvm-review-node-names.js';
import { assertNavisExportModel } from './navis-export-contract.js';
import { assertRvmMaterialAssignmentPolicy } from './rvm-material-assignment-policy.js';
import { assertRvmMaterialLayerContract } from './rvm-material-layer-contract.js';
import { assertRvmMaterialTableContract } from './rvm-material-table-contract.js';
import { assertRvmCntbBoundsPolicy } from './rvm-cntb-bounds-policy.js';
import { assertRvmChunkHierarchy } from './rvm-chunk-hierarchy-validator.js';
import { assertRvmExportModelPreflight } from './rvm-export-model-preflight.js';
import { writeRvm } from './rvm-writer.js';
import { writeAtt } from './att-writer.js';
import { scanRvmPrimitivePayloads } from './rvm-primitive-payload-decoder.js';
import { exportModelToGraphicIrList } from './graphic-mapping/model-bridge.js';
import { applySupportOverridesToModel } from './graphic-mapping/support-overrides.js';

/**
 * Converts supported source text into a Navisworks-oriented RVM+ATT pair.
 * Supported sources: CAESAR II InputXML and UXML topology JSON.
 * Parameters: source text and explicit converter options, including sideload text.
 * Output: binary RVM ArrayBuffer, ATT text, audit summary, parsed model, and export tree.
 */
export function convertInputXmlToRvmAtt(sourceText, options) {
  const opts = options || {};
  const parsedModel = parseMarkupSource(sourceText, opts);
  if (parsedModel.sourceKind === 'UXML' && !(parsedModel.elements || []).length) {
    throw new Error('UXML model contains no exportable physical piping components.');
  }
  const { model, applied: supportOverridesApplied } = applySupportOverridesToModel(parsedModel, opts.supportOverrides);
  const baseExportModel = buildRvmExportModel(model, opts);
  const catalogueExportModel = applyRvmCatalogueExportParity(baseExportModel, model, opts);
  const supportCatalogueExportModel = applySupportRestraintCatalogueExportParity(catalogueExportModel, model, opts);
  const safeExportModel = normalizeNavisExportModelNames(supportCatalogueExportModel);
  const exportModel = applyReviewStyleNodeNames(safeExportModel, opts);
  const navisContract = assertNavisExportModel(exportModel, {
    sourceKind: model.sourceKind || 'InputXML'
  });
  const rvmMaterialAssignmentPolicy = assertRvmMaterialAssignmentPolicy(exportModel);
  const rvmMaterialLayerContract = assertRvmMaterialLayerContract(exportModel);
  const rvmExportModelPreflight = assertRvmExportModelPreflight(exportModel);
  const rvm = writeRvm(exportModel);
  const rvmMaterialTableContract = assertRvmMaterialTableContract(rvm, rvmMaterialLayerContract);
  const rvmCntbBoundsPolicy = assertRvmCntbBoundsPolicy(rvm, exportModel);
  const rvmPrimitivePayloadContract = assertGeneratedRvmPayloadCompatibility(scanRvmPrimitivePayloads(rvm));
  const att = writeAtt(exportModel);
  const rvmChunkHierarchy = assertRvmChunkHierarchy(rvm, att, exportModel);
  const graphicProtocol = exportModelToGraphicIrList({
    model,
    exportModel,
    sourceKind: model.sourceKind || 'InputXML'
  }, {
    supportScale: opts.supportScale ?? 1,
    overridesPreApplied: true
  });
  return {
    model,
    exportModel,
    graphicProtocol,
    rvm,
    att,
    audit: {
      ...exportModel.audit,
      sourceKind: model.sourceKind || 'InputXML',
      sourceSchemaVersion: model.sourceSchemaVersion || '',
      diagnostics: model.diagnostics || [],
      supportOverridesApplied,
      ...(model.sourceKind === 'UXML' && model.uxmlAudit ? { uxml: model.uxmlAudit } : {}),
      ...(model.inputXmlAudit ? { inputXml: model.inputXmlAudit } : {}),
      graphicMappingProtocol: {
        ...graphicProtocol.summary,
        defaultSvgView: graphicProtocol.defaultSvgView,
        worldUp: graphicProtocol.worldUp
      },
      navisContract,
      rvmMaterialAssignmentPolicy,
      rvmMaterialLayerContract,
      rvmExportModelPreflight,
      rvmMaterialTableContract,
      rvmCntbBoundsPolicy,
      rvmPrimitivePayloadContract,
      rvmChunkHierarchy,
      rvmBytes: rvm.byteLength,
      attBytes: new TextEncoder().encode(att).byteLength,
      navisworks: {
        sameBaseNameRequired: true,
        recommendedBaseName: recommendedBaseName(opts.filename, model.sourceKind),
        contractSchema: navisContract.schema,
        targetViewer: navisContract.targetViewer
      }
    }
  };
}

function recommendedBaseName(filename, sourceKind) {
  const raw = String(filename || '').trim().split(/[\\/]/).pop() || '';
  if (raw) {
    const stripped = raw.replace(/\.(uxml\.json|uxml|stagedjson|jscon|json|xml)$/i, '');
    if (stripped) return stripped;
  }
  return sourceKind === 'UXML' ? 'uxml_converted' : 'inputxml_converted';
}

function assertGeneratedRvmPayloadCompatibility(primitives) {
  const statusCounts = {};
  const codeCounts = {};
  const unsafe = [];

  for (const primitive of primitives || []) {
    const status = primitive.compatibilityStatus || 'unknown';
    const code = String(primitive.code ?? 'unknown');
    statusCounts[status] = (statusCounts[status] || 0) + 1;
    codeCounts[code] = (codeCounts[code] || 0) + 1;
    if (primitive.rhbgObservedButBlocked || !primitive.supportedForEmission) unsafe.push(primitive);
  }

  if (unsafe.length > 0) {
    const summary = unsafe.map((primitive) => `code ${primitive.code} at offset ${primitive.offset ?? 'unknown'}`).join(', ');
    throw new Error(`Generated RVM contains unsupported primitive payloads: ${summary}`);
  }

  return {
    schema: 'GeneratedRvmPrimitivePayloadContract.v1',
    primitiveCount: primitives?.length || 0,
    failClosed: true,
    unsupportedPrimitivePayloadsPresent: false,
    statusCounts,
    codeCounts
  };
}
