import { WORLD_UP_PRESETS, dot, normalize, parseAxisToken, positiveNumber, scale, sub, toVec3, vecLength } from './math.js';
import { compileSupportGraphicIR } from './supports.js';
import { compileComponentGraphicIR } from './components.js';
import { renderGraphicIrToSvg } from './svg-adapter.js';
import { modelUpAxis } from '../model-up-axis.js';
import { applySupportOverridesToModel, applySupportOverridesToStagedContract } from './support-overrides.js';

export const GRAPHIC_MODEL_BRIDGE_SCHEMA = 'GraphicMappingModelBridge.v1';

/**
 * Compiles a parsed UXML/InputXML model or StagedJSON profile+sourceContract
 * into unified GraphicMappingProtocol.v1 IR items + audit summary.
 */
export function exportModelToGraphicIrList(inputs = {}, options = {}) {
  const overrideInput = options.supportOverrides || inputs.supportOverrides || null;
  const model = overrideInput && inputs.model && !options.overridesPreApplied
    ? applySupportOverridesToModel(inputs.model, overrideInput).model
    : (inputs.model || null);
  const sourceContract = overrideInput && inputs.sourceContract && !options.overridesPreApplied
    ? applySupportOverridesToStagedContract(inputs.sourceContract, overrideInput).sourceContract
    : (inputs.sourceContract || null);
  const profile = inputs.profile || null;
  const sourceKind = String(inputs.sourceKind || model?.sourceKind || (sourceContract ? 'stagedJson' : 'InputXML'));
  const isUxml = sourceKind.toUpperCase() === 'UXML';
  const isZUp = isUxml || (model && modelUpAxis(model) === '+Z');
  const worldUp = isZUp ? WORLD_UP_PRESETS.Z_UP : WORLD_UP_PRESETS.Y_UP;
  const defaultSvgView = isZUp ? 'iso_z_up' : 'iso_ne';
  const supportScale = positiveNumber(options.supportScale, 1);
  const isonoteLookup = buildIsonoteLookup(inputs.exportModel);
  const items = [];

  if (model && Array.isArray(model.elements)) {
    const elementByNode = indexModelElementsByNode(model.elements);
    for (const element of model.elements) {
      const ep1 = element.from;
      const ep2 = element.to;
      if (!ep1 || !ep2 || vecLength(sub(toVec3(ep2), toVec3(ep1))) <= 1e-4) continue;
      items.push(compileComponentGraphicIR({
        id: element.id,
        type: element.type,
        rawType: element.rawType,
        ep1,
        ep2,
        odMm: element.props?.odMm,
        boreMm: element.props?.nominalBoreMm ?? element.props?.bore,
        props: { ...(element.props || {}) }
      }, { worldUp, detailTier: options.detailTier || 'engineering_3d' }));
    }

    const slotByNode = new Map();
    const occupiedByNode = new Map();
    for (const r of model.restraints || []) {
      const nodeKey = String(r.node ?? '').trim();
      const nodePos = lookupNodePos(model.nodes, nodeKey);
      if (!nodePos) continue;
      const slotIndex = slotByNode.get(nodeKey) || 0;
      const occupiedDirs = occupiedByNode.get(nodeKey) || [];
      slotByNode.set(nodeKey, slotIndex + 1);

      const hostTangent = r.hostTangent || inferTangentFromNodeIndex(elementByNode, nodeKey);
      const hostOd = positiveNumber(r.hostOdMm, inferOdFromNodeIndex(elementByNode, nodeKey));
      const supportIr = compileSupportGraphicIR({
        id: r.id || `${nodeKey}_${r.family || 'SUPPORT'}`,
        node: nodeKey,
        supportTag: r.sourceNoteName || r.physicalSupportId || '',
        sourceNoteName: r.sourceNoteName || '',
        isonoteText: lookupIsonoteText(isonoteLookup, {
          physicalSupportId: r.physicalSupportId,
          id: r.id,
          node: nodeKey,
          sourceNoteName: r.sourceNoteName,
          directText: r.isonoteText || r.boardText || ''
        }),
        family: r.family || r.typeCode || r.rawType,
        axis: r.axis,
        sign: r.sign,
        unilateral: r.unilateral,
        bidirectional: r.bidirectional,
        heldDirections: r.heldDirections || null,
        notUnderstood: Boolean(r.notUnderstood),
        problemCode: r.problemCode || '',
        warningText: r.warningText || r.rowProblem || '',
        gapMm: r.gapMm,
        springResolved: Boolean(r.springResolved || r.stiffness != null),
        attrs: {
          ...(r.rawAttributes || {}),
          USER_OVERRIDDEN: r.userOverridden ? 'true' : undefined
        }
      }, {
        point: nodePos,
        tangent: hostTangent,
        odMm: hostOd,
        worldUp,
        supportScale,
        slotIndex,
        occupiedDirs
      });
      if (supportIr.family === 'REST' || supportIr.family === 'SPRING_CAN') {
        occupiedDirs.push(scale(worldUp, -1));
        occupiedByNode.set(nodeKey, occupiedDirs);
      }
      items.push(supportIr);
    }
  } else if (profile || sourceContract) {
    const records = profile?.geometryRecords || [];
    const detailTier = options.detailTier || 'compact_5p';
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      const attrs = rec.attributes || rec.attrs || {};
      const ep1 = parseVecOrNull(attrs.APOS ?? rec.startMm);
      const ep2 = parseVecOrNull(attrs.LPOS ?? rec.endMm);
      if (!ep1 || !ep2 || vecLength(sub(ep2, ep1)) <= 1e-4) continue;
      const cp = parseVecOrNull(attrs.BPOS ?? attrs.CPOS ?? rec.bposMm);
      items.push(compileComponentGraphicIR({
        id: rec.name || rec.id || `COMP_${i + 1}`,
        type: rec.type || attrs.TYPE,
        rawType: attrs.DTXR || attrs.RAW_TYPE || rec.type,
        ep1,
        ep2,
        boreMm: parseScalar(attrs.DIAMETER ?? attrs.BORE, 100),
        props: {
          ...attrs,
          cpPointMm: cp,
          bendRadiusMm: parseScalar(attrs.BEND_RADIUS, null)
        }
      }, { worldUp, detailTier }));
    }

    const slotByNode = new Map();
    const occupiedByNode = new Map();
    for (const sup of sourceContract?.supports || []) {
      const pos = sup.positionMm;
      if (!pos) continue;
      const nodeKey = String(sup.nodeNumber ?? sup.node ?? sup.supportId ?? '').trim();
      const slotIndex = slotByNode.get(nodeKey) || 0;
      const occupiedDirs = occupiedByNode.get(nodeKey) || [];
      slotByNode.set(nodeKey, slotIndex + 1);

      const tangentAxis = parseAxisToken(sup.pipeAxis || sup.axisCanvas || '+X', '', worldUp);
      const supportIr = compileSupportGraphicIR({
        id: sup.supportMarkerId || sup.supportId || `SUP_${items.length + 1}`,
        node: nodeKey,
        supportTag: sup.supportName || sup.supportId,
        sourceNoteName: sup.isonote?.noteName || sup.isonoteNoteName || '',
        isonoteText: lookupIsonoteText(isonoteLookup, {
          physicalSupportId: sup.supportMarkerId || sup.supportId,
          id: sup.supportMarkerId || sup.supportId,
          node: nodeKey,
          sourceNoteName: sup.isonote?.noteName || sup.isonoteNoteName || '',
          directText: sup.isonoteText || sup.isonote?.rawText || sup.isonoteRawText || ''
        }),
        family: sup.supportFamily,
        axis: sup.axisCanvas || sup.axisRaw,
        sign: sup.sign,
        gapMm: sup.gapMm,
        springResolved: Boolean(sup.springResolved),
        attrs: {
          ...(sup.sourceAttributes || {}),
          USER_OVERRIDDEN: sup.userOverridden ? 'true' : undefined
        }
      }, {
        point: pos,
        tangent: tangentAxis ? tangentAxis.dir : [1, 0, 0],
        odMm: positiveNumber(sup.pipeOdMm, 100),
        worldUp,
        supportScale,
        slotIndex,
        occupiedDirs
      });
      if (supportIr.family === 'REST' || supportIr.family === 'SPRING_CAN') {
        occupiedDirs.push(scale(worldUp, -1));
        occupiedByNode.set(nodeKey, occupiedDirs);
      }
      items.push(supportIr);
    }
  }

  return {
    schema: GRAPHIC_MODEL_BRIDGE_SCHEMA,
    sourceKind,
    worldUp,
    defaultSvgView,
    items,
    summary: buildGraphicProtocolSummary(items)
  };
}

