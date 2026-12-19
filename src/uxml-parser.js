import { LENGTH_UNIT_FACTORS } from './length-units.js';
import { parseNativeUxmlXml, stripLeadingBom } from './uxml-native-xml.js';
import {
  UxmlAxesError,
  certainHost,
  directionsHeld,
  problems as collectAxesProblems,
  readAxes,
  rowProblem
} from '../vendor/uxml-axes/uxml-axes.mjs';

const CORE_UXML_RESTRAINT_KINDS = new Set(['ANCHOR', 'REST', 'SPRING', 'GUIDE', 'LINESTOP', 'RESTRAINT']);

const DEFAULT_UNITS = Object.freeze({ coordinates: 'MM', bore: 'MM', length: 'MM' });


const SUPPORTED_ROTATION_UNITS = new Set(['DEG', 'DEGREE', 'DEGREES', 'RAD', 'RADIAN', 'RADIANS']);

// ASME B36.10 outside diameters (mm) keyed separately by imperial NPS and metric DN to avoid '20' (DN20 vs NPS 20) collisions.
const ASME_NPS_OD_MM = Object.freeze({
  '0.5': 21.3, '1/2': 21.3,
  '0.75': 26.7, '3/4': 26.7,
  '1': 33.4,
  '1.25': 42.2, '1-1/4': 42.2,
  '1.5': 48.3, '1-1/2': 48.3,
  '2': 60.3,
  '2.5': 73.0, '2-1/2': 73.0,
  '3': 88.9,
  '4': 114.3,
  '5': 141.3,
  '6': 168.3,
  '8': 219.1,
  '10': 273.1,
  '12': 323.9,
  '14': 355.6,
  '16': 406.4,
  '18': 457.2,
  '20': 508.0,
  '24': 609.6
});

const DN_OD_MM = Object.freeze({
  '15': 21.3,
  '20': 26.7,
  '25': 33.4,
  '32': 42.2,
  '40': 48.3,
  '50': 60.3,
  '65': 73.0,
  '80': 88.9,
  '100': 114.3,
  '125': 141.3,
  '150': 168.3,
  '200': 219.1,
  '250': 273.1,
  '300': 323.9,
  '350': 355.6,
  '400': 406.4,
  '450': 457.2,
  '500': 508.0,
  '600': 609.6
});

const START_ROLE_PATTERNS = [
  'PIPE_END_1', 'TEE_RUN_IN', 'REDUCER_END_1', 'FLANGE_END_1',
  'GASKET_END_1', 'VALVE_END_1', 'OLET_HEADER_TAP', 'RUN_IN', 'EP1', 'START', 'END_1'
];

const END_ROLE_PATTERNS = [
  'PIPE_END_2', 'TEE_RUN_OUT', 'REDUCER_END_2', 'FLANGE_END_2',
  'GASKET_END_2', 'VALVE_END_2', 'OLET_BRANCH_OUT', 'RUN_OUT', 'EP2', 'END', 'END_2'
];

const CP_ROLE_PATTERNS = ['CP', 'CENTER', 'CENTRE', 'MIDPOINT'];
const BRANCH_ROLE_PATTERNS = ['TEE_BRANCH_OUT', 'BRANCH_OUT', 'BRANCH', 'BP'];

export function isUxmlDocument(value) {
  const doc = unwrapUxmlDocument(value);
  if (!doc || typeof doc !== 'object') return false;
  const hasTopologyArrays = Array.isArray(doc.components)
    && (Array.isArray(doc.anchors) || Array.isArray(doc.ports) || Array.isArray(doc.segments));
  if (!hasTopologyArrays) return false;
  if (doc.schemaVersion || doc.profile) return true;
  return Array.isArray(doc.components) && Array.isArray(doc.segments) && Array.isArray(doc.anchors);
}

export function unwrapUxmlDocument(value) {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value.components)) return value;
  for (const key of ['uxml', 'uxmlDocument', 'document', 'data', 'payload', 'model']) {
    if (value[key] && typeof value[key] === 'object') {
      const inner = unwrapUxmlDocument(value[key]);
      if (inner) return inner;
    }
  }
  return null;
}

export function parseUxmlText(text, options = {}) {
  const stripped = stripLeadingBom(text).trim();
  if (!stripped) {
    throw new Error('Empty UXML source.');
  }
  if (stripped.startsWith('<') || options.sourceTransport === 'xml') {
    const doc = parseNativeUxmlXml(text);
    return parseUxmlDocument(doc, { ...options, sourceTransport: 'xml' });
  }
  let json;
  try {
    json = JSON.parse(stripped);
  } catch (err) {
    throw new Error(`Invalid UXML JSON: ${err.message}`);
  }
  const doc = unwrapUxmlDocument(json);
  if (!isUxmlDocument(doc)) {
    throw new Error('JSON is not a recognized UXML topology document.');
  }
  return parseUxmlDocument(doc, { ...options, sourceTransport: 'json' });
}

export function parseUxmlDocument(doc, options = {}) {
  if (!doc || typeof doc !== 'object') {
    throw new Error('Invalid UXML document: expected object.');
  }
  let axesInfo;
  try {
    axesInfo = readAxes(doc);
  } catch (err) {
    if (err instanceof UxmlAxesError && err.code === 'AXES_MISSING_INPUTXML') {
      throw new UxmlAxesError(
        err.code,
        'made from an InputXML and does not state which way is up. Convert the InputXML again with a uxml-axes/1 header.axes block.'
      );
    }
    throw err;
  }
  let axesContractProblems = [];
  try {
    axesContractProblems = collectAxesProblems(doc);
  } catch {
    axesContractProblems = [];
  }
  const coordinateUnit = String(doc.units?.coordinates || 'MM').trim().toUpperCase();
  const unitContradiction = axesInfo.stated && LENGTH_UNIT_FACTORS[coordinateUnit] !== 1
    ? `AXES_UNIT_CONTRADICTION: header.axes states mm but Units.coordinates is "${doc.units.coordinates}"; coordinates are read in ${doc.units.coordinates}.`
    : null;

  const sourceTransport = options.sourceTransport || 'json';
  const schemaVersion = String(doc.schemaVersion || '');
  const isNativeStrict = sourceTransport === 'xml' || schemaVersion === 'uxml-topology-v1';

  const unitInfo = normalizeDocumentUnits(doc.units, {
    requireCoordinateUnit: sourceTransport === 'xml'
  });
  if (unitInfo.errors.length && isNativeStrict) {
    throw new Error(unitInfo.errors[0]);
  }

  const anchors = indexUniqueById(doc.anchors || [], 'anchors', isNativeStrict);
  const ports = indexUniqueById(doc.ports || [], 'ports', isNativeStrict);
  const segments = indexUniqueById(doc.segments || [], 'segments', isNativeStrict);
  const componentsById = indexUniqueById(doc.components || [], 'components', isNativeStrict);
  indexUniqueById(doc.supports || [], 'supports', isNativeStrict);

  const rawComponents = [...componentsById.values()];
  const sourceOrderIndex = new Map(rawComponents.map((c, idx) => [c, idx]));
  const components = rawComponents.sort((a, b) => compareSourceOrder(a, b, sourceOrderIndex));
  const pipelinesMap = indexUniqueById(doc.pipelines || [], 'pipelines', isNativeStrict, (p) => p?.id || p?.pipelineRef);
  const pipelineByRef = new Map();
  for (const [pid, p] of pipelinesMap.entries()) {
    pipelineByRef.set(pid, p);
    if (p?.pipelineRef && !pipelineByRef.has(String(p.pipelineRef))) {
      pipelineByRef.set(String(p.pipelineRef), p);
    }
  }

  const nodes = new Map();
  const anchorNodeIds = new Map();
  const claimedNodeIds = new Set();
  let nextAutoNode = 10;

  const allocNodeId = (anchor) => {
    const preferred = numericNodeId(anchor?.nodeNumber ?? anchor?.nodeLabel);
    if (preferred && !claimedNodeIds.has(preferred)) {
      claimedNodeIds.add(preferred);
      return preferred;
    }
    while (claimedNodeIds.has(String(nextAutoNode))) nextAutoNode += 10;
    const allocated = String(nextAutoNode);
    claimedNodeIds.add(allocated);
    nextAutoNode += 10;
    return allocated;
  };

  const ensureNode = (anchorId, fallbackPointMm = null, context = '') => {
    const key = String(anchorId || '');
    if (!key) {
      throw new Error(`Missing required anchor reference${context ? ` for ${context}` : ''}.`);
    }
    if (anchorNodeIds.has(key)) {
      return nodes.get(anchorNodeIds.get(key));
    }
    const anchor = anchors.get(key) || null;
    if (isNativeStrict && !anchor) {
      throw new Error(`Invalid UXML anchor reference "${key}"${context ? ` on ${context}` : ''}: anchor not found.`);
    }
    const rawPt = pointFrom(anchor?.point);
    const pointMm = rawPt
      ? scalePoint(rawPt, unitInfo.coordFactor)
      : (fallbackPointMm && !isNativeStrict ? fallbackPointMm : null);
    if (!pointMm) {
      throw new Error(`Missing or invalid coordinates on required anchor "${key}"${context ? ` (${context})` : ''}.`);
    }
    const id = allocNodeId(anchor);
    const labelRaw = anchor?.nodeLabel ?? anchor?.nodeNumber ?? '';
    const node = {
      id,
      x: pointMm[0],
      y: pointMm[1],
      z: pointMm[2],
      rawPoint: rawPt || pointMm,
      coordUnit: unitInfo.sourceUnits.coordinates || 'MM',
      displayNodeLabel: labelRaw !== '' ? String(labelRaw) : id,
      sourceAnchorId: key,
      source: 'UXML'
    };
    nodes.set(id, node);
    anchorNodeIds.set(key, id);
    return node;
  };

  const connectionAudit = extractConnections(components, ports, doc.supports || [], anchors, segments, isNativeStrict);
  const resolvedComponentOdMap = buildComponentOdMap(components);

  const elements = [];
  const omittedItems = [];
  const cornerElbowCandidates = [];
  const warnings = [...unitInfo.errors];
  const axesDiagnostics = [];
  if (unitContradiction) {
    warnings.push(unitContradiction);
    axesDiagnostics.push({ level: 'warn', code: 'AXES_UNIT_CONTRADICTION', message: unitContradiction });
  }
  if (!axesInfo.stated && axesInfo.warning) {
    warnings.push(axesInfo.warning);
    axesDiagnostics.push({ level: 'warn', code: 'AXES_NOT_STATED', message: axesInfo.warning });
  }
  const countsByFamily = {};

  for (const component of components) {
    const rawType = rawComponentType(component);
    countsByFamily[rawType] = (countsByFamily[rawType] || 0) + 1;

    if (isSupportComponent(component)) continue;

    if (isVisualCornerPlaceholder(component)) {
      cornerElbowCandidates.push(component);
      continue;
    }

    if (isNativeStrict) {
      validateComponentReferences(component, anchors, ports, segments);
    }

    const componentSegments = segmentRefsForComponent(component, segments);
    if (!componentSegments.length) {
      const el = elementFromComponentAnchors(
        component, anchors, ports, ensureNode, pipelineByRef, unitInfo, resolvedComponentOdMap, isNativeStrict
      );
      if (el) elements.push(el);
      else omittedItems.push({ id: component.id || component.name || 'unnamed-component', type: rawType, reason: 'No geometry segments or endpoints.' });
      continue;
    }

    for (const segment of componentSegments) {
      const el = elementFromSegment(
        component, segment, anchors, ports, ensureNode, pipelineByRef, unitInfo, resolvedComponentOdMap, isNativeStrict
      );
      if (el) elements.push(el);
      else omittedItems.push({ id: component.id || segment.id || 'unnamed-segment', type: rawType, reason: 'Segment has no valid endpoint pair.' });
    }
  }

  // Enrich inline bore-matched components (e.g. VALVE / GASKET OD from connected pipe)
  propagateConnectedPhysicalOds(elements, connectionAudit.declared);

  const elbowResult = reconstructCornerElbowsAndTrimPipes({
    cornerElbowCandidates,
    elements,
    anchors,
    ports,
    ensureNode,
    pipelineByRef,
    unitInfo,
    resolvedComponentOdMap,
    omittedItems,
    warnings
  });

  const supportResult = reconcileUxmlSupports({
    doc,
    components,
    anchors,
    ports,
    segments,
    elements,
    ensureNode,
    unitInfo,
    isNativeStrict
  });
  warnings.push(...supportResult.warnings);
  omittedItems.push(...supportResult.omittedItems);
  const supportDiagnostics = supportResult.diagnostics || [];

  const elementCount = elements.length;
  const physicalSupportCount = supportResult.physicalSupportCount;
  const restraintCount = supportResult.restraints.length;

  return {
    doc,
    sourceKind: 'UXML',
    sourceTransport,
    sourceSchemaVersion: schemaVersion,
    sourceProfile: String(doc.profile || ''),
    axes: {
      version: axesInfo.stated ? doc.header.axes.version : 'uxml-axes/1',
      stated: axesInfo.stated,
      storedUp: '+Z',
      source: axesInfo.source,
      warning: axesInfo.warning || null,
      problems: axesContractProblems
    },
    units: {
      coordinates: 'MM',
      bore: 'MM',
      length: 'MM',
      sourceUnits: unitInfo.sourceUnits
    },
    sourceUnits: unitInfo.sourceUnits,
    elements,
    nodes,
    restraints: supportResult.restraints,
    lineMap: new Map(),
    isonoteMap: new Map(),
    uxmlConnections: connectionAudit,
    uxmlAudit: {
      schemaVersion,
      profile: String(doc.profile || ''),
      transport: sourceTransport,
      axes: {
        stated: axesInfo.stated,
        storedUp: '+Z',
        source: axesInfo.source,
        warning: axesInfo.warning || null,
        problems: axesContractProblems
      },
      sourceUnits: unitInfo.sourceUnits,
      normalizedUnits: { coordinates: 'MM', length: 'MM', bore: 'MM' },
      sourceCounts: {
        components: components.length,
        anchors: anchors.size,
        ports: ports.size,
        segments: segments.size,
        supports: (doc.supports || []).length
      },
      countsByFamily,
      exportedComponentCount: elementCount,
      synthesizedCornerElbowCount: elbowResult.renderedCount,
      trimmedPipeCount: elbowResult.trimmedPipeCount,
      physicalSupportCount,
      restraintCount,
      notUnderstoodRestraintCount: supportResult.restraints.filter((r) => r.notUnderstood).length,
      declaredConnectionCount: connectionAudit.declared.length,
      advisoryAssociationCount: connectionAudit.advisory.length,
      omittedItems,
      warnings: [...new Set(warnings)]
    },
    diagnostics: [
      ...(doc.diagnostics || []),
      ...axesDiagnostics,
      ...supportDiagnostics,
      ...omittedItems.map((item) => ({ level: 'warn', code: 'UXML_ITEM_OMITTED', componentId: item.id, reason: item.reason }))
    ],
    rawUxml: doc
  };
}

