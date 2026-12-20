/**
 * Pure data normalization and override application for unresolved or user-edited support restraints
 * across UXML, InputXML, StagedJSON, and GraphicMappingProtocol.v1.
 */

import { modelUpAxis } from '../model-up-axis.js';

export const SUPPORT_OVERRIDE_SCHEMA = 'SupportResolutionOverrides.v1';

const ALLOWED_FAMILIES = new Set([
  'REST',
  'GUIDE',
  'LINE_STOP',
  'LIMIT',
  'LIMIT_STOP',
  'HOLDDOWN',
  'ANCHOR',
  'SPRING',
  'SPRING_CAN',
  'SPRING_HANGER',
  'AXIS_RESTRAINT'
]);

/**
 * Returns ordered candidate lookup keys for matching a support override record.
 */
export function extractSupportOverrideLookupKeys(record = {}) {
  const keys = [];
  const push = (val) => {
    const s = String(val ?? '').trim();
    if (s && s !== 'N/A' && !keys.includes(s)) keys.push(s);
  };
  push(record.overrideKey);
  push(record.OVERRIDE_KEY);
  push(record.physicalSupportId);
  push(record.PHYSICAL_SUPPORT_ID);
  push(record.supportMarkerId);
  push(record.SUPPORT_MARKER_ID);
  push(record.supportId);
  push(record.SUPPORT_ID);
  push(record.id);
  push(record.ID);
  push(record.componentId);
  push(record.COMPONENT_ID);
  const nodeVal = String(record.node || record.NODE || record.nodeNumber || record.nodeId || '').trim();
  if (nodeVal && nodeVal !== 'N/A') {
    push(`node:${nodeVal}`);
    push(nodeVal);
  }
  return keys;
}

/**
 * Normalizes a collection (Map or plain object or array) of support overrides into a plain lookup object.
 */
export function normalizeSupportOverridesCollection(overridesInput) {
  const map = {};
  if (!overridesInput) return map;
  if (overridesInput instanceof Map) {
    for (const [k, v] of overridesInput.entries()) {
      if (v && typeof v === 'object') map[String(k)] = v;
    }
    return map;
  }
  if (Array.isArray(overridesInput)) {
    for (const entry of overridesInput) {
      if (!entry || typeof entry !== 'object') continue;
      const key = String(entry.key || entry.overrideKey || entry.markerId || entry.id || (entry.nodeId ? `node:${entry.nodeId}` : '')).trim();
      if (key) map[key] = entry;
    }
    return map;
  }
  if (typeof overridesInput === 'object') {
    for (const [k, v] of Object.entries(overridesInput)) {
      if (v && typeof v === 'object') map[String(k)] = v;
    }
  }
  return map;
}

export function findMatchingSupportOverride(record = {}, overridesInput = {}) {
  const map = normalizeSupportOverridesCollection(overridesInput);
  const keys = extractSupportOverrideLookupKeys(record);
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return { key, override: map[key] };
    }
  }
  return null;
}

export function resolveAxisLetterFromRecord(record = {}) {
  const candidates = [
    record.resolvedAxis,
    record.direction,
    record.axisCanvas,
    record.AXIS_CANVAS,
    record.axisRaw,
    record.AXIS_RAW,
    record.axis,
    record.AXIS,
    record.rawType,
    record.RAW_TYPE,
    record.warningText,
    record.WARNING_TEXT,
    record.warningMessage,
    record.WARNING_MESSAGE,
    record.family,
    record.FAMILY
  ];
  for (const raw of candidates) {
    const text = String(raw || '').trim().toUpperCase();
    if (!text || text === 'N/A' || text === 'ALL_DOFS' || text === 'PIPE_AXIAL' || text === 'PIPE_LATERAL') continue;
    const axisMatch = text.match(/(?:GLOBAL_|LOCAL_|\+|-|^|\s)([XYZ])(?:\b|$)/);
    if (axisMatch) return axisMatch[1];
  }
  return '';
}

