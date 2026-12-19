import {
  buildSupportRestraintPrimitiveRecords,
  assertSupportRestraintWriterSafePrimitives
} from './support-restraint-primitive-adapter.js';
import { resolveSupportRestraintVisualSpec } from './support-restraint-visual-catalog.js';
import { modelUpVector } from './model-up-axis.js';

/**
 * Replaces production support/restraint symbol primitives with the shared
 * support/restraint catalogue adapter output.
 *
 * This is intentionally post-build wiring: export-model.js still owns support
 * record collection and ATT node creation, while this seam owns catalogue
 * primitive parity. The RVM writer remains constrained to cylinder/box/pyramid/
 * sphere records only.
 */
export function applySupportRestraintCatalogueExportParity(exportModel, model, options = {}) {
  const root = exportModel?.root;
  if (!root || !model) return exportModel;
  if (model.sourceKind === 'stagedJson') {
    exportModel.audit = {
      ...(exportModel.audit || {}),
      supportCatalogueExportParitySkipped: true,
      supportCatalogueExportParitySkipReason: 'stagedJson SUPPORT_MARKER nodes are canonical and must not be rewritten as legacy SUPPORT_RESTRAINT catalogue geometry.'
    };
    return exportModel;
  }

  const elementByNode = buildElementIndex(model);
  const supportRecordByNode = buildSupportRecordIndex(model);
  const supportGroup = findNode(root, (node) => node.attributes?.ROLE === 'SUPPORTS_RESTRAINTS');
  const supportNodes = (supportGroup?.children || []).filter((node) => node.attributes?.TYPE === 'SUPPORT_RESTRAINT');
  let rewrittenNodes = 0;
  let rewrittenPrimitives = 0;
  const families = new Set();

  const supportScale = normalizeSupportScale(options.supportScale);
  const modelUp = modelUpVector(model);

  for (const supportNode of supportNodes) {
    const attrs = supportNode.attributes || {};
    const nodeId = attrs.NODE;
    const pointNode = nodePosition(model, nodeId);
    if (!pointNode) continue;

    const spec = resolveSupportRestraintVisualSpec({
      family: attrs.FAMILY,
      axis: attrs.AXIS,
      typeCode: attrs.FAMILY
    });
    const matchedRecord = supportRecordByNode.get(String(attrs.RESTRAINT_ID || attrs.ID || supportNode.name || ''))
      || supportRecordByNode.get(`${attrs.NODE}:${attrs.FAMILY}:${attrs.PHYSICAL_SUPPORT_ID || 'N/A'}`)
      || supportRecordByNode.get(`${attrs.NODE}:${attrs.FAMILY}:${attrs.SOURCE_NOTE_NAME || 'N/A'}`)
      || null;
    const record = {
      node: nodeId,
      family: attrs.FAMILY,
      axis: attrs.AXIS,
      sign: attrs.SIGN,
      unilateral: matchedRecord?.unilateral,
      bidirectional: matchedRecord?.bidirectional,
      heldDirections: matchedRecord?.heldDirections || null,
      notUnderstood: Boolean(matchedRecord?.notUnderstood || attrs.NOT_UNDERSTOOD === 'true'),
      userOverridden: Boolean(matchedRecord?.userOverridden || attrs.USER_OVERRIDDEN === 'true'),
      sourceClass: attrs.SOURCE_CLASS,
      source: attrs.SOURCE,
      sourceMode: attrs.SOURCE_MODE,
      gapMm: parseOptionalNumber(attrs.GAP_MM),
      warningText: attrs.WARNING_TEXT,
      sourceNoteName: attrs.SOURCE_NOTE_NAME,
      material: supportNode.material
    };
    const primitives = buildSupportRestraintPrimitiveRecords(record, {
      point: pointFromNode(pointNode),
      tangent: matchedRecord?.hostTangent || localTangent(elementByNode, nodeId),
      od: positiveNumber(matchedRecord?.hostOdMm, localOd(elementByNode, nodeId)),
      gapMm: record.gapMm,
      supportScale,
      modelUp,
      material: supportNode.material,
      sourceClass: attrs.SOURCE_CLASS,
      source: attrs.SOURCE,
      node: nodeId
    });
    assertSupportRestraintWriterSafePrimitives(primitives);
    if (!primitives.length) continue;

    supportNode.primitives = primitives.map((primitive) => ({
      ...primitive,
      material: primitive.material ?? supportNode.material
    }));
    supportNode.attributes = {
      ...attrs,
      SUPPORT_SCALE: String(supportScale),
      SUPPORT_CATALOGUE_VISUAL: 'TRUE',
      SUPPORT_CATALOGUE_FAMILY: spec.family,
      SUPPORT_CATALOGUE_RECIPE_ID: spec.recipeId,
      SUPPORT_CATALOGUE_SCHEMA: spec.catalogSchemaVersion,
      SUPPORT_CATALOGUE_PROPORTIONAL_FALLBACK: String(Boolean(spec.proportionalFallback)).toUpperCase(),
      SUPPORT_CATALOGUE_VENDOR_DIMENSIONAL_DB_BACKED: String(Boolean(spec.vendorDimensionalDbBacked)).toUpperCase(),
      SUPPORT_CATALOGUE_EXPORT_PRODUCTION_WIRING: 'TRUE'
    };
    rewrittenNodes += 1;
    rewrittenPrimitives += supportNode.primitives.length;
    families.add(spec.family);
  }

  exportModel.audit = {
    ...(exportModel.audit || {}),
    primitiveCount: countPrimitives(root),
    supportCatalogueExportParity: rewrittenNodes > 0,
    supportCatalogueRewrittenNodeCount: rewrittenNodes,
    supportCataloguePrimitiveCount: rewrittenPrimitives,
    supportCatalogueFamilies: Array.from(families).sort(),
    supportCatalogueProportionalFallback: true,
    supportCatalogueVendorDimensionalDbBacked: false,
    supportCatalogueProductionWiring: true,
    supportCatalogueSupportMode: options.supportMode || exportModel.audit?.supportMode || 'compare'
  };

  return exportModel;
}