function normalizeDocumentUnits(rawUnits, { requireCoordinateUnit = false } = {}) {
  const sourceUnits = rawUnits && typeof rawUnits === 'object' ? { ...rawUnits } : {};
  const errors = [];

  const coordRaw = sourceUnits.coordinates;
  if (requireCoordinateUnit && !String(coordRaw ?? '').trim()) {
    errors.push('Missing required "coordinates" unit declaration in native UXML <Units>.');
  }

  const coordParsed = resolveUnitFactor(coordRaw || DEFAULT_UNITS.coordinates, 'Units.coordinates');
  if (coordParsed.error) errors.push(coordParsed.error);
  const coordFactor = coordParsed.factor ?? 1;

  const lengthParsed = resolveUnitFactor(sourceUnits.length || coordRaw || DEFAULT_UNITS.length, 'Units.length');
  if (lengthParsed.error) errors.push(lengthParsed.error);
  const lengthFactor = lengthParsed.factor ?? coordFactor;

  const boreParsed = resolveUnitFactor(sourceUnits.bore || coordRaw || DEFAULT_UNITS.bore, 'Units.bore');
  if (boreParsed.error) errors.push(boreParsed.error);
  const boreFactor = boreParsed.factor ?? coordFactor;

  const rotRaw = String(sourceUnits.rotation ?? '').trim();
  if (rotRaw && !SUPPORTED_ROTATION_UNITS.has(rotRaw.toUpperCase())) {
    errors.push(`Unsupported rotation unit "${rotRaw}" in Units.rotation.`);
  }

  return {
    sourceUnits,
    coordFactor,
    lengthFactor,
    boreFactor,
    errors
  };
}

function resolveUnitFactor(value, fieldLabel) {
  const raw = String(value ?? '').trim();
  if (!raw) return { unit: '', factor: null, error: null };
  const factor = LENGTH_UNIT_FACTORS[raw.toUpperCase()] ?? null;
  if (factor == null) {
    return { unit: raw, factor: null, error: `Unsupported unit "${raw}" in ${fieldLabel}.` };
  }
  return { unit: raw, factor, error: null };
}

function indexUniqueById(items, label, isStrict, idGetter = (item) => item?.id) {
  const map = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      if (isStrict) throw new Error(`Invalid entry in UXML ${label}: expected object.`);
      continue;
    }
    const id = String(idGetter(item) || '').trim();
    if (!id) {
      if (isStrict) throw new Error(`Missing required "id" in UXML ${label}.`);
      continue;
    }
    if (map.has(id) && isStrict) {
      throw new Error(`Conflicting duplicate id "${id}" in UXML ${label}.`);
    }
    if (!map.has(id)) map.set(id, item);
  }
  return map;
}

function validateComponentReferences(component, anchors, ports, segments) {
  const cid = component.id || component.name || '<unknown>';
  for (const aid of component.anchorIds || []) {
    if (!anchors.has(String(aid))) {
      throw new Error(`Component "${cid}" references missing anchor "${aid}".`);
    }
  }
  for (const pid of component.portIds || []) {
    const port = ports.get(String(pid));
    if (!port) {
      throw new Error(`Component "${cid}" references missing port "${pid}".`);
    }
    if (port.componentId && String(port.componentId) !== String(component.id)) {
      throw new Error(`Conflicting component reference on port "${pid}": owned by "${port.componentId}", listed on "${cid}".`);
    }
    if (port.anchorId && !anchors.has(String(port.anchorId))) {
      throw new Error(`Port "${pid}" on "${cid}" references missing anchor "${port.anchorId}".`);
    }
  }
  for (const sid of component.segmentIds || []) {
    const seg = segments.get(String(sid));
    if (!seg) {
      throw new Error(`Component "${cid}" references missing segment "${sid}".`);
    }
    if (seg.componentId && String(seg.componentId) !== String(component.id)) {
      throw new Error(`Conflicting component reference on segment "${sid}": owned by "${seg.componentId}", listed on "${cid}".`);
    }
  }
}

function elementFromSegment(component, segment, anchors, ports, ensureNode, pipelineByRef, unitInfo, odMap, isNativeStrict) {
  if (segment.lengthUnit) {
    const u = resolveUnitFactor(segment.lengthUnit, `segment "${segment.id}".lengthUnit`);
    if (u.error && isNativeStrict) throw new Error(u.error);
  }
  if (component.boreUnit) {
    const u = resolveUnitFactor(component.boreUnit, `component "${component.id}".boreUnit`);
    if (u.error && isNativeStrict) throw new Error(u.error);
  }

  const startResolution = resolveEndpointAnchor(segment.startAnchorId, component, 'START', anchors, ports, isNativeStrict, segment.id);
  const endResolution = resolveEndpointAnchor(segment.endAnchorId, component, 'END', anchors, ports, isNativeStrict, segment.id);
  if (!startResolution || !endResolution) return null;

  const from = ensureNode(startResolution.id, null, `${component.id} START`);
  const to = ensureNode(endResolution.id, null, `${component.id} END`);
  return buildElement(component, segment, from, to, anchors, ports, pipelineByRef, unitInfo, odMap, isNativeStrict);
}

function elementFromComponentAnchors(component, anchors, ports, ensureNode, pipelineByRef, unitInfo, odMap, isNativeStrict) {
  const startAnchor = findRoleAnchor(component, 'START', anchors, ports, isNativeStrict);
  const endAnchor = findRoleAnchor(component, 'END', anchors, ports, isNativeStrict);
  let fromAnchor = startAnchor;
  let toAnchor = endAnchor;

  if (!fromAnchor || !toAnchor) {
    const runAnchorIds = (component.anchorIds || []).filter((id) => {
      const role = upper(anchors.get(String(id))?.role);
      return !CP_ROLE_PATTERNS.includes(role) && !BRANCH_ROLE_PATTERNS.includes(role);
    });
    const fallbackIds = runAnchorIds.length ? runAnchorIds : [
      ...(component.anchorIds || []),
      ...(component.portIds || []).map((pid) => ports.get(String(pid))?.anchorId).filter(Boolean)
    ];
    const unique = [...new Set(fallbackIds.map(String))];
    if (unique.length < 2) {
      if (isNativeStrict && unique.length === 1) {
        throw new Error(`Component "${component.id}" is missing two distinct endpoint anchors.`);
      }
      return null;
    }
    fromAnchor = fromAnchor || anchors.get(unique[0]) || null;
    toAnchor = toAnchor || anchors.get(unique.find((id) => id !== fromAnchor?.id) || '') || null;
  }
  if (!fromAnchor || !toAnchor || fromAnchor.id === toAnchor.id) {
    if (isNativeStrict) {
      throw new Error(`Component "${component.id}" is missing two distinct required endpoint anchors.`);
    }
    return null;
  }

  const from = ensureNode(fromAnchor.id, null, `${component.id} EP1`);
  const to = ensureNode(toAnchor.id, null, `${component.id} EP2`);
  return buildElement(component, null, from, to, anchors, ports, pipelineByRef, unitInfo, odMap, isNativeStrict);
}