/**
 * Summarizes GraphicMappingProtocol.v1 IR diagnostics for audit JSON and UI panels.
 */
export function buildGraphicProtocolSummary(items = []) {
  const componentCounts = {};
  const supportCounts = {};
  const unresolvedSignIds = [];
  const spanContinuityFailures = [];
  let popupRequiredCount = 0;
  let explicitDimensionCount = 0;
  let axialOdTwoThirdsCount = 0;

  for (const ir of items || []) {
    if (ir.kind === 'COMPONENT') {
      componentCounts[ir.componentClass] = (componentCounts[ir.componentClass] || 0) + 1;
      if (ir.spanContinuity?.ok === false) spanContinuityFailures.push(ir.id);
      if (Object.values(ir.dimensionsAudit || {}).some((entry) => entry?.source === 'EXPLICIT')) {
        explicitDimensionCount += 1;
      }
    } else if (ir.kind === 'SUPPORT') {
      supportCounts[ir.family] = (supportCounts[ir.family] || 0) + 1;
      if (ir.popupRequired) {
        popupRequiredCount += 1;
        if (ir.resolutionState === 'UNRESOLVED_SIGN') unresolvedSignIds.push(ir.id);
      }
      axialOdTwoThirdsCount += Number(ir.visualResolver?.odTwoThirdsAppliedCount || 0);
    }
  }

  return {
    schema: GRAPHIC_MODEL_BRIDGE_SCHEMA,
    totalItems: (items || []).length,
    componentCounts,
    supportCounts,
    popupRequiredCount,
    unresolvedSignIds,
    spanContinuityFailures,
    explicitDimensionCount,
    axialOdTwoThirdsCount
  };
}