function countPrimitives(node) {
  if (!node) return 0;
  let total = Array.isArray(node.primitives) ? node.primitives.length : 0;
  for (const child of node.children || []) total += countPrimitives(child);
  return total;
}

function findNode(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}

function nodeKey(nodeId) {
  const s = String(nodeId ?? '').trim();
  return /^\d+$/.test(s) ? String(Number(s)) : s;
}

function buildElementIndex(model) {
  const index = new Map();
  for (const element of model.elements || []) {
    for (const node of [element.fromNode, element.toNode]) {
      const key = nodeKey(node);
      if (!key) continue;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(element);
    }
  }
  return index;
}

function nodePosition(model, nodeId) {
  const raw = String(nodeId ?? '').trim();
  if (!raw || !model?.nodes) return null;
  return model.nodes.get(raw) || model.nodes.get(nodeKey(raw)) || null;
}

function pointFromNode(node) {
  return [Number(node.x) || 0, Number(node.y) || 0, Number(node.z) || 0];
}

function localTangent(elementByNode, nodeId) {
  const elements = elementByNode.get(String(nodeId ?? '').trim()) || elementByNode.get(nodeKey(nodeId)) || [];
  if (!elements.length) return [1, 0, 0];
  const element = elements[0];
  const tangent = [element.dx, element.dy, element.dz];
  return vecLength(tangent) > 1e-8 ? normalize(tangent) : [1, 0, 0];
}

function localOd(elementByNode, nodeId) {
  const elements = elementByNode.get(String(nodeId ?? '').trim()) || elementByNode.get(nodeKey(nodeId)) || [];
  if (!elements.length) return 100;
  return positiveNumber(elements[0].props?.odMm ?? elements[0].props?.bore, 100);
}

function normalizeSupportScale(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(10, Math.max(0.1, parsed)) : 1;
}

function buildSupportRecordIndex(model) {
  const index = new Map();
  for (const r of model?.restraints || []) {
    if (r?.id) index.set(String(r.id), r);
    for (const suffix of [r?.physicalSupportId || 'N/A', r?.sourceNoteName || 'N/A']) {
      const key = `${r?.node}:${r?.family}:${suffix}`;
      if (!index.has(key)) index.set(key, r);
    }
  }
  return index;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOptionalNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function vecLength(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

function normalize(vector) {
  const length = vecLength(vector);
  return length > 1e-12 ? [vector[0] / length, vector[1] / length, vector[2] / length] : [1, 0, 0];
}