function resolveEndpointAnchor(segmentAnchorId, component, side, anchors, ports, isNativeStrict, segId) {
  const segAnchor = segmentAnchorId ? anchors.get(String(segmentAnchorId)) : null;
  if (isNativeStrict && segmentAnchorId && !segAnchor) {
    throw new Error(`Segment "${segId}" on "${component.id}" references missing ${side} anchor "${segmentAnchorId}".`);
  }
  const roleAnchor = findRoleAnchor(component, side, anchors, ports, isNativeStrict);
  if (isNativeStrict && segAnchor && roleAnchor && segAnchor.id !== roleAnchor.id) {
    if ((component.segmentIds || []).length <= 1) {
      throw new Error(`Conflicting ${side} anchor on "${component.id}": segment uses "${segAnchor.id}", role port/anchor uses "${roleAnchor.id}".`);
    }
  }
  return segAnchor || roleAnchor || null;
}

function findRoleAnchor(component, side, anchors, ports, isStrict = false) {
  const patterns = side === 'START' ? START_ROLE_PATTERNS : side === 'END' ? END_ROLE_PATTERNS : side === 'CP' ? CP_ROLE_PATTERNS : BRANCH_ROLE_PATTERNS;
  const portMatches = [];
  for (const pid of component.portIds || []) {
    const port = ports.get(String(pid));
    if (!port) continue;
    const role = upper(port.role);
    if (patterns.some((pat) => role === pat || role.endsWith(`_${pat}`))) {
      const anchor = anchors.get(String(port.anchorId || ''));
      if (anchor) portMatches.push(anchor);
    }
  }
  if (portMatches.length) {
    const distinctIds = new Set(portMatches.map((a) => a.id));
    if (isStrict && distinctIds.size > 1 && (side === 'START' || side === 'END')) {
      throw new Error(`Conflicting duplicate ${side} port anchors on "${component.id}": ${[...distinctIds].join(', ')}`);
    }
    return portMatches[0];
  }
  const anchorMatches = [];
  for (const aid of component.anchorIds || []) {
    const anchor = anchors.get(String(aid));
    if (!anchor) continue;
    const role = upper(anchor.role);
    if (patterns.some((pat) => role === pat || role.endsWith(`_${pat}`))) {
      anchorMatches.push(anchor);
    }
  }
  if (anchorMatches.length) {
    const distinctIds = new Set(anchorMatches.map((a) => a.id));
    if (isStrict && distinctIds.size > 1 && (side === 'START' || side === 'END')) {
      throw new Error(`Conflicting duplicate ${side} anchors on "${component.id}": ${[...distinctIds].join(', ')}`);
    }
    return anchorMatches[0];
  }
  return null;
}

function buildElement(component, segment, from, to, anchors, ports, pipelineByRef, unitInfo, odMap, isNativeStrict = false) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const id = safeId(component.id || component.refNo || component.name || segment?.id || `UXML_${from.id}_${to.id}`);
  const rawType = rawComponentType(component);
  const cleanType = normalizeComponentType(rawType, component.normalizedType);
  const pipeline = pipelineByRef.get(String(component.pipelineRef || ''));
  const lineNo = component.lineKey || component.lineNo || pipeline?.lineNo || component.pipelineRef || 'UXML';

  const boreInfo = chooseElementBore(component, segment, unitInfo, isNativeStrict);
  const geomInfo = resolveComponentGeometry(component, segment, boreInfo, unitInfo, odMap.get(String(component.id || '')), isNativeStrict);

  const ep1Anchor = findRoleAnchor(component, 'START', anchors, ports);
  const ep2Anchor = findRoleAnchor(component, 'END', anchors, ports);
  const cpAnchor = findRoleAnchor(component, 'CP', anchors, ports);
  const branchAnchor = findRoleAnchor(component, 'BRANCH', anchors, ports);
  const ep1PointMm = ep1Anchor && pointFrom(ep1Anchor.point) ? scalePoint(pointFrom(ep1Anchor.point), unitInfo.coordFactor) : null;
  const ep2PointMm = ep2Anchor && pointFrom(ep2Anchor.point) ? scalePoint(pointFrom(ep2Anchor.point), unitInfo.coordFactor) : null;
  const cpPointMm = cpAnchor && pointFrom(cpAnchor.point) ? scalePoint(pointFrom(cpAnchor.point), unitInfo.coordFactor) : null;
  const branchPointMm = branchAnchor && pointFrom(branchAnchor.point) ? scalePoint(pointFrom(branchAnchor.point), unitInfo.coordFactor) : null;
  const rawAttributes = { ...(component.rawAttributes || {}) };
  const routeId = component.rawAttributes?.routeId || component.rawAttributes?.ROUTE_ID || '';
  const authoredOperatorDir = pointFrom(
    component.operatorDir
    ?? component.derived?.engineeringGeometry?.operatorDir
    ?? rawAttributes.operatorDir
  );

  const props = {
    id,
    refNo: component.refNo || component.name || id,
    type: cleanType,
    meshRole: rawType,
    fromNode: from.id,
    toNode: to.id,
    lineNo,
    lineNoSource: component.lineKey ? 'UXML lineKey' : component.pipelineRef ? 'UXML pipelineRef' : 'UXML fallback',
    pipelineRef: component.pipelineRef || '',
    lineKey: component.lineKey || '',
    routeId,
    bore: boreInfo.raw || (boreInfo.valueMm != null ? String(boreInfo.valueMm) : 'N/A'),
    nominalBoreMm: boreInfo.valueMm,
    odMm: geomInfo.odMm,
    odSource: geomInfo.odSource,
    smallOdMm: geomInfo.smallOdMm,
    branchOdMm: geomInfo.branchOdMm,
    wallThicknessMm: geomInfo.wallThicknessMm,
    faceToFaceMm: geomInfo.faceToFaceMm,
    valveOverallHeightMm: geomInfo.valveOverallHeightMm,
    valveHandwheelDiaMm: geomInfo.valveHandwheelDiaMm,
    valveSubtype: geomInfo.valveSubtype,
    flangeThicknessMm: geomInfo.flangeThicknessMm,
    flangeHubBaseOdMm: geomInfo.flangeHubBaseOdMm,
    flangeHubEndOdMm: geomInfo.flangeHubEndOdMm,
    flangeHubLengthMm: geomInfo.flangeHubLengthMm,
    flangeMatingFace: geomInfo.flangeMatingFace,
    flangeBoltCircleMm: geomInfo.flangeBoltCircleMm,
    flangeBoltHoleMm: geomInfo.flangeBoltHoleMm,
    flangeBoltCount: geomInfo.flangeBoltCount,
    branchBore: boreInfo.branchRaw || (boreInfo.branchValueMm != null ? String(boreInfo.branchValueMm) : ''),
    branchBoreMm: boreInfo.branchValueMm,
    startBore: boreInfo.startRaw || '',
    endBore: boreInfo.endRaw || '',
    ep1PointMm,
    ep2PointMm,
    cpPointMm,
    branchPointMm,
    cpAnchorId: cpAnchor?.id || '',
    branchAnchorId: branchAnchor?.id || '',
    untrimmedDeltaMm: [dx, dy, dz],
    ...(authoredOperatorDir ? { operatorDir: authoredOperatorDir } : {}),
    wallThickness: rawValue(geomInfo.wallThicknessMm ?? rawAttributes.WALL_THICK ?? rawAttributes.WALL_THICKNESS ?? component.normalized?.wallThickness),
    materialThickness: rawValue(geomInfo.wallThicknessMm ?? rawAttributes.WALL_THICK ?? rawAttributes.WALL_THICKNESS ?? component.normalized?.wallThickness),
    material: rawValue(rawAttributes.MTXX || rawAttributes.MATERIAL || rawAttributes.MATERIAL_NAME || component.normalized?.material),
    pressure: rawValue(rawAttributes['PRESSURE-1'] ?? rawAttributes.PRESSURE1 ?? rawAttributes.PRESSURE ?? component.normalized?.pressure),
    hydroPressure: rawValue(rawAttributes.HYDRO_PRESSURE || rawAttributes.HYDROTEST_PRESSURE || component.normalized?.hydroPressure),
    temp1: rawValue(rawAttributes['TEMPERATURE-1'] ?? rawAttributes.TEMP_EXP_C1 ?? rawAttributes.TEMP1 ?? component.normalized?.temp1),
    temp2: rawValue(rawAttributes.TEMP_EXP_C2 ?? rawAttributes.TEMP2 ?? component.normalized?.temp2),
    temp3: rawValue(rawAttributes.TEMP_EXP_C3 ?? rawAttributes.TEMP3 ?? component.normalized?.temp3),
    source: 'UXML',
    rigidType: rawType,
    rigidWeight: geomInfo.weightKg ?? rawAttributes.WEIGHT ?? rawAttributes.CMPWEIGHTDRY ?? '',
    bendRadius: geomInfo.bendRadiusMm ?? rawAttributes.RADI ?? rawAttributes.BEND_RADIUS ?? component.normalized?.bendRadius ?? '',
    bendAngle: geomInfo.bendAngleDeg ?? rawAttributes.ANGL ?? rawAttributes.BEND_ANGLE ?? component.normalized?.bendAngle ?? '',
    explicitLengthMm: segment?.length != null ? scaleSegmentLength(segment, unitInfo) : null,
    schedule: component.normalized?.schedule || rawAttributes.SCHEDULE || '',
    pipingClass: rawAttributes['PIPING-CLASS'] || rawAttributes.pipingClass || '',
    sourceUnits: {
      coordinates: unitInfo.sourceUnits.coordinates || 'MM',
      bore: component.boreUnit || unitInfo.sourceUnits.bore || 'MM',
      length: segment?.lengthUnit || unitInfo.sourceUnits.length || 'MM'
    },
    rawAttributes,
    uxmlComponentId: component.id || '',
    uxmlSegmentId: segment?.id || '',
    uxmlNormalizedType: component.normalizedType || '',
    engineeringGeometryStatus: component.derived?.engineeringGeometryStatus || '',
    geometryDiagnostics: component.diagnostics || []
  };

  return {
    id,
    fromNode: from.id,
    toNode: to.id,
    from,
    to,
    dx,
    dy,
    dz,
    type: cleanType,
    rawType,
    props,
    sourceComponent: component,
    sourceSegment: segment
  };
}

