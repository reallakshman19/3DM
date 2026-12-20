import {
  directionsHeld,
  fromStored,
  inputXmlUp,
  rowFromInputXml,
  toStored
} from '../vendor/uxml-axes/uxml-axes.mjs';

/** CAESAR II writes -1.0101 where a value is not stated. */
const NOT_STATED = -1.0101;
const PARALLEL = Math.cos(Math.PI / 180);

const TEXT_ROWS = Object.freeze([
  [/^(ANC|ANCHOR|FIXED)$/, { kind: 'ANCHOR', frame: 'GLOBAL', direction: null, unilateral: false }],
  [/^(GUI|GUIDE)$/, { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }],
  [/^(LIM|LIMIT|LIMIT_?STOP|LINE_?STOP)$/, { kind: 'LINESTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false }],
  [/^REST$/, { kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true }]
]);
const FAMILY_OF_KIND = Object.freeze({ ANCHOR: 'ANCHOR', GUIDE: 'GUIDE', LINESTOP: 'LINE_STOP', REST: 'REST', RESTRAINT: 'AXIS_RESTRAINT' });

/** A number as CAESAR II states it, or null when the file leaves it empty. */
export function statedNumber(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const value = Number(String(raw).trim());
  return Number.isFinite(value) && Math.abs(value - NOT_STATED) > 1e-4 ? value : null;
}

function statedVector(x, y, z) {
  const parts = [x, y, z].map(statedNumber);
  return parts.every((value) => value === null) ? null : { x: parts[0] ?? 0, y: parts[1] ?? 0, z: parts[2] ?? 0 };
}

function axisName(vector) {
  if (!vector) return null;
  const hit = Object.entries(vector).find(([, value]) => Math.abs(value) > 0.99);
  return hit ? `${hit[1] < 0 ? '-' : '+'}${hit[0].toUpperCase()}` : null;
}

/**
 * Vertical axis of an InputXML. userUp ('+Y' or '+Z') is the user's own answer and wins. When neither
 * the file nor the user says it, the model is drawn Y up as before, with a warning that asks.
 */
export function resolveInputXmlAxes({ north, types = [], userUp = null }) {
  const northVector = north ? statedVector(north.x, north.y, north.z) : null;
  const plantNorth = axisName(northVector);
  if (userUp === '+Y' || userUp === '+Z') return { up: userUp, basis: 'USER', plantNorth, warning: null };
  const codes = types.map(statedNumber).filter((value) => value !== null);
  const up = inputXmlUp(northVector, codes);
  if (up) {
    const fromNorth = plantNorth?.endsWith('Y') || plantNorth?.endsWith('Z');
    return { up, basis: fromNorth ? 'NORTH' : 'ONE_WAY_RESTS', plantNorth, warning: null };
  }
  return {
    up: '+Y',
    basis: 'ASSUMED',
    plantNorth,
    warning: 'INPUTXML_UP_UNKNOWN: the file does not say which way is up; drawn with Y up. Choose the vertical axis to confirm or change it.'
  };
}

/** The run of the pipe at a node, only when every element there lies on one line: otherwise it would be a guess. */
function pipeRunAtNode(elementsAtNode = []) {
  const runs = elementsAtNode
    .map((element) => ({ x: element.dx, y: element.dy, z: element.dz }))
    .map((v) => ({ v, length: Math.hypot(v.x, v.y, v.z) }))
    .filter((run) => run.length > 1e-8)
    .map(({ v, length }) => ({ x: v.x / length, y: v.y / length, z: v.z / length }));
  if (!runs.length) return { run: null, ambiguous: false };
  const ambiguous = runs.some((v) => Math.abs(v.x * runs[0].x + v.y * runs[0].y + v.z * runs[0].z) < PARALLEL);
  return { run: ambiguous ? null : runs[0], ambiguous };
}

function rowOf(restraint, cosines, up) {
  const code = statedNumber(restraint.typeCode);
  if (code !== null) return rowFromInputXml(code, cosines, up);
  const text = String(restraint.typeCode).trim().toUpperCase().replace(/[\s-]+/g, '_');
  return TEXT_ROWS.find(([pattern]) => pattern.test(text))?.[1] || null;
}

function sourceAxisLabel(direction) {
  const name = axisName({ x: direction[0], y: direction[1], z: direction[2] });
  return name || 'CUSTOM';
}

/**
 * Reads the restraints of an InputXML by the shared contract and returns them in the file's own axes,
 * ready to draw. A restraint whose type is empty is skipped; one that cannot be read is kept and
 * marked as not understood, with the contract's error code.
 */
export function readInputXmlRestraints(rawRestraints, { up, elements = [] }) {
  const byNode = new Map();
  for (const element of elements) {
    for (const node of new Set([element.fromNode, element.toNode])) {
      if (!byNode.has(node)) byNode.set(node, []);
      byNode.get(node).push(element);
    }
  }

  const out = [];
  for (const raw of rawRestraints) {
    const typeText = String(raw.typeCode ?? '').trim();
    if (!typeText || (Number.isFinite(Number(typeText)) && statedNumber(typeText) === null)) continue;
    const { xCosine, yCosine, zCosine, ...restraint } = raw;
    const cosines = statedVector(xCosine, yCosine, zCosine);
    const base = { ...restraint, xCos: cosines?.x ?? 0, yCos: cosines?.y ?? 0, zCos: cosines?.z ?? 0 };

    // Hangers and springs have no InputXML restraint row in the contract; keep the app's own symbol.
    if (/HANGER|SPRING/i.test(typeText)) {
      out.push({ ...base, family: 'SPRING', axis: up, sign: '+' });
      continue;
    }

    try {
      const row = rowOf(restraint, cosines, up);
      if (!row) throw Object.assign(new Error(`RESTRAINT_TYPE_UNKNOWN: InputXML type ${JSON.stringify(typeText)}`), { code: 'RESTRAINT_TYPE_UNKNOWN' });
      const { run, ambiguous } = pipeRunAtNode(byNode.get(restraint.node));
      if (row.frame === 'PIPE' && ambiguous) {
        throw Object.assign(new Error(`SUPPORT_HOST_NOT_UNIQUE: ${row.kind} at node ${restraint.node}, where the pipe changes direction`), { code: 'SUPPORT_HOST_NOT_UNIQUE' });
      }
      const held = directionsHeld(row, run ? toStored(run, up) : null)
        .map((direction) => fromStored(direction, up))
        .map((direction) => [direction.x, direction.y, direction.z]);
      const family = FAMILY_OF_KIND[row.kind];
      const sign = row.unilateral ? sourceAxisLabel(held[0])[0] : '±';
      const axis = family === 'ANCHOR' ? 'ALL_DOFS'
        : family === 'GUIDE' ? 'PIPE_LATERAL'
          : family === 'LINE_STOP' ? 'PIPE_AXIAL'
            : row.unilateral ? sourceAxisLabel(held[0]) : sourceAxisLabel(held[0]).replace(/^[+-]/, '±');
      out.push({
        ...base,
        family,
        axis,
        sign,
        unilateral: row.unilateral,
        heldDirections: family === 'ANCHOR' ? null : held,
        ...(run ? { hostTangent: [run.x, run.y, run.z] } : {}),
        uxmlRow: row
      });
    } catch (error) {
      out.push({
        ...base,
        family: 'UNKNOWN_RESTRAINT',
        axis: 'UNKNOWN',
        sign: 'UNKNOWN',
        heldDirections: null,
        notUnderstood: true,
        popupRequired: true,
        problemCode: error?.code || 'RESTRAINT_NOT_UNDERSTOOD',
        warningText: error?.message || String(error)
      });
    }
  }
  return out;
}
