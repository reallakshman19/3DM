import { createUxmlComponentNode } from './rvm-export-uxml-fittings.js';
import {
  startBendTrim,
  isBendElement,
  bendSegmentPrimitives,
  bendCenterlineRadius,
  componentAttributes,
  componentMaterial,
  isRigidElement
} from './rvm-export-component-parts.js';
import {
  pointFromNode,
  positiveNumber,
  safeName,
  add,
  sub,
  scale,
  vecLength,
  normalize
} from './rvm-export-common.js';

/** One export node per component; a UXML component goes to the UXML fittings. */

export function createComponentNode(element, elementByNode, model) {
  if (model?.sourceKind === 'UXML') {
    return createUxmlComponentNode(element, elementByNode, model);
  }
  const fullStart = pointFromNode(element.from);
  const fullEnd = pointFromNode(element.to);
  const bore = positiveNumber(element.props.bore, 100);
  const radius = Math.max(bore / 2, 1);
  const { start, end } = trimmedElementEndpoints(element, elementByNode, radius, fullStart, fullEnd);
  const delta = sub(end, start);
  const length = vecLength(delta);
  const material = componentMaterial(element);
  const primitives = [];

  if (length > 1e-6) {
    primitives.push({
      kind: 'cylinder',
      name: `${safeName(element.id)}_BODY`,
      center: scale(add(start, end), 0.5),
      direction: normalize(delta),
      radius,
      length,
      material
    });
  } else {
    primitives.push({
      kind: 'sphere',
      name: `${safeName(element.id)}_POINT_BODY`,
      center: start,
      diameter: radius * 2,
      material
    });
  }

  if (isRigidElement(element) && length > 1e-6) {
    primitives.push({
      kind: 'cylinder',
      name: `${safeName(element.id)}_RIGID_MARKER`,
      center: scale(add(start, end), 0.5),
      direction: normalize(delta),
      radius: radius * 1.35,
      length: Math.max(Math.min(length * 0.18, radius * 4), radius),
      material
    });
  }

  if (isBendElement(element)) {
    const bendPrimitives = bendSegmentPrimitives(element, elementByNode, radius);
    primitives.push(...bendPrimitives);
  }

  return {
    name: safeName(element.id),
    material,
    attributes: componentAttributes(element),
    primitives,
    children: []
  };
}

function trimmedElementEndpoints(element, elementByNode, pipeRadius, fullStart, fullEnd) {
  const direction = sub(fullEnd, fullStart);
  const length = vecLength(direction);
  if (length < 1e-8) return { start: fullStart, end: fullEnd };
  const dir = normalize(direction);
  const startTrim = startBendTrim(element, elementByNode, pipeRadius);
  const endTrim = isBendElement(element) ? bendCenterlineRadius(element, pipeRadius) : 0;
  const limit = length * 0.42;
  const start = add(fullStart, scale(dir, Math.min(startTrim, limit)));
  const end = sub(fullEnd, scale(dir, Math.min(endTrim, limit)));
  if (vecLength(sub(end, start)) < Math.max(pipeRadius, 0.001)) return { start: fullStart, end: fullEnd };
  return { start, end };
}