function resolveComponentGeometry(component, segment, boreInfo, unitInfo, preResolvedOd = null, isStrict = false) {
  const eng = component.derived?.engineeringGeometry || {};
  const dims = component.derived?.dimensions || {};
  const raw = component.rawAttributes || {};
  const catIdentity = parseJsonSafe(raw['CATALOGUE-IDENTITY']);
  const cType = upper(rawComponentType(component));
  const lengthFactor = resolveUnitFactor(segment?.lengthUnit || '', 'segment.lengthUnit').factor ?? unitInfo.lengthFactor;
  const boreFactor = resolveUnitFactor(component.boreUnit || '', 'component.boreUnit').factor ?? unitInfo.boreFactor;
  const effectiveBoreUnit = component.boreUnit || unitInfo.sourceUnits.bore || unitInfo.sourceUnits.coordinates || 'MM';

  let odMm = null;
  let odSource = 'unresolved';

  const pickOdFromObject = (obj, sourcePrefix, allowTypeSpecific = true) => {
    if (!obj || typeof obj !== 'object') return false;
    const keys = allowTypeSpecific
      ? (cType === 'FLANGE' ? ['flangeOdMm', 'odMm']
        : cType === 'GASKET' ? ['gasketOdMm', 'odMm']
        : cType === 'OLET' ? ['oletOdMm', 'odMm']
        : ['odMm'])
      : ['odMm'];
    for (const k of keys) {
      const val = positiveFinite(obj[k]);
      if (val != null) {
        odMm = val;
        odSource = `${sourcePrefix}.${k}`;
        return true;
      }
    }
    return false;
  };

  if (!pickOdFromObject(eng, 'derived.engineeringGeometry')) {
    if (!pickOdFromObject(dims, 'derived.dimensions', false)) {
      const explicitRawOd = firstPositiveLength(
        [
          [raw.odMm, 1, 'rawAttributes.odMm'],
          [raw.OD_MM, 1, 'rawAttributes.OD_MM'],
          [raw.outsideDiameterMm, 1, 'rawAttributes.outsideDiameterMm'],
          [raw.OUTSIDE_DIAMETER_MM, 1, 'rawAttributes.OUTSIDE_DIAMETER_MM'],
          [raw.od, boreFactor, 'rawAttributes.od'],
          [raw.OUTSIDE_DIAMETER, boreFactor, 'rawAttributes.OUTSIDE_DIAMETER'],
          [catIdentity?.odMm, 1, 'rawAttributes.CATALOGUE-IDENTITY.odMm'],
          [preResolvedOd, 1, 'derived.connectedOdMm']
        ],
        isStrict
      );
      if (explicitRawOd) {
        odMm = explicitRawOd.valueMm;
        odSource = explicitRawOd.source;
      } else {
        const catalogueMatch = lookupQualifiedCatalogueOd(component, raw, effectiveBoreUnit);
        if (catalogueMatch) {
          odMm = catalogueMatch.odMm;
          odSource = catalogueMatch.source;
        } else if (cType !== 'PIPE' && boreInfo.valueMm != null && !(Object.prototype.hasOwnProperty.call(eng, 'odMm') && eng.odMm == null)) {
          odMm = boreInfo.valueMm;
          odSource = 'nominalBoreMm';
        }
      }
    }
  }

  const wallThicknessMm = positiveFinite(
    eng.wallThicknessMm ?? eng.wallMm ?? dims.wallThicknessMm ?? dims.wallMm ?? raw.wallThicknessMm ?? catIdentity?.wallThicknessMm
  );
  const smallOdMm = positiveFinite(eng.reducerSmallOdMm ?? raw.reducerSmallOdMm);
  const branchOdMm = positiveFinite(eng.branchOdMm ?? dims.branchOdMm ?? raw.branchOdMm) ?? null;
  const faceToFaceMm = positiveFinite(eng.faceToFaceMm ?? raw.faceToFaceMm) ?? firstPositiveLength([[raw.LENGTH, lengthFactor, 'raw.LENGTH']], isStrict)?.valueMm ?? null;
  const valveOverallHeightMm = positiveFinite(eng.valveOverallHeightMm ?? raw.valveOverallHeightMm);
  const valveHandwheelDiaMm = positiveFinite(eng.valveHandwheelDiaMm ?? raw.valveHandwheelDiaMm);
  const valveSubtype = upper(component.normalized?.subtype || raw.SUBTYPE || raw.subtype || '');
  const flangeThicknessMm = positiveFinite(eng.flangeThicknessMm ?? eng.gasketThicknessMm);
  const flangeHubBaseOdMm = positiveFinite(eng.flangeHubBaseOdMm);
  const flangeHubEndOdMm = positiveFinite(eng.flangeHubEndOdMm);
  const flangeHubLengthMm = positiveFinite(eng.flangeHubLengthMm);
  const flangeMatingFace = upper(eng.flangeMatingFace || '');
  const flangeBoltCircleMm = positiveFinite(eng.flangeBoltCircleMm);
  const flangeBoltHoleMm = positiveFinite(eng.flangeBoltHoleMm);
  const flangeBoltCount = positiveFinite(eng.flangeBoltCount);
  const bendRadiusMm = positiveFinite(eng.bendRadiusMm ?? raw['BEND-RADIUS-MM'] ?? raw.bendRadiusMm) ?? firstPositiveLength([[raw.RADI ?? raw.BEND_RADIUS, lengthFactor, 'raw.BEND_RADIUS']], isStrict)?.valueMm ?? null;
  const bendAngleDeg = positiveFinite(eng.bendAngleDeg ?? raw.bendAngleDeg ?? raw.ANGLE ?? raw.ANGL ?? raw.BEND_ANGLE);
  const weightKg = positiveFinite(dims.weightKg ?? raw['DRY-MASS-KG'] ?? raw.dryMassKg);

  return {
    odMm,
    odSource,
    smallOdMm,
    branchOdMm,
    wallThicknessMm,
    faceToFaceMm,
    valveOverallHeightMm,
    valveHandwheelDiaMm,
    valveSubtype,
    flangeThicknessMm,
    flangeHubBaseOdMm,
    flangeHubEndOdMm,
    flangeHubLengthMm,
    flangeMatingFace,
    flangeBoltCircleMm,
    flangeBoltHoleMm,
    flangeBoltCount,
    bendRadiusMm,
    bendAngleDeg,
    weightKg
  };
}

function lookupQualifiedCatalogueOd(component, raw, boreUnit) {
  const hasQualifiedSpec = Boolean(
    component.normalized?.schedule || raw.SCHEDULE || raw.PIPING_CLASS || raw['PIPING-CLASS']
  );
  if (!hasQualifiedSpec) return null;

  const dnRaw = String(component.normalized?.dn || '').trim().replace(/^DN\s*/i, '');
  if (dnRaw && DN_OD_MM[dnRaw]) {
    return { odMm: DN_OD_MM[dnRaw], source: `catalogue.dn(${dnRaw})` };
  }

  const npsExplicit = String(component.normalized?.nps || '').trim().replace(/^NPS\s*/i, '');
  const sizeKey = npsExplicit || String(raw.NPS || raw.SIZE || component.sizeRaw || '').trim().replace(/^(?:NPS|DN)\s*/i, '');
  if (!sizeKey) return null;

  const isImperialBore = ['IN', 'INCH', 'INCHES'].includes(upper(boreUnit));
  if (isImperialBore) {
    if (ASME_NPS_OD_MM[sizeKey]) return { odMm: ASME_NPS_OD_MM[sizeKey], source: `catalogue.nps(${sizeKey})` };
    return null;
  }

  if (DN_OD_MM[sizeKey]) {
    return { odMm: DN_OD_MM[sizeKey], source: `catalogue.dn(${sizeKey})` };
  }
  if (npsExplicit && ASME_NPS_OD_MM[npsExplicit]) {
    return { odMm: ASME_NPS_OD_MM[npsExplicit], source: `catalogue.nps(${npsExplicit})` };
  }
  return null;
}

function buildComponentOdMap(components) {
  const map = new Map();
  for (const c of components) {
    const eng = c.derived?.engineeringGeometry || {};
    const dims = c.derived?.dimensions || {};
    const od = positiveFinite(eng.odMm ?? eng.flangeOdMm ?? eng.gasketOdMm ?? eng.oletOdMm ?? dims.odMm);
    if (od != null && c.id) map.set(String(c.id), od);
  }
  return map;
}

function propagateConnectedPhysicalOds(elements, declaredConnections) {
  const INLINE_OD_SHARING_TYPES = new Set(['VALVE', 'GASKET', 'BEND', 'ELBOW']);
  const byCompId = new Map(elements.map((el) => [String(el.sourceComponent?.id || el.id), el]));
  const canInherit = (el) => INLINE_OD_SHARING_TYPES.has(String(el.rawType || el.type).toUpperCase());
  const maxPasses = Math.min(elements.length + 1, 16);

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    for (const link of declaredConnections) {
      const elA = byCompId.get(String(link.fromComponentId || ''));
      const elB = byCompId.get(String(link.toComponentId || ''));
      if (!elA || !elB) continue;
      if (elA.props.odMm == null && elB.props.odMm != null && canInherit(elA)) {
        elA.props.odMm = elB.props.odMm;
        elA.props.odSource = `connected:${elB.id}`;
        changed = true;
      } else if (elB.props.odMm == null && elA.props.odMm != null && canInherit(elB)) {
        elB.props.odMm = elA.props.odMm;
        elB.props.odSource = `connected:${elA.id}`;
        changed = true;
      }
    }
    if (!changed) break;
  }
}

