import {
  MATERIALS,
  pointFromNode,
  safeName,
  add,
  sub,
  scale,
  vecLength,
  normalize
} from './rvm-export-common.js';

/** Bends, trims, materials and attributes shared by the component builders. */

export function startBendTrim(element, elementByNode, pipeRadius) {
  const connected = elementByNode.get(String(Number(element.fromNode))) || [];
  const previousBend = connected.find((candidate) => candidate !== element && candidate.toNode === String(Number(element.fromNode)) && isBendElement(candidate));
  return previousBend ? bendCenterlineRadius(previousBend, pipeRadius) : 0;
}

export function isBendElement(element) {
  return element.type.includes('BEND') || Boolean(element.props.bendRadius);
}

export function bendSegmentPrimitives(element, elementByNode, pipeRadius) {
  const corner = pointFromNode(element.to);
  const incoming = [element.dx, element.dy, element.dz];
  if (vecLength(incoming) < 1e-8) return [];
  const outgoing = connectedDirectionAtNode(elementByNode, element.toNode, element);
  if (!outgoing || vecLength(outgoing) < 1e-8) {
    return [{
      kind: 'sphere',
      name: `${safeName(element.id)}_BEND_MARKER`,
      center: corner,
      diameter: pipeRadius * 2.36,
      material: MATERIALS.bend
    }];
  }

  const inDir = normalize(incoming);
  const outDir = normalize(outgoing);
  const bendRadius = bendCenterlineRadius(element, pipeRadius);
  const start = sub(corner, scale(inDir, bendRadius));
  const end = add(corner, scale(outDir, bendRadius));
  const segments = 10;
  const primitives = [];
  let previous = start;
  for (let index = 1; index <= segments; index += 1) {
    const current = quadraticPoint(start, corner, end, index / segments);
    const delta = sub(current, previous);
    const length = vecLength(delta);
    if (length > 1e-6) {
      primitives.push({
        kind: 'cylinder',
        name: `${safeName(element.id)}_BEND_SEG_${String(index).padStart(2, '0')}`,
        center: scale(add(previous, current), 0.5),
        direction: normalize(delta),
        radius: pipeRadius * 1.02,
        length,
        material: MATERIALS.bend
      });
    }
    previous = current;
  }
  return primitives;
}

function connectedDirectionAtNode(elementByNode, nodeId, currentElement) {
  const elements = elementByNode.get(String(Number(nodeId))) || [];
  const next = elements.find((element) => element !== currentElement && element.fromNode === String(Number(nodeId)))
    || elements.find((element) => element !== currentElement);
  if (!next) return null;
  if (next.fromNode === String(Number(nodeId))) return [next.dx, next.dy, next.dz];
  return [-next.dx, -next.dy, -next.dz];
}

export function bendCenterlineRadius(element, pipeRadius) {
  const explicit = Number(element.props.bendRadius);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return pipeRadius * 2 * 1.5;
}

function quadraticPoint(start, control, end, t) {
  const inv = 1 - t;
  return add(add(scale(start, inv * inv), scale(control, 2 * inv * t)), scale(end, t * t));
}

export function componentAttributes(element) {
  const p = element.props;
  const isUxml = p.source === 'UXML';
  return {
    TYPE: 'COMPONENT',
    ID: p.id,
    REF_NO: p.refNo,
    ENGINEERING_TYPE: p.type,
    MESH_ROLE: p.meshRole,
    LINE_NO: p.lineNo,
    LINE_NO_SOURCE: p.lineNoSource,
    FROM_NODE: p.fromNode,
    TO_NODE: p.toNode,
    BORE: p.bore,
    ...(isUxml ? {
      NOMINAL_BORE_MM: p.nominalBoreMm ?? 'N/A',
      OD_MM: p.odMm ?? 'N/A',
      OD_SOURCE: p.odSource || 'N/A',
      SMALL_OD_MM: p.smallOdMm ?? 'N/A',
      BRANCH_OD_MM: p.branchOdMm ?? 'N/A',
      PIPELINE_REF: p.pipelineRef || 'N/A',
      LINE_KEY: p.lineKey || 'N/A',
      ROUTE_ID: p.routeId || 'N/A',
      COMPONENT_ID: p.uxmlComponentId || p.id,
      SEGMENT_ID: p.uxmlSegmentId || 'N/A',
      SCHEDULE: p.schedule || 'N/A',
      PIPING_CLASS: p.pipingClass || 'N/A',
      SOURCE_UNIT_COORDS: p.sourceUnits?.coordinates || 'N/A',
      SOURCE_UNIT_BORE: p.sourceUnits?.bore || 'N/A',
      DISPLAY_FROM_NODE: element.from?.displayNodeLabel || p.fromNode,
      DISPLAY_TO_NODE: element.to?.displayNodeLabel || p.toNode
    } : {}),
    WALL_THICKNESS: resolvedValue(p.wallThickness),
    WALL_THICKNESS_SOURCE: resolvedSource(p.wallThickness),
    MATERIAL_THICKNESS: resolvedValue(p.materialThickness),
    MATERIAL_THICKNESS_SOURCE: resolvedSource(p.materialThickness),
    MATERIAL: resolvedValue(p.material),
    MATERIAL_SOURCE: resolvedSource(p.material),
    PRESSURE: resolvedValue(p.pressure),
    PRESSURE_SOURCE: resolvedSource(p.pressure),
    HYDRO_PRESSURE: resolvedValue(p.hydroPressure),
    HYDRO_PRESSURE_SOURCE: resolvedSource(p.hydroPressure),
    TEMP1: resolvedValue(p.temp1),
    TEMP1_SOURCE: resolvedSource(p.temp1),
    TEMP2: resolvedValue(p.temp2),
    TEMP2_SOURCE: resolvedSource(p.temp2),
    TEMP3: resolvedValue(p.temp3),
    TEMP3_SOURCE: resolvedSource(p.temp3),
    RIGID_TYPE: p.rigidType,
    RIGID_WEIGHT: p.rigidWeight,
    BEND_RADIUS: p.bendRadius,
    BEND_ANGLE: p.bendAngle,
    SOURCE: p.source
  };
}

export function componentMaterial(element) {
  if (String(element.type || '').toUpperCase().includes('BEND') || String(element.rawType || '').toUpperCase() === 'ELBOW') return MATERIALS.bend;
  if (isRigidElement(element)) return MATERIALS.rigid;
  return MATERIALS.pipe;
}

export function isRigidElement(element) {
  const rt = String(element.rawType || '').toUpperCase();
  const tp = String(element.type || '').toUpperCase();
  return Boolean(rt) && rt !== 'PIPE' && rt !== 'BEND' && rt !== 'ELBOW' && !tp.includes('BEND');
}

function resolvedValue(value) {
  return typeof value === 'object' && value ? value.value : value;
}

function resolvedSource(value) {
  return typeof value === 'object' && value ? value.source : 'explicit';
}