function normalizeFamilyName(rawFamily) {
  const text = String(rawFamily || '').trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (!text) return '';
  if (text === 'LIMIT') return 'LINE_STOP';
  if (text === 'LIMIT_STOP') return 'LINE_STOP';
  return ALLOWED_FAMILIES.has(text) ? text : '';
}

function vectorForSignedAxis(axisLetter, sign) {
  const s = sign === '-' ? -1 : 1;
  if (axisLetter === 'Y') return [0, s, 0];
  if (axisLetter === 'Z') return [0, 0, s];
  return [s, 0, 0];
}

export function applySupportOverrideToRestraintRecord(restraint = {}, override = {}, up = '+Z') {
  const nextSign = override.resolvedSign === '+' || override.resolvedSign === '-'
    ? override.resolvedSign
    : (restraint.sign === '+' || restraint.sign === '-' ? restraint.sign : '');
  const requestedFamily = normalizeFamilyName(override.resolvedFamily);
  let nextFamily = requestedFamily || String(restraint.family || 'AXIS_RESTRAINT').toUpperCase();

  if (!requestedFamily && (nextFamily === 'AXIS_RESTRAINT_UNRESOLVED' || nextFamily === 'UNKNOWN' || nextFamily === 'SINGLE_AXIS_WARNING') && nextSign) {
    nextFamily = 'AXIS_RESTRAINT';
  }

  const axisLetter = normalizeFamilyName(override.resolvedAxis) === ''
    ? (String(override.resolvedAxis || '').trim().toUpperCase().replace(/[^XYZ]/g, '').slice(0, 1) || resolveAxisLetterFromRecord(restraint) || (nextSign ? 'X' : ''))
    : '';

  const updated = {
    ...restraint,
    family: nextFamily,
    typeCode: nextFamily,
    rawType: override.resolvedFamily ? nextFamily : (restraint.rawType || nextFamily),
    popupRequired: false,
    warningText: null,
    // The user's answer replaces what the file said: no direction or problem of the old row may survive it.
    notUnderstood: false,
    problemCode: '',
    rowProblem: '',
    heldDirections: null,
    unilateral: undefined,
    springResolved: true,
    userOverridden: true,
    overrideMeta: {
      schema: SUPPORT_OVERRIDE_SCHEMA,
      resolvedFamily: nextFamily,
      resolvedSign: nextSign || '+',
      resolvedAxis: axisLetter || restraint.direction || ''
    }
  };

  if (nextFamily === 'AXIS_RESTRAINT') {
    const resolvedAxis = axisLetter || 'X';
    const resolvedSign = nextSign || '+';
    const [xCos, yCos, zCos] = vectorForSignedAxis(resolvedAxis, resolvedSign);
    updated.axis = `${resolvedSign}${resolvedAxis}`;
    updated.direction = resolvedAxis;
    updated.sign = resolvedSign;
    updated.xCos = xCos;
    updated.yCos = yCos;
    updated.zCos = zCos;
  } else if (nextFamily === 'REST') {
    updated.axis = `GLOBAL_${up[1]}`;
    updated.direction = up[1];
    updated.sign = '+';
    updated.xCos = 0;
    updated.yCos = up === '+Y' ? 1 : 0;
    updated.zCos = up === '+Z' ? 1 : 0;
  } else if (nextFamily === 'HOLDDOWN') {
    updated.axis = `±${up[1]}`;
    updated.direction = up[1];
    updated.sign = '±';
  } else if (nextFamily === 'GUIDE') {
    updated.axis = 'PIPE_LATERAL';
    updated.direction = 'LATERAL';
    updated.sign = '±';
  } else if (nextFamily === 'LINE_STOP') {
    if (nextSign && axisLetter) {
      const [xCos, yCos, zCos] = vectorForSignedAxis(axisLetter, nextSign);
      updated.axis = `${nextSign}${axisLetter}`;
      updated.direction = axisLetter;
      updated.sign = nextSign;
      updated.xCos = xCos;
      updated.yCos = yCos;
      updated.zCos = zCos;
    } else {
      updated.axis = 'PIPE_AXIAL';
      updated.direction = 'AXIAL';
      updated.sign = '±';
    }
  }

  return updated;
}