function reconstructCornerElbowsAndTrimPipes({
  cornerElbowCandidates,
  elements,
  anchors,
  ports,
  ensureNode,
  pipelineByRef,
  unitInfo,
  resolvedComponentOdMap,
  omittedItems,
  warnings
}) {
  if (!cornerElbowCandidates.length) return { renderedCount: 0, trimmedPipeCount: 0 };

  const pipes = elements.filter((el) => String(el.rawType || el.type).toUpperCase() === 'PIPE');
  for (const p of pipes) {
    p.props.rawFromPointMm = p.props.rawFromPointMm || [p.from.x, p.from.y, p.from.z];
    p.props.rawToPointMm = p.props.rawToPointMm || [p.to.x, p.to.y, p.to.z];
  }
  const pipeBySegRef = new Map();
  for (const p of pipes) {
    if (p.sourceSegment?.id) pipeBySegRef.set(String(p.sourceSegment.id), p);
    const segRef = p.sourceComponent?.rawAttributes?.SEGMENT_ID || p.sourceComponent?.rawAttributes?.segmentId;
    if (segRef) pipeBySegRef.set(String(segRef), p);
    if (p.sourceComponent?.id) pipeBySegRef.set(String(p.sourceComponent.id), p);
  }

  let renderedCount = 0;
  const trimmedPipes = new Set();

  for (const component of cornerElbowCandidates) {
    const rawType = rawComponentType(component);
    const ep1Anchor = findRoleAnchor(component, 'START', anchors, ports);
    const cpAnchor = findRoleAnchor(component, 'CP', anchors, ports);
    const ep2Anchor = findRoleAnchor(component, 'END', anchors, ports);

    const ep1Raw = pointFrom(ep1Anchor?.point);
    const cpRaw = pointFrom(cpAnchor?.point);
    const ep2Raw = pointFrom(ep2Anchor?.point);
    if (!ep1Anchor || !cpAnchor || !ep2Anchor || !ep1Raw || !cpRaw || !ep2Raw) {
      omittedItems.push({
        id: component.id || component.name || 'ELBOW_CORNER',
        type: rawType,
        reason: 'Provisional corner elbow missing valid EP1/CP/EP2 anchor points.',
        diagnostics: component.diagnostics || []
      });
      warnings.push(`Omitted corner elbow "${component.id || component.name}": missing EP1/CP/EP2 points.`);
      continue;
    }

    const ep1Mm = scalePoint(ep1Raw, unitInfo.coordFactor);
    const cpMm = scalePoint(cpRaw, unitInfo.coordFactor);
    const ep2Mm = scalePoint(ep2Raw, unitInfo.coordFactor);

    const d1x = cpMm[0] - ep1Mm[0];
    const d1y = cpMm[1] - ep1Mm[1];
    const d1z = cpMm[2] - ep1Mm[2];
    const len1 = Math.hypot(d1x, d1y, d1z);

    const d2x = ep2Mm[0] - cpMm[0];
    const d2y = ep2Mm[1] - cpMm[1];
    const d2z = ep2Mm[2] - cpMm[2];
    const len2 = Math.hypot(d2x, d2y, d2z);

    const crossMag = Math.hypot(
      d1y * d2z - d1z * d2y,
      d1z * d2x - d1x * d2z,
      d1x * d2y - d1y * d2x
    );
    const sinTheta = (len1 > 1e-3 && len2 > 1e-3) ? crossMag / (len1 * len2) : 0;

    if (!(len1 > 1e-3 && len2 > 1e-3 && sinTheta > 1e-4)) {
      omittedItems.push({
        id: component.id || component.name || 'ELBOW_CORNER',
        type: rawType,
        reason: 'Degenerate or collinear preview corner anchors.',
        diagnostics: component.diagnostics || []
      });
      warnings.push(`Omitted degenerate corner elbow "${component.id || component.name}".`);
      continue;
    }

    const raw = component.rawAttributes || {};
    const prevPipe = pipeBySegRef.get(String(raw.PREV_SEGMENT_ID || ''))
      || findPipeTouchingCorner(pipes, cpMm, [d1x / len1, d1y / len1, d1z / len1], component.pipelineRef);
    const nextPipe = pipeBySegRef.get(String(raw.NEXT_SEGMENT_ID || ''))
      || findPipeTouchingCorner(pipes, cpMm, [d2x / len2, d2y / len2, d2z / len2], component.pipelineRef);

    const fromNode = ensureNode(ep1Anchor.id, ep1Mm, `${component.id} EP1`);
    const toNode = ensureNode(ep2Anchor.id, ep2Mm, `${component.id} EP2`);
    const elbowEl = buildElement(component, null, fromNode, toNode, anchors, ports, pipelineByRef, unitInfo, resolvedComponentOdMap);

    if (elbowEl.props.odMm == null) {
      const hostOd = positiveFinite(prevPipe?.props?.odMm ?? nextPipe?.props?.odMm);
      if (hostOd != null) {
        elbowEl.props.odMm = hostOd;
        elbowEl.props.odSource = prevPipe?.props?.odMm ? `prevPipe:${prevPipe.id}` : `nextPipe:${nextPipe.id}`;
      }
    }

    if (!(elbowEl.props.odMm > 0)) {
      omittedItems.push({
        id: component.id || component.name || 'ELBOW_CORNER',
        type: rawType,
        reason: 'Unresolved outside diameter (odMm) on corner elbow.',
        diagnostics: component.diagnostics || []
      });
      warnings.push(`Omitted corner elbow "${component.id || component.name}": unresolved OD.`);
      continue;
    }

    elbowEl.props.synthesizedFromPreviewCorner = true;
    elbowEl.props.ep1PointMm = ep1Mm;
    elbowEl.props.cpPointMm = cpMm;
    elbowEl.props.ep2PointMm = ep2Mm;
    if (!elbowEl.props.bendRadius) elbowEl.props.bendRadius = Math.min(len1, len2);

    if (trimPipeEndpointAtCorner(prevPipe, cpMm, ep1Mm, fromNode)) trimmedPipes.add(prevPipe);
    if (trimPipeEndpointAtCorner(nextPipe, cpMm, ep2Mm, toNode)) trimmedPipes.add(nextPipe);

    elements.push(elbowEl);
    renderedCount += 1;
  }

  if (renderedCount > 0) {
    warnings.push(`Synthesized ${renderedCount} curved VISUAL_CORNER_ONLY elbow(s) using EP1/CP/EP2 anchors and trimmed ${trimmedPipes.size} adjacent pipe run(s).`);
  }
  return { renderedCount, trimmedPipeCount: trimmedPipes.size };
}

function findPipeTouchingCorner(pipes, cpMm, dirUnit, pipelineRef) {
  let best = null;
  let bestScore = -1;
  for (const pipe of pipes) {
    if (pipelineRef && pipe.props?.pipelineRef && pipe.props.pipelineRef !== pipelineRef) continue;
    const pStart = pipe.props?.rawFromPointMm || [pipe.from.x, pipe.from.y, pipe.from.z];
    const pEnd = pipe.props?.rawToPointMm || [pipe.to.x, pipe.to.y, pipe.to.z];
    const dStart = Math.hypot(pStart[0] - cpMm[0], pStart[1] - cpMm[1], pStart[2] - cpMm[2]);
    const dEnd = Math.hypot(pEnd[0] - cpMm[0], pEnd[1] - cpMm[1], pEnd[2] - cpMm[2]);
    if (dStart > 2 && dEnd > 2) continue;
    const rdx = pEnd[0] - pStart[0];
    const rdy = pEnd[1] - pStart[1];
    const rdz = pEnd[2] - pStart[2];
    const len = Math.hypot(rdx, rdy, rdz);
    if (len < 1e-3) continue;
    const dot = Math.abs((rdx * dirUnit[0] + rdy * dirUnit[1] + rdz * dirUnit[2]) / len);
    if (dot > 0.99 && dot > bestScore) {
      best = pipe;
      bestScore = dot;
    }
  }
  return best;
}

function trimPipeEndpointAtCorner(pipe, cpMm, tangentPtMm, tangentNode = null) {
  if (!pipe) return false;
  const origFrom = pipe.props.rawFromPointMm || [pipe.from.x, pipe.from.y, pipe.from.z];
  const origTo = pipe.props.rawToPointMm || [pipe.to.x, pipe.to.y, pipe.to.z];
  const startPt = pipe.props.trimmedStartMm || origFrom;
  const endPt = pipe.props.trimmedEndMm || origTo;
  const dFrom = Math.hypot(origFrom[0] - cpMm[0], origFrom[1] - cpMm[1], origFrom[2] - cpMm[2]);
  const dTo = Math.hypot(origTo[0] - cpMm[0], origTo[1] - cpMm[1], origTo[2] - cpMm[2]);

  if (dTo <= dFrom && dTo <= 2) {
    const newLen = Math.hypot(tangentPtMm[0] - startPt[0], tangentPtMm[1] - startPt[1], tangentPtMm[2] - startPt[2]);
    if (newLen > 1e-2) {
      pipe.props.trimmedEndMm = tangentPtMm;
      if (tangentNode) {
        pipe.to = tangentNode;
        pipe.toNode = tangentNode.id;
        pipe.props.toNode = tangentNode.id;
      }
      pipe.dx = (pipe.props.trimmedEndMm[0]) - startPt[0];
      pipe.dy = (pipe.props.trimmedEndMm[1]) - startPt[1];
      pipe.dz = (pipe.props.trimmedEndMm[2]) - startPt[2];
      return true;
    }
  } else if (dFrom < dTo && dFrom <= 2) {
    const newLen = Math.hypot(endPt[0] - tangentPtMm[0], endPt[1] - tangentPtMm[1], endPt[2] - tangentPtMm[2]);
    if (newLen > 1e-2) {
      pipe.props.trimmedStartMm = tangentPtMm;
      if (tangentNode) {
        pipe.from = tangentNode;
        pipe.fromNode = tangentNode.id;
        pipe.props.fromNode = tangentNode.id;
      }
      pipe.dx = endPt[0] - (pipe.props.trimmedStartMm[0]);
      pipe.dy = endPt[1] - (pipe.props.trimmedStartMm[1]);
      pipe.dz = endPt[2] - (pipe.props.trimmedStartMm[2]);
      return true;
    }
  }
  return false;
}

function extractConnections(components, ports, supports, anchors, segments, isNativeStrict) {
  const declared = [];
  const advisory = [];
  const seenDeclared = new Set();

  for (const port of ports.values()) {
    const targetId = String(port.connectsTo || '').trim();
    if (!targetId || upper(targetId) === 'ENDPOINT') continue;
    const targetPort = ports.get(targetId) || null;
    const targetAnchor = !targetPort ? anchors.get(targetId) : null;
    if (isNativeStrict && !targetPort && !targetAnchor) {
      throw new Error(`Port "${port.id}" declares connection to missing target "${targetId}".`);
    }
    const confidence = upper(port.connectionConfidence || 'EXPLICIT_ENGINEERING');
    const rec = {
      kind: 'port-connectsTo',
      sourcePortId: port.id,
      fromComponentId: port.componentId || '',
      targetId,
      toComponentId: targetPort?.componentId || targetAnchor?.componentId || '',
      confidence
    };
    const sig = `${port.id}->${targetId}`;
    if (confidence === 'ADVISORY' || confidence === 'HINT') {
      advisory.push(rec);
    } else if (!seenDeclared.has(sig)) {
      seenDeclared.add(sig);
      declared.push(rec);
    }
  }

  for (const comp of components) {
    for (const link of comp.derived?.engineeringTopologyLinks || []) {
      const aIds = link.anchorIds || [];
      const a0 = anchors.get(String(aIds[0] || ''));
      const a1 = anchors.get(String(aIds[1] || ''));
      declared.push({
        kind: link.metadata?.kind || 'engineering-node',
        fromComponentId: a0?.componentId || comp.id || '',
        toComponentId: a1?.componentId || '',
        anchorIds: aIds,
        nodeId: link.metadata?.nodeId || ''
      });
    }
    for (const hint of comp.derived?.advisoryAssociations || []) {
      advisory.push({ kind: 'component-advisory', componentId: comp.id, hint });
    }
  }

  for (const sup of supports) {
    for (const h of sup.hostCandidates || []) {
      const conf = upper(h.confidence);
      if (conf !== 'EXPLICIT_ENGINEERING' && conf !== 'EXACT_SOURCE') {
        advisory.push({ kind: 'support-advisory-host', supportId: sup.id, candidate: h });
      }
    }
  }

  return { declared, advisory };
}