/**
 * Generates an SVG schematic/projection directly from active model or StagedJSON inputs.
 */
export function exportModelToSvg(inputs = {}, options = {}) {
  const bridgeResult = exportModelToGraphicIrList(inputs, options);
  const view = options.view && options.view !== 'auto' ? options.view : bridgeResult.defaultSvgView;
  const svg = renderGraphicIrToSvg(bridgeResult.items, {
    ...options,
    view,
    worldUp: options.worldUp || bridgeResult.worldUp,
    sourceName: options.sourceName || inputs.sourceName || inputs.model?.sourceName || ''
  });
  return {
    schema: GRAPHIC_MODEL_BRIDGE_SCHEMA,
    view,
    sheetMode: options.sheetMode === 'drawing' ? 'drawing' : 'model-only',
    svg,
    itemCount: bridgeResult.items.length,
    summary: bridgeResult.summary
  };
}

function indexModelElementsByNode(elements) {
  const map = new Map();
  for (const el of elements || []) {
    for (const raw of [el.fromNode, el.toNode]) {
      const k = String(raw ?? '').trim();
      if (!k) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(el);
    }
  }
  return map;
}

function lookupNodePos(nodes, key) {
  if (!nodes || !key) return null;
  const node = nodes.get?.(key) || (/^\d+$/.test(key) ? nodes.get?.(String(Number(key))) : null);
  return node ? [Number(node.x) || 0, Number(node.y) || 0, Number(node.z) || 0] : null;
}