export function applySupportOverridesToModel(model, supportOverrides) {
  const map = normalizeSupportOverridesCollection(supportOverrides);
  const keys = Object.keys(map);
  if (!model || !keys.length || !Array.isArray(model.restraints)) {
    return { model, applied: [] };
  }

  const applied = [];
  const nextRestraints = model.restraints.map((restraint) => {
    const match = findMatchingSupportOverride(restraint, map);
    if (!match) return restraint;
    const updated = applySupportOverrideToRestraintRecord(restraint, match.override, modelUpAxis(model));
    applied.push({
      key: match.key,
      id: restraint.id || restraint.physicalSupportId || restraint.componentId || '',
      node: restraint.node || '',
      previousFamily: restraint.family || '',
      resolvedFamily: updated.family,
      resolvedAxis: updated.axis,
      resolvedSign: updated.sign
    });
    return updated;
  });

  if (!applied.length) return { model, applied };
  return {
    model: {
      ...model,
      restraints: nextRestraints
    },
    applied
  };
}

export function applySupportOverridesToStagedContract(sourceContract, supportOverrides) {
  const map = normalizeSupportOverridesCollection(supportOverrides);
  const keys = Object.keys(map);
  if (!sourceContract || !keys.length || !Array.isArray(sourceContract.supports)) {
    return { sourceContract, applied: [] };
  }

  const applied = [];
  const nextSupports = sourceContract.supports.map((support) => {
    const match = findMatchingSupportOverride(support, map);
    if (!match) return support;
    const ov = match.override;
    const nextSign = ov.resolvedSign === '+' || ov.resolvedSign === '-' ? ov.resolvedSign : (support.sign === '+' || support.sign === '-' ? support.sign : '');
    const reqFamily = normalizeFamilyName(ov.resolvedFamily);
    const axisLetter = String(ov.resolvedAxis || '').trim().toUpperCase().replace(/[^XYZ]/g, '').slice(0, 1) || resolveAxisLetterFromRecord(support) || (nextSign ? 'X' : '');
    const nextFamily = reqFamily || (nextSign && axisLetter ? `${nextSign}${axisLetter}` : (support.supportFamily || 'REST'));
    const signedAxis = nextSign && axisLetter ? `${nextSign}${axisLetter}` : (reqFamily === 'REST' ? '+Y' : (support.axisCanvas || support.axisRaw || nextFamily));
    const vec = axisLetter ? vectorForSignedAxis(axisLetter, nextSign || '+') : (support.axisVector || [0, 1, 0]);
    applied.push({
      key: match.key,
      id: support.supportMarkerId || support.supportId || '',
      node: support.nodeNumber || support.node || '',
      previousFamily: support.supportFamily || '',
      resolvedFamily: nextFamily,
      resolvedAxis: signedAxis
    });

    return {
      ...support,
      supportFamily: nextFamily,
      supportKindNormalized: nextFamily,
      axisRaw: signedAxis,
      axisCanvas: signedAxis,
      sign: nextSign || support.sign || '+',
      axisVector: vec,
      popupRequired: false,
      springResolved: true,
      userOverridden: true,
      warningCode: '',
      warningMessage: '',
      supportVisual: support.supportVisual ? {
        ...support.supportVisual,
        family: nextFamily,
        popupRequired: false,
        popupReason: ''
      } : support.supportVisual,
      attrs: {
        ...(support.attrs || {}),
        SUPPORT_FAMILY: nextFamily,
        FAMILY: nextFamily,
        AXIS: signedAxis,
        SIGN: nextSign || support.sign || '+',
        USER_OVERRIDDEN: 'true',
        POPUP_REQUIRED: 'false'
      }
    };
  });

  if (!applied.length) return { sourceContract, applied };

  return {
    sourceContract: {
      ...sourceContract,
      supports: nextSupports,
      summary: sourceContract.summary ? {
        ...sourceContract.summary,
        popupRequired: nextSupports.filter((s) => s.popupRequired).length
      } : sourceContract.summary
    },
    applied
  };
}