function reconcileUxmlSupports({ doc, components, anchors, ports, segments, elements, ensureNode, unitInfo, isNativeStrict }) {
  const supportEntriesByCompId = new Map();
  const supportEntriesById = new Map();
  const warnings = [];
  const diagnostics = [];
  const omittedItems = [];

  for (const sup of doc.supports || []) {
    if (sup.componentId) supportEntriesByCompId.set(String(sup.componentId), sup);
    if (sup.id) supportEntriesById.set(String(sup.id), sup);
  }

  const elementByCompId = new Map(elements.map((el) => [String(el.sourceComponent?.id || ''), el]));
  const elementBySegId = new Map(elements.filter((el) => el.sourceSegment?.id).map((el) => [String(el.sourceSegment.id), el]));
  const handledSupportIds = new Set();
  const restraints = [];
  let physicalSupportCount = 0;

  const processPhysicalSupport = (support, component) => {
    const physicalId = String(support?.id || component?.supportId || component?.id || '');
    if (physicalId && handledSupportIds.has(physicalId)) return;
    if (physicalId) handledSupportIds.add(physicalId);

    const anchorId = String(
      support?.supportAnchorId
      || component?.supportAnchorId
      || component?.anchorIds?.[0]
      || ports.get(String(component?.portIds?.[0] || ''))?.anchorId
      || ''
    );
    if (!anchorId) {
      if (isNativeStrict) {
        throw new Error(`Support "${physicalId || component?.id}" is missing supportAnchorId.`);
      }
      omittedItems.push({ id: physicalId || 'unnamed-support', type: 'SUPPORT', reason: 'Missing supportAnchorId.' });
      return;
    }

    const node = ensureNode(anchorId, null, `support "${physicalId || component?.id}"`);
    const hostInfo = resolveSupportHost(
      support,
      component,
      components,
      anchors,
      ports,
      elementByCompId,
      elementBySegId,
      unitInfo,
      warnings,
      diagnostics
    );

    const rawRestraints = [];
    if (Array.isArray(support?.restraints) && support.restraints.length) {
      rawRestraints.push(...support.restraints);
    } else if (support?.restraint && typeof support.restraint === 'object' && Object.keys(support.restraint).length) {
      rawRestraints.push(support.restraint);
      if (Array.isArray(support.restraint.additionalRestraints)) {
        rawRestraints.push(...support.restraint.additionalRestraints);
      }
    }
    if (!rawRestraints.length) {
      const fallbackRaw = component?.rawAttributes || {};
      rawRestraints.push({
        kind: support?.supportKind || support?.type || component?.normalized?.supportKind || component?.type || fallbackRaw.SUPPORT_KIND || fallbackRaw.CMPSUPTYPE || 'REST',
        frame: fallbackRaw.FRAME || 'GLOBAL',
        direction: fallbackRaw.DIRECTION || fallbackRaw.AXIS || '',
        unilateral: fallbackRaw.UNILATERAL !== undefined ? !/^(false|0|no|n)?$/i.test(String(fallbackRaw.UNILATERAL).trim()) : true,
        gap: fallbackRaw.CMPSUPGAP ?? fallbackRaw.GAP_MM ?? fallbackRaw.GAP ?? support?.gapMm ?? null
      });
    }

    physicalSupportCount += 1;
    const rawCompAttrs = component?.rawAttributes || {};

    rawRestraints.forEach((r, idx) => {
      const gapMm = resolveGapMm(r, support, rawCompAttrs, unitInfo.lengthFactor);
      const restraintLabel = rawRestraints.length > 1 ? `${physicalId || component?.id}#${idx + 1}` : (physicalId || component?.id || `UXML_SUPPORT_${node.id}`);
      const tag = component?.name || component?.refNo || rawCompAttrs.SUPPORT_TAG || support?.name || physicalId;
      const resolved = resolveUxmlRestraintRow(r, support, component, physicalId, hostInfo, warnings, diagnostics);

      restraints.push({
        id: restraintLabel,
        physicalSupportId: physicalId || component?.id || '',
        componentId: component?.id || support?.componentId || '',
        restraintIndex: idx,
        restraintCountOnSupport: rawRestraints.length,
        source: 'UXML',
        sourceMode: 'ACTUAL_UXML',
        node: node.id,
        displayNodeLabel: node.displayNodeLabel || node.id,
        typeCode: resolved.family,
        rawType: r?.kind || r?.type || support?.supportKind || support?.type || component?.type || resolved.family,
        family: resolved.family,
        axis: resolved.axisLabel,
        frame: upper(r?.frame || ''),
        direction: upper(r?.direction || ''),
        vector: r?.vector || null,
        heldDirections: resolved.heldDirections,
        pushDirection: resolved.heldDirections[0] || null,
        sign: resolved.sign,
        unilateral: resolved.unilateral,
        bidirectional: resolved.bidirectional,
        notUnderstood: resolved.notUnderstood,
        popupRequired: resolved.popupRequired,
        problemCode: resolved.problemCode,
        rowProblem: resolved.rowProblemText,
        warningText: resolved.warningText,
        uxmlRow: r || null,
        loadText: r?.loadText || rawCompAttrs.LOAD || null,
        gapMm,
        stiffness: r?.stiffness ?? null,
        xCos: resolved.primaryVec.x,
        yCos: resolved.primaryVec.y,
        zCos: resolved.primaryVec.z,
        hostComponentId: hostInfo.componentId,
        hostSegmentId: hostInfo.segmentId,
        hostStationMm: hostInfo.stationMm,
        hostDistanceMm: hostInfo.distanceMm,
        hostConfidence: hostInfo.confidence,
        hostTangent: hostInfo.tangent,
        hostOdMm: hostInfo.odMm,
        sourceNoteName: tag
      });
    });
  };

  for (const sup of doc.supports || []) {
    const comp = components.find((c) => (
      (sup.componentId && String(c.id || '') === String(sup.componentId))
      || (sup.id && String(c.supportId || '') === String(sup.id))
    )) || null;
    processPhysicalSupport(sup, comp);
  }
  for (const comp of components) {
    if (!isSupportComponent(comp)) continue;
    const sup = supportEntriesById.get(String(comp.supportId || '')) || supportEntriesByCompId.get(String(comp.id || '')) || null;
    processPhysicalSupport(sup, comp);
  }

  return { restraints, physicalSupportCount, warnings, diagnostics, omittedItems };
}

function resolveSupportHost(support, component, components, anchors, ports, elementByCompId, elementBySegId, unitInfo, warnings, diagnostics) {
  const physicalId = String(support?.id || component?.supportId || component?.id || 'SUPPORT');
  const candidates = support?.hostCandidates || [];
  let explicitHost = null;
  try {
    explicitHost = certainHost(support || { id: physicalId, hostCandidates: candidates });
  } catch (err) {
    const code = err?.code || 'SUPPORT_HOST_NOT_UNIQUE';
    const msg = err?.message || `${physicalId}: multiple certain hosts declared`;
    warnings.push(msg);
    diagnostics.push({ level: 'warn', code, componentId: physicalId, message: msg });
    return {
      componentId: '',
      segmentId: '',
      stationMm: null,
      distanceMm: null,
      confidence: 'CONFLICT_MULTIPLE_CERTAIN',
      tangent: null,
      pipeVector: null,
      odMm: null,
      hostErrorCode: code,
      hostErrorMessage: msg
    };
  }

  if (!explicitHost) {
    return {
      componentId: '',
      segmentId: '',
      stationMm: null,
      distanceMm: null,
      confidence: candidates.length ? upper(candidates[0].confidence) : '',
      tangent: null,
      pipeVector: null,
      odMm: null,
      hostErrorCode: '',
      hostErrorMessage: ''
    };
  }

  const hostEl = elementBySegId.get(String(explicitHost.segmentId || ''))
    || elementByCompId.get(String(explicitHost.componentId || ''))
    || null;

  let pipeVector = null;
  if (hostEl) {
    const delta = Array.isArray(hostEl.props?.untrimmedDeltaMm)
      ? hostEl.props.untrimmedDeltaMm
      : [hostEl.dx, hostEl.dy, hostEl.dz];
    const len = Math.hypot(delta[0], delta[1], delta[2]);
    if (len > 1e-8) {
      pipeVector = { x: delta[0], y: delta[1], z: delta[2] };
    }
  } else if (explicitHost.componentId) {
    const hostComp = components.find((c) => String(c.id || '') === String(explicitHost.componentId));
    if (hostComp) {
      const ep1 = findRoleAnchor(hostComp, 'START', anchors, ports);
      const ep2 = findRoleAnchor(hostComp, 'END', anchors, ports);
      const p1 = pointFrom(ep1?.point);
      const p2 = pointFrom(ep2?.point);
      if (p1 && p2) {
        const p1Mm = scalePoint(p1, unitInfo.coordFactor);
        const p2Mm = scalePoint(p2, unitInfo.coordFactor);
        const delta = [p2Mm[0] - p1Mm[0], p2Mm[1] - p1Mm[1], p2Mm[2] - p1Mm[2]];
        if (Math.hypot(delta[0], delta[1], delta[2]) > 1e-8) {
          pipeVector = { x: delta[0], y: delta[1], z: delta[2] };
        }
      }
    }
  }

  if (!hostEl && !pipeVector) {
    const msg = `Support "${physicalId}" references missing or unexported host "${explicitHost.componentId || explicitHost.segmentId}".`;
    warnings.push(msg);
    diagnostics.push({ level: 'warn', code: 'UXML_HOST_MISSING', componentId: physicalId, message: msg });
    return {
      componentId: String(explicitHost.componentId || ''),
      segmentId: String(explicitHost.segmentId || ''),
      stationMm: numberOrNull(explicitHost.stationMm),
      distanceMm: numberOrNull(explicitHost.distanceMm),
      confidence: upper(explicitHost.confidence),
      tangent: null,
      pipeVector: null,
      odMm: null,
      hostErrorCode: '',
      hostErrorMessage: ''
    };
  }

  const len = pipeVector ? Math.hypot(pipeVector.x, pipeVector.y, pipeVector.z) : 0;
  const tangent = len > 1e-8 ? [pipeVector.x / len, pipeVector.y / len, pipeVector.z / len] : null;
  return {
    componentId: String(explicitHost.componentId || hostEl?.sourceComponent?.id || ''),
    segmentId: String(explicitHost.segmentId || hostEl?.sourceSegment?.id || ''),
    stationMm: numberOrNull(explicitHost.stationMm),
    distanceMm: numberOrNull(explicitHost.distanceMm),
    confidence: upper(explicitHost.confidence),
    tangent,
    pipeVector,
    odMm: hostEl ? positiveFinite(hostEl.props?.odMm ?? hostEl.props?.bore) : null,
    hostErrorCode: '',
    hostErrorMessage: ''
  };
}