function inferTangentFromNodeIndex(index, key) {
  const list = index.get(key) || (/^\d+$/.test(key) ? index.get(String(Number(key))) : null) || [];
  if (!list.length) return [1, 0, 0];
  const el = list[0];
  const t = [Number(el.dx) || 0, Number(el.dy) || 0, Number(el.dz) || 0];
  return vecLength(t) > 1e-6 ? normalize(t) : [1, 0, 0];
}

function inferOdFromNodeIndex(index, key) {
  const list = index.get(key) || (/^\d+$/.test(key) ? index.get(String(Number(key))) : null) || [];
  if (!list.length) return 100;
  return positiveNumber(list[0].props?.odMm ?? list[0].props?.nominalBoreMm ?? list[0].props?.bore, 100);
}

function parseVecOrNull(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 3) {
    const v = [Number(value[0]), Number(value[1]), Number(value[2])];
    return v.every(Number.isFinite) ? v : null;
  }
  if (typeof value === 'object') {
    const v = [Number(value.x ?? value.X), Number(value.y ?? value.Y), Number(value.z ?? value.Z)];
    return v.every(Number.isFinite) ? v : null;
  }
  const nums = String(value).match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  return nums && nums.length >= 3 ? [Number(nums[0]), Number(nums[1]), Number(nums[2])] : null;
}

function parseScalar(value, fallback) {
  const match = String(value ?? '').match(/[-+]?\d*\.?\d+/);
  if (!match) return fallback;
  const n = Number(match[0]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function buildIsonoteLookup(exportModel) {
  const byId = new Map();
  const byNode = new Map();
  const root = exportModel?.root;
  if (!root || !Array.isArray(root.children)) return { byId, byNode };
  const annGroup = root.children.find((child) => child?.name === 'ANNOTATIONS');
  for (const node of annGroup?.children || []) {
    const attrs = node?.attributes || {};
    if (attrs.TYPE !== 'ISONOTE_NAME_PLATE') continue;
    const text = String(attrs.BOARD_TEXT || attrs.ISONOTE || attrs.TEXT || '').trim();
    if (!text) continue;
    const physId = String(attrs.PHYSICAL_SUPPORT_ID || '').trim();
    const noteName = String(attrs.SOURCE_NOTE_NAME || '').trim();
    const nodeKey = String(attrs.NODE ?? attrs.DISPLAY_NODE_LABEL ?? '').trim();
    if (physId && physId !== 'N/A') byId.set(physId, text);
    if (noteName && noteName !== 'N/A') byId.set(noteName, text);
    if (nodeKey && nodeKey !== 'N/A' && !byNode.has(nodeKey)) byNode.set(nodeKey, text);
  }
  return { byId, byNode };
}

function lookupIsonoteText(lookup, { physicalSupportId, id, node, sourceNoteName, directText }) {
  const direct = String(directText || '').trim();
  if (direct) return direct;
  if (physicalSupportId && lookup.byId.has(String(physicalSupportId))) return lookup.byId.get(String(physicalSupportId));
  if (id && lookup.byId.has(String(id))) return lookup.byId.get(String(id));
  if (sourceNoteName && lookup.byId.has(String(sourceNoteName))) return lookup.byId.get(String(sourceNoteName));
  const nodeKey = String(node ?? '').trim();
  if (nodeKey && lookup.byNode.has(nodeKey)) return lookup.byNode.get(nodeKey);
  if (nodeKey && /^\d+$/.test(nodeKey) && lookup.byNode.has(String(Number(nodeKey)))) {
    return lookup.byNode.get(String(Number(nodeKey)));
  }
  return '';
}
