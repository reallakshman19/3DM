import { modelUpVector } from './model-up-axis.js';
import {
  buildSupportRestraintPrimitiveRecords,
  assertSupportRestraintWriterSafePrimitives
} from './support-restraint-primitive-adapter.js';

/**
 * The one place that turns a SUPPORT_RESTRAINT node of an RVM export tree into primitives. The node's
 * attributes say what to draw; the model gives the place, the pipe it stands on and the directions held.
 */
export function createSupportNodeContext(model, options = {}) {
  return {
    model,
    elementByNode: buildElementIndex(model),
    recordIndex: buildSupportRecordIndex(model),
    supportScale: normalizeSupportScale(options.supportScale),
    modelUp: modelUpVector(model)
  };
}

/** Null when the node of the support is not in the model. */
export function buildSupportNodePrimitives(supportNode, context) {
  const attrs = supportNode.attributes || {};
  const nodeId = attrs.NODE;
  const pointNode = nodePosition(context.model, nodeId);
  if (!pointNode) return null;
  const matchedRecord = context.recordIndex.get(String(attrs.RESTRAINT_ID || attrs.ID || supportNode.name || ''))
    || context.recordIndex.get(`${attrs.NODE}:${attrs.FAMILY}:${attrs.PHYSICAL_SUPPORT_ID || 'N/A'}`)
    || context.recordIndex.get(`${attrs.NODE}:${attrs.FAMILY}:${attrs.SOURCE_NOTE_NAME || 'N/A'}`)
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
    tangent: matchedRecord?.hostTangent || localTangent(context.elementByNode, nodeId),
    od: positiveNumber(matchedRecord?.hostOdMm, localOd(context.elementByNode, nodeId)),
    gapMm: record.gapMm,
    supportScale: context.supportScale,
    modelUp: context.modelUp,
    material: supportNode.material,
    sourceClass: attrs.SOURCE_CLASS,
    source: attrs.SOURCE,
    node: nodeId
  });
  assertSupportRestraintWriterSafePrimitives(primitives);
  return primitives.map((primitive) => ({ ...primitive, material: primitive.material ?? supportNode.material }));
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