function resolveUxmlRestraintRow(restraint, support, component, physicalId, hostInfo, warnings, diagnostics) {
  const notUnderstoodResult = (problemCode, message, rawRow = restraint) => {
    const note = `${physicalId || component?.id || 'SUPPORT'}: ${message}`;
    warnings.push(note);
    diagnostics.push({ level: 'warn', code: problemCode, componentId: physicalId || component?.id || '', message });
    return {
      family: 'UNKNOWN_RESTRAINT',
      axisLabel: upper(rawRow?.direction || rawRow?.axis || 'UNKNOWN'),
      heldDirections: [],
      primaryVec: { x: 0, y: 0, z: 1 },
      sign: 'UNKNOWN',
      unilateral: Boolean(rawRow?.unilateral),
      bidirectional: false,
      notUnderstood: true,
      popupRequired: true,
      problemCode,
      rowProblemText: message,
      warningText: message
    };
  };

  const prob = rowProblem(restraint);
  if (prob) {
    return notUnderstoodResult('UXML_RESTRAINT_NOT_UNDERSTOOD', prob);
  }

  const kindUpper = upper(restraint?.kind);
  if (!CORE_UXML_RESTRAINT_KINDS.has(kindUpper)) {
    return notUnderstoodResult(
      'RESTRAINT_NOT_CONVERTED',
      `Restraint kind "${restraint?.kind || 'UNKNOWN'}" is kept unchanged and not converted.`
    );
  }

  if (upper(restraint?.frame) === 'PIPE' && hostInfo?.hostErrorCode === 'SUPPORT_HOST_NOT_UNIQUE') {
    return notUnderstoodResult('SUPPORT_HOST_NOT_UNIQUE', hostInfo.hostErrorMessage || 'Multiple certain hosts defined');
  }

  let held;
  try {
    held = directionsHeld(restraint, hostInfo?.pipeVector || null);
  } catch (err) {
    return notUnderstoodResult(err?.code || 'RESTRAINT_DIRECTION_UNKNOWN', err?.message || String(err));
  }

  const heldDirections = held.map((v) => [v.x, v.y, v.z]);
  const primaryVec = held[0] || { x: 0, y: 0, z: 1 };
  const unilateral = Boolean(restraint.unilateral);
  const bidirectional = !unilateral;
  const dirUpper = upper(restraint.direction);

  let family = 'AXIS_RESTRAINT';
  let axisLabel = dirUpper || 'GLOBAL_Z';
  let sign = unilateral ? '+' : '±';

  if (kindUpper === 'ANCHOR') {
    family = 'ANCHOR';
    axisLabel = 'ALL_DOFS';
    sign = '±';
  } else if (kindUpper === 'REST') {
    family = 'REST';
    axisLabel = unilateral ? 'GLOBAL_Z' : '±Z';
    sign = unilateral ? '+' : '±';
  } else if (kindUpper === 'SPRING') {
    family = 'SPRING';
    axisLabel = 'GLOBAL_Z';
    sign = unilateral ? '+' : '±';
  } else if (kindUpper === 'GUIDE') {
    family = 'GUIDE';
    axisLabel = 'PIPE_LATERAL';
    sign = '±';
  } else if (kindUpper === 'LINESTOP') {
    family = 'LINE_STOP';
    axisLabel = 'PIPE_AXIAL';
    sign = '±';
  } else if (kindUpper === 'RESTRAINT') {
    family = 'AXIS_RESTRAINT';
    if (dirUpper === 'CUSTOM') {
      axisLabel = 'CUSTOM';
      sign = '±';
    } else if (dirUpper.endsWith('+') || dirUpper.endsWith('-')) {
      sign = dirUpper.endsWith('-') ? '-' : '+';
      axisLabel = `${sign}${dirUpper[0]}`;
    } else {
      sign = '±';
      axisLabel = dirUpper;
    }
  }

  return {
    family,
    axisLabel,
    heldDirections,
    primaryVec,
    sign,
    unilateral,
    bidirectional,
    notUnderstood: false,
    popupRequired: false,
    problemCode: '',
    rowProblemText: null,
    warningText: ''
  };
}

function resolveGapMm(restraint, support, rawAttrs, lengthFactor) {
  const candidates = [
    [restraint?.gapMm, 1],
    [support?.gapMm, 1],
    [rawAttrs.GAP_MM, 1],
    [restraint?.gap, lengthFactor],
    [support?.gap, lengthFactor],
    [rawAttrs.CMPSUPGAP, lengthFactor],
    [rawAttrs.GAP, lengthFactor]
  ];
  for (const [val, factor] of candidates) {
    if (val == null || val === '') continue;
    if (typeof val === 'number') {
      if (Number.isFinite(val)) return val * factor;
      continue;
    }
    const str = String(val).trim();
    if (!str) continue;
    const m = str.match(/^(-?\d+(?:\.\d+)?)\s*(?:"|([a-zA-Z]+))?$/);
    if (m) {
      const n = Number(m[1]);
      if (!Number.isFinite(n)) continue;
      if (str.endsWith('"')) return n * 25.4;
      const unitFactor = m[2] ? LENGTH_UNIT_FACTORS[m[2].toUpperCase()] : null;
      if (m[2] && unitFactor == null) continue;
      return n * (unitFactor ?? factor);
    }
    const n = Number(str);
    if (Number.isFinite(n)) return n * factor;
  }
  return null;
}

function chooseElementBore(component, segment, unitInfo, isNativeStrict = false) {
  const compUnitParsed = resolveUnitFactor(component.boreUnit || '', `component "${component.id}".boreUnit`);
  if (compUnitParsed.error && isNativeStrict) {
    throw new Error(compUnitParsed.error);
  }
  const compFactor = compUnitParsed.factor ?? unitInfo.boreFactor;
  const derived = component.derived?.endpointBores || {};
  const raw = component.rawAttributes || {};
  const start = firstBore([segment?.startBore, segment?.bore, derived.ABORE, derived.HBOR, raw.ABORE, raw.HBOR, component.bore], compFactor, isNativeStrict);
  const end = firstBore([segment?.endBore, segment?.bore, derived.LBORE, derived.TBOR, raw.LBORE, raw.TBOR, component.bore], compFactor, isNativeStrict);
  const branch = firstBore([segment?.branchBore, component.branchBore, derived.BBORE, raw.BBORE, raw.BRBORE, raw.OUTLET_BORE], compFactor, isNativeStrict);
  const primary = firstBore([start.raw ? start : null, end.raw ? end : null, branch.raw ? branch : null, component.bore, raw.BORE, raw.DIAMETER, raw.DBOR], compFactor, isNativeStrict);
  return {
    valueMm: primary.valueMm,
    raw: primary.raw,
    branchValueMm: branch.valueMm,
    startRaw: start.raw,
    endRaw: end.raw,
    branchRaw: branch.raw
  };
}

function scaleSegmentLength(segment, unitInfo) {
  const raw = numberOrNull(segment?.length);
  if (raw == null) return null;
  const parsed = resolveUnitFactor(segment?.lengthUnit || '', `segment "${segment.id}".lengthUnit`);
  const factor = parsed.factor ?? unitInfo.lengthFactor;
  return raw * factor;
}

function firstBore(candidates, defaultFactor = 1, isStrict = false) {
  for (const val of candidates) {
    if (val && typeof val === 'object' && 'valueMm' in val) {
      if (val.valueMm != null) return val;
      continue;
    }
    const parsed = parseBoreWithUnit(val, defaultFactor);
    if (parsed.error && isStrict) {
      throw new Error(parsed.error);
    }
    if (parsed.valueMm != null) return parsed;
  }
  return { valueMm: null, raw: '' };
}

function parseBoreWithUnit(value, defaultFactor = 1) {
  if (value && typeof value === 'object') {
    if ('value' in value) return parseBoreWithUnit(value.value, defaultFactor);
    if ('bore' in value) return parseBoreWithUnit(value.bore, defaultFactor);
  }
  const raw = String(value ?? '').trim();
  if (!raw) return { valueMm: null, raw: '' };
  const inchMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*"$/);
  if (inchMatch) {
    const n = Number(inchMatch[1]);
    return Number.isFinite(n) && n > 0 ? { valueMm: n * 25.4, raw } : { valueMm: null, raw };
  }
  const match = raw.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/);
  if (!match) {
    return { valueMm: null, raw, error: /^[-+]?\d/.test(raw) ? `Unsupported unit or format in bore/dimension "${raw}".` : null };
  }
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n <= 0) return { valueMm: null, raw };
  if (match[2]) {
    const suffix = LENGTH_UNIT_FACTORS[match[2].toUpperCase()];
    if (suffix == null) {
      return { valueMm: null, raw, error: `Unsupported unit "${match[2]}" in "${raw}".` };
    }
    return { valueMm: n * suffix, raw };
  }
  return { valueMm: n * defaultFactor, raw };
}

function firstPositiveLength(entries, isStrict = false) {
  for (const [val, factor, source] of entries) {
    const parsed = parseBoreWithUnit(val, factor || 1);
    if (parsed.error && isStrict) {
      throw new Error(parsed.error);
    }
    if (parsed.valueMm != null && parsed.valueMm > 0) {
      return { valueMm: parsed.valueMm, source };
    }
  }
  return null;
}

