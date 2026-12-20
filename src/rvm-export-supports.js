import { parseIsonoteExpectedRecords } from './parser.js';
import { buildSupportNodePrimitives, createSupportNodeContext } from './support-node-primitives.js';
import { buildSupportMarkerRvmNode } from './support-marker-primitive-policy.js';
import { MATERIALS, normalizeSupportScale } from './rvm-export-common.js';

/** Support and restraint nodes: which records are drawn, and the attributes they carry. */

export function createSupportNodes(model, options) {
  const sScale = normalizeSupportScale(options?.supportScale);
  if (model?.sourceKind === 'stagedJson' && Array.isArray(model.supports)) {
    return model.supports.map((support, index) => buildSupportMarkerRvmNode(support, {
      material: supportMaterial(support.supportFamily),
      index,
      supportScale: sScale
    }));
  }
  const records = collectSupportRecords(model, options);
  const context = createSupportNodeContext(model, options);
  return records.flatMap((record, index) => {
    const sourceSeg = record.source || 'InputXML';
    const nodeSeg = record.node || 'NO_NODE';
    const familySeg = record.family || 'UNKNOWN';
    const name = `SUPPORT_MARKER/${sourceSeg}/${nodeSeg}/${familySeg}/${index + 1}`;
    const node = {
      name,
      material: supportMaterial(record.family),
      attributes: supportAttributes(record, name, sScale)
    };
    const primitives = buildSupportNodePrimitives(node, context);
    return primitives?.length ? [{ ...node, primitives, children: [] }] : [];
  });
}

export function collectSupportRecords(model, options) {
  if (model?.sourceKind === 'UXML') {
    return (model.restraints || []).map((record) => ({
      ...record,
      sourceClass: 'ACTUAL',
      source: 'UXML',
      sourceMode: record.sourceMode || 'ACTUAL_UXML'
    }));
  }
  const mode = options.supportMode || 'compare';
  const actual = mode === 'inputxml-actual' || mode === 'compare'
    ? normalizeInputXmlRestraints(model).map((record) => ({ ...record, sourceClass: 'ACTUAL' }))
    : [];
  const expected = mode === 'isonote-expected' || mode === 'compare'
    ? parseIsonoteExpectedRecords(model, options).map((record) => ({ ...record, sourceClass: 'EXPECTED' }))
    : [];
  return actual.concat(expected);
}

function normalizeInputXmlRestraints(model) {
  return model.restraints.map((restraint) => {
    if (restraint.userOverridden) {
      return {
        ...restraint,
        sourceMode: restraint.sourceMode || 'ACTUAL_INPUTXML',
        source: restraint.source || 'InputXML',
        axis: restraint.axis || axisFromCosines(restraint) || 'PIPE_AXIAL',
        sign: restraint.sign || '+',
        loadText: restraint.loadText ?? null,
        sourceNoteName: restraint.sourceNoteName || ''
      };
    }
    // The InputXML reader has already named the family and the axis; models built elsewhere have not.
    const family = restraint.family || classifyByTypeCode(restraint.typeCode);
    return {
      ...restraint,
      family,
      sourceMode: 'ACTUAL_INPUTXML',
      source: 'InputXML',
      axis: restraint.axis || axisFromCosines(restraint) || 'PIPE_AXIAL',
      sign: restraint.sign || 'UNKNOWN',
      loadText: null,
      sourceNoteName: ''
    };
  });
}

function classifyByTypeCode(typeCode) {
  const value = String(typeCode || '').trim().toUpperCase();
  if (value === '7' || value.includes('GUIDE')) return 'GUIDE';
  if (value === '1' || value.includes('ANCHOR')) return 'ANCHOR';
  if (value.includes('HANGER') || value.includes('SPRING')) return 'SPRING';
  if (value.includes('LIM') || value.includes('LIMIT')) return 'LIMIT';
  if (value.includes('STOP') || value === '3') return 'LINE_STOP';
  return 'AXIS_RESTRAINT';
}

function axisFromCosines(restraint) {
  const axes = [
    ['X', Math.abs(restraint.xCos || 0), restraint.xCos || 0],
    ['Y', Math.abs(restraint.yCos || 0), restraint.yCos || 0],
    ['Z', Math.abs(restraint.zCos || 0), restraint.zCos || 0]
  ];
  axes.sort((a, b) => b[1] - a[1]);
  if (axes[0][1] <= 0.2) return null;
  return `${axes[0][2] >= 0 ? '+' : '-'}${axes[0][0]}`;
}

export function supportAttributes(record, exportName, supportScale = 1) {
  const isUxml = record.source === 'UXML';
  return {
    TYPE: 'SUPPORT_RESTRAINT',
    ID: exportName,
    NODE: record.node,
    FAMILY: record.family,
    AXIS: record.axis,
    SIGN: record.sign,
    SOURCE_CLASS: record.sourceClass,
    SOURCE: record.source,
    SOURCE_MODE: record.sourceMode,
    LOAD_TEXT: record.loadText || 'N/A',
    GAP_MM: record.gapMm ?? 'N/A',
    SOURCE_NOTE_NAME: record.sourceNoteName || 'N/A',
    WARNING_TEXT: record.warningText || 'N/A',
    POPUP_REQUIRED: String(Boolean(record.popupRequired)),
    USER_OVERRIDDEN: String(Boolean(record.userOverridden)),
    OVERRIDE_KEY: record.physicalSupportId || record.supportMarkerId || record.id || (record.node ? `node:${record.node}` : 'N/A'),
    SUPPORT_SCALE: String(supportScale),
    TARGET_VIEWER: 'Navisworks',
    ...(record.id ? { RESTRAINT_ID: record.id } : {}),
    ...(isUxml ? {
      PHYSICAL_SUPPORT_ID: record.physicalSupportId || 'N/A',
      COMPONENT_ID: record.componentId || 'N/A',
      DISPLAY_NODE_LABEL: record.displayNodeLabel || record.node,
      HOST_COMPONENT_ID: record.hostComponentId || 'N/A',
      HOST_SEGMENT_ID: record.hostSegmentId || 'N/A',
      HOST_STATION_MM: record.hostStationMm ?? 'N/A',
      HOST_CONFIDENCE: record.hostConfidence || 'N/A',
      NOT_UNDERSTOOD: String(Boolean(record.notUnderstood)),
      ...(record.problemCode ? { PROBLEM_CODE: record.problemCode } : {}),
      ...(record.rowProblem ? { ROW_PROBLEM: record.rowProblem } : {})
    } : {})
  };
}

function supportMaterial(family) {
  if (family === 'REST') return MATERIALS.rest;
  if (family === 'GUIDE') return MATERIALS.guide;
  if (family === 'LINE_STOP' || family === 'LINESTOP' || family === 'LIMIT' || family === 'ANCHOR' || family === 'AXIS_RESTRAINT') return MATERIALS.lineStop;
  if (family === 'HOLDDOWN') return MATERIALS.holddown;
  if (family === 'SPRING_WARNING' || family === 'SPRING') return MATERIALS.spring;
  return MATERIALS.warning;
}
