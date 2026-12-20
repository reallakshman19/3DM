/** Materials, vectors and model lookups shared by the RVM export tree builders. */

export const MATERIALS = {
  pipe: 12,
  rigid: 27,
  bend: 6,
  valve: 7,
  rest: 6,
  guide: 17,
  lineStop: 19,
  holddown: 22,
  spring: 31,
  warning: 11
};

export function clampVal(value, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, value));
}

export function normalizeSupportScale(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? clampVal(parsed, 0.1, 10) : 1;
}

export function positiveOptional(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function buildElementIndex(model) {
  const index = new Map();
  for (const element of model.elements) {
    for (const node of [element.fromNode, element.toNode]) {
      if (!index.has(node)) index.set(node, []);
      index.get(node).push(element);
    }
  }
  return index;
}

export function nodePosition(model, nodeId) {
  const raw = String(nodeId ?? '').trim();
  return model.nodes.get(raw) || model.nodes.get(String(Number(nodeId))) || null;
}

export function localTangent(elementByNode, nodeId) {
  const elements = elementByNode.get(String(nodeId ?? '').trim()) || elementByNode.get(String(Number(nodeId))) || [];
  if (!elements.length) return [1, 0, 0];
  const element = elements[0];
  const tangent = [element.dx, element.dy, element.dz];
  return vecLength(tangent) > 1e-8 ? tangent : [1, 0, 0];
}

export function localOd(elementByNode, nodeId) {
  const elements = elementByNode.get(String(Number(nodeId))) || [];
  if (!elements.length) return 100;
  return positiveNumber(elements[0].props.odMm ?? elements[0].props.bore, 100);
}

export function pointFromNode(node) {
  return [Number(node.x) || 0, Number(node.y) || 0, Number(node.z) || 0];
}

export function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function safeName(value) {
  const clean = String(value || 'UNNAMED').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'UNNAMED';
}

export function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(vector, factor) {
  return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

export function vecLength(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

export function normalize(vector) {
  const length = vecLength(vector);
  return length > 1e-12 ? scale(vector, 1 / length) : [1, 0, 0];
}

export function orthogonal(direction) {
  const dir = normalize(direction);
  const reference = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(dir, reference));
}