function isVisualCornerPlaceholder(component) {
  const status = upper(component.derived?.engineeringGeometryStatus);
  if (status === 'VISUAL_CORNER_ONLY') return true;
  if (upper(rawComponentType(component)) === 'ELBOW'
    && !(component.segmentIds || []).length
    && !(component.portIds || []).length
    && (component.diagnostics || []).some((d) => upper(d?.code) === 'ENGINEERING_PREVIEW_BEND')) {
    return true;
  }
  return false;
}

function segmentRefsForComponent(component, segments) {
  const refs = (component.segmentIds || []).map((id) => segments.get(String(id))).filter(Boolean);
  if (refs.length) return refs;
  return [...segments.values()].filter((segment) => String(segment.componentId || '') === String(component.id || ''));
}

function compareSourceOrder(a, b, sourceOrderIndex = null) {
  return sourceOrder(a, sourceOrderIndex) - sourceOrder(b, sourceOrderIndex);
}

function sourceOrder(component, sourceOrderIndex = null) {
  for (const value of [component.seqNo, component.SEQ, component.sourceIndex, component.rawAttributes?.SOURCE_INDEX]) {
    if (value !== '' && value !== null && value !== undefined) {
      const n = Number(value);
      if (Number.isFinite(n)) return n;
    }
  }
  if (sourceOrderIndex?.has(component)) return sourceOrderIndex.get(component);
  return Number.MAX_SAFE_INTEGER;
}

function isSupportComponent(component) {
  const primary = upper(component.normalizedType || component.type || '');
  if (primary === 'SUPPORT' || primary === 'RESTRAINT') return true;
  if (['PIPE', 'ELBOW', 'BEND', 'TEE', 'REDUCER', 'FLANGE', 'GASKET', 'VALVE', 'OLET'].includes(primary)) return false;
  const text = upper([component.type, component.normalizedType, component.skey, component.rawAttributes?.TYPE, component.rawAttributes?.CMPSUPTYPE].filter(Boolean).join(' '));
  return /\b(SUPPORT|RESTRAINT|HANGER|SPRING|ATTA|REST|GUIDE|LINE\s*STOP|LINESTOP|HOLDDOWN|ANCHOR)\b/.test(text);
}

function classifySupportFamily(value) {
  const t = upper(value);
  if (t.includes('ANCHOR') || /\bANC\b/.test(t)) return 'ANCHOR';
  if (t.includes('GUIDE') || /\bPG\b/.test(t)) return 'GUIDE';
  if (t.includes('HOLD')) return 'HOLDDOWN';
  if (t.includes('LIMIT')) return 'LIMIT_STOP';
  if (t.includes('LINE') || t.includes('STOP') || /\bLS\b/.test(t)) return 'LINE_STOP';
  if (t.includes('SPRING') || t.includes('HANGER')) return 'SPRING';
  if (t === 'RESTRAINT' || t.startsWith('RESTRAINT_AXIS')) return 'AXIS_RESTRAINT';
  if (t === 'REST' || t === 'RESTRAINT_REST' || t.includes('REST') || /\bBP\b/.test(t)) return 'REST';
  return t || 'AXIS_RESTRAINT';
}

function normalizeComponentType(type, normalizedType) {
  const normalized = upper(normalizedType);
  const raw = upper(type);
  const combined = normalized || raw;
  if (combined.includes('ELBO') || combined.includes('BEND')) return 'BEND';
  if (combined.includes('PIPE')) return 'PIPE';
  if (['TEE', 'REDUCER', 'FLANGE', 'GASKET', 'VALVE', 'OLET'].includes(combined)) return combined;
  return combined || 'COMPONENT';
}

function rawComponentType(component) {
  // Prefer normalizedType/type over rawAttributes.TYPE because fittings such as REDUCER use TYPE="CONCENTRIC" for subtype.
  return component.normalizedType || component.type || component.rawAttributes?.TYPE || component.name || 'COMPONENT';
}

function pointFrom(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 3) {
    const nums = value.slice(0, 3).map(Number);
    return nums.every(Number.isFinite) ? nums : null;
  }
  if (typeof value === 'object') {
    const x = numberOrNull(value.x ?? value.X ?? value.e ?? value.E ?? value.east ?? value.EAST);
    const y = numberOrNull(value.y ?? value.Y ?? value.n ?? value.N ?? value.north ?? value.NORTH);
    const z = numberOrNull(value.z ?? value.Z ?? value.u ?? value.U ?? value.up ?? value.UP);
    if ([x, y, z].every((n) => n !== null && Number.isFinite(n))) return [x, y, z];
  }
  return null;
}

function scalePoint(pt, factor) {
  return [pt[0] * factor, pt[1] * factor, pt[2] * factor];
}

function parseJsonSafe(str) {
  if (typeof str !== 'string' || !str.trim()) return null;
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

function positiveFinite(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function rawValue(value) {
  if (value && typeof value === 'object' && 'value' in value) value = value.value;
  if (value == null || value === '') return { value: 'N/A', source: 'unavailable' };
  return { value, source: 'UXML' };
}

function numericNodeId(value) {
  const s = String(value ?? '').trim();
  if (!s || !/^\d+$/.test(s)) return '';
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? String(n) : '';
}

function upper(value) {
  return String(value ?? '').trim().toUpperCase();
}

function safeId(value) {
  return String(value || 'UXML_COMPONENT').replace(/[^\w:.-]+/g, '_');
}

function formatUxmlRestraintSummary(restraint) {
  const family = upper(restraint?.family || restraint?.rawType || 'SUPPORT');
  const axisRaw = upper(restraint?.axis || '');
  let shortAxis = '';
  if (axisRaw.includes('ALL_DOF')) shortAxis = 'ALL';
  else if (axisRaw === 'GLOBAL_X') shortAxis = 'X';
  else if (axisRaw === 'GLOBAL_Y') shortAxis = 'Y';
  else if (axisRaw === 'GLOBAL_Z') shortAxis = 'Z';
  else if (axisRaw === 'PIPE_AXIAL') shortAxis = 'AX';
  else if (axisRaw === 'PIPE_LATERAL') shortAxis = 'LAT';
  else if (axisRaw) shortAxis = axisRaw.replace(/^GLOBAL_/, '');

  const signPrefix = (restraint?.sign === '+' || restraint?.sign === '-') && shortAxis && !shortAxis.startsWith('+') && !shortAxis.startsWith('-')
    ? restraint.sign
    : '';
  const axisPart = shortAxis && shortAxis !== 'ALL' ? `(${signPrefix}${shortAxis})` : '';
  const gapPart = Number.isFinite(restraint?.gapMm) && restraint.gapMm > 0
    ? ` GAP=${Number(restraint.gapMm.toFixed(2))}mm`
    : '';
  return `${family}${axisPart}${gapPart}`;
}

/**
 * Builds an annotation map for UXML nodes from custom `isonoteText` overrides
 * and reconciled UXML supports/restraints.
 */
export function buildUxmlIsonoteMap(model, isonoteText = '') {
  const entries = new Map();
  if (!model || !(model.nodes instanceof Map)) return entries;

  const byDisplayLabel = new Map();
  const addLookup = (map, key, nodeId) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    const list = map.get(key);
    if (!list.includes(nodeId)) list.push(nodeId);
  };
  for (const [nodeId, node] of model.nodes.entries()) {
    addLookup(byDisplayLabel, upper(node?.displayNodeLabel), nodeId);
  }

  const bySupportTag = new Map();
  const groupedRestraints = new Map();
  for (const r of model.restraints || []) {
    const rawNode = String(r?.node ?? '').trim();
    const nid = model.nodes.has(rawNode) ? rawNode : numericNodeId(rawNode);
    if (!nid || !model.nodes.has(nid)) continue;
    if (!groupedRestraints.has(nid)) groupedRestraints.set(nid, []);
    groupedRestraints.get(nid).push(r);
    for (const candidate of [r?.sourceNoteName, r?.physicalSupportId, r?.componentId]) {
      addLookup(bySupportTag, upper(candidate), nid);
    }
  }

  const customByNode = new Map();
  const rawText = String(isonoteText || '').trim();
  if (rawText) {
    for (const rawLine of rawText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const sepMatch = line.match(/^([^,:=]+?)\s*[,:=]\s*(.+)$/);
      if (!sepMatch) continue;
      const rawKey = sepMatch[1].trim();
      const noteValue = sepMatch[2].trim();
      if (!noteValue) continue;
      const upperKey = upper(rawKey);
      if (upperKey === 'NODE' && /^(ISONOTE|NOTE|TEXT)$/i.test(noteValue)) continue;
      let targetNodeIds = [];
      if (byDisplayLabel.has(upperKey)) {
        targetNodeIds = byDisplayLabel.get(upperKey);
      } else if (model.nodes.has(rawKey)) {
        targetNodeIds = [rawKey];
      } else {
        const nKey = numericNodeId(rawKey);
        if (nKey && model.nodes.has(nKey)) targetNodeIds = [nKey];
        else if (bySupportTag.has(upperKey)) targetNodeIds = bySupportTag.get(upperKey);
      }
      for (const resolvedNodeId of targetNodeIds) {
        customByNode.set(resolvedNodeId, noteValue);
      }
    }
  }

  for (const [nodeId, restraints] of groupedRestraints.entries()) {
    const node = model.nodes.get(nodeId);
    const displayNodeLabel = String(node?.displayNodeLabel || `N${nodeId}`);
    const tags = [...new Set(restraints.map((r) => String(r?.sourceNoteName || '').trim()).filter(Boolean))];
    const physicalIds = [...new Set(restraints.map((r) => String(r?.physicalSupportId || '').trim()).filter(Boolean))];
    const summaries = [...new Set(restraints.map(formatUxmlRestraintSummary))];
    const supportTag = tags[0] || '';
    const physicalSupportId = physicalIds[0] || '';
    const familySummary = summaries.join(' + ');
    const defaultNote = `:/${supportTag || displayNodeLabel} :ISONOTE '${familySummary}'`;
    const customText = customByNode.get(nodeId);
    entries.set(nodeId, {
      nodeId,
      text: customText || defaultNote,
      supportTag: supportTag || displayNodeLabel,
      displayNodeLabel,
      physicalSupportId: physicalSupportId || 'N/A',
      familySummary,
      source: customText ? 'CUSTOM_SIDELOAD' : 'UXML_AUTO'
    });
  }

  for (const [nodeId, customText] of customByNode.entries()) {
    if (entries.has(nodeId)) continue;
    const node = model.nodes.get(nodeId);
    const displayNodeLabel = String(node?.displayNodeLabel || `N${nodeId}`);
    entries.set(nodeId, {
      nodeId,
      text: customText,
      supportTag: displayNodeLabel,
      displayNodeLabel,
      physicalSupportId: 'N/A',
      familySummary: 'CUSTOM_NOTE',
      source: 'CUSTOM_SIDELOAD'
    });
  }

  return entries;
}
