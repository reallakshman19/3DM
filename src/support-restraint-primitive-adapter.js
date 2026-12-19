import { resolveSupportRestraintVisualSpec } from './support-restraint-visual-catalog.js';
import { ALLOWED_RVM_PRIMITIVE_KINDS } from './rvm-primitive-kind-contract.js';
import { assertSafeApproximationPrimitives } from './rvm-safe-primitive-approximation-policy.js';

const WRITER_SAFE_KINDS = new Set(ALLOWED_RVM_PRIMITIVE_KINDS);

export function buildSupportRestraintPrimitiveRecords(record, context = {}) {
  const spec = resolveSupportRestraintVisualSpec(record);
  const base = normalizeContext(record, context, spec);
  const primitives = buildByFamily(record || {}, spec, base);
  return primitives.map((primitive, index) => stampPrimitive(primitive, spec, index));
}

export function assertSupportRestraintWriterSafePrimitives(primitives) {
  assertSafeApproximationPrimitives(primitives || [], 'support/restraint RVM catalogue primitive output');
  for (const primitive of primitives || []) {
    if (!WRITER_SAFE_KINDS.has(primitive.kind)) {
      throw new Error(`Unsupported support/restraint RVM primitive kind: ${primitive.kind}`);
    }
    assertFiniteVector(primitive.center, `${primitive.name}.center`);
    if (primitive.direction) assertFiniteVector(primitive.direction, `${primitive.name}.direction`);
    if (primitive.kind === 'cylinder') assertPositiveFinite(primitive.radius, `${primitive.name}.radius`);
    if (primitive.kind === 'cylinder') assertPositiveFinite(primitive.length, `${primitive.name}.length`);
    if (primitive.kind === 'pyramid') assertPositiveFinite(primitive.height, `${primitive.name}.height`);
    if (primitive.kind === 'snout') {
      const rb = Number(primitive.radiusBottom);
      const rt = Number(primitive.radiusTop);
      if (!Number.isFinite(rb) || rb < 0 || !Number.isFinite(rt) || rt < 0 || !(rb > 0 || rt > 0)) {
        throw new Error(`${primitive.name} snout requires non-negative radii with at least one positive radius`);
      }
      assertPositiveFinite(primitive.height, `${primitive.name}.height`);
    }
    if (primitive.kind === 'sphere') assertPositiveFinite(primitive.diameter, `${primitive.name}.diameter`);
    if (primitive.kind === 'box') {
      if (!Array.isArray(primitive.lengths) || primitive.lengths.length !== 3) throw new Error(`${primitive.name}.lengths must have 3 entries`);
      primitive.lengths.forEach((value, index) => assertPositiveFinite(value, `${primitive.name}.lengths[${index}]`));
    }
  }
}

function buildByFamily(record, spec, base) {
  const { point, tangent, od, contactRadius, gap, symbolLength, arrowRadius, material, prefix, supportScale, restUp, isUxml } = base;
  const upDir = restUp || [0, 1, 0];
  const useSnoutHead = Boolean(isUxml);
  const axialLaneDir = Math.abs(dot(upDir, tangent)) < 0.85 ? scale(upDir, -1) : orthogonal(tangent);
  if (record.notUnderstood || spec.family === 'UNKNOWN_RESTRAINT') {
    const boxExtent = od * 0.5 * supportScale;
    return [boxPrimitive(`${prefix}_NOT_UNDERSTOOD_BOX`, add(point, scale(upDir, Math.max(od, 100) * supportScale)), [boxExtent, boxExtent, boxExtent], material, 'UNKNOWN_WARNING_BOX')];
  }
  if (spec.family === 'REST') {
    const restDir = (Array.isArray(record.heldDirections) && record.heldDirections.length)
      ? normalize(record.heldDirections[0])
      : upDir;
    if (record.unilateral === false && !record.userOverridden) {
      const topTip = add(point, scale(restDir, contactRadius + gap));
      const bottomTip = add(point, scale(restDir, -contactRadius - gap));
      return arrowTowardTip(`${prefix}_DOWN`, topTip, scale(restDir, -1), symbolLength, arrowRadius, material, 'REST_TWOWAY_DOWN', useSnoutHead)
        .concat(arrowTowardTip(`${prefix}_UP`, bottomTip, restDir, symbolLength, arrowRadius, material, 'REST_TWOWAY_UP', useSnoutHead));
    }
    const tip = add(point, scale(restDir, -contactRadius - gap));
    return arrowTowardTip(`${prefix}_PLUS_Y`, tip, restDir, symbolLength, arrowRadius, material, 'REST_ARROW', useSnoutHead);
  }
  if (spec.family === 'HOLDDOWN') {
    const topTip = add(point, scale(upDir, contactRadius + gap));
    const bottomTip = add(point, scale(upDir, -contactRadius - gap));
    return arrowTowardTip(`${prefix}_DOWN`, topTip, scale(upDir, -1), symbolLength, arrowRadius, material, 'HOLDDOWN_DOWN', useSnoutHead)
      .concat(arrowTowardTip(`${prefix}_UP`, bottomTip, upDir, symbolLength, arrowRadius, material, 'HOLDDOWN_UP', useSnoutHead));
  }
  if (spec.family === 'GUIDE') {
    if (Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden) {
      return record.heldDirections.flatMap((rawDir, idx) => {
        const dir = normalize(rawDir);
        const plusTip = add(point, scale(dir, contactRadius + gap));
        const minusTip = add(point, scale(dir, -contactRadius - gap));
        return arrowTowardTip(`${prefix}_PLUS_${idx + 1}`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, `GUIDE_PLUS_${idx + 1}`, useSnoutHead)
          .concat(arrowTowardTip(`${prefix}_MINUS_${idx + 1}`, minusTip, dir, symbolLength, arrowRadius, material, `GUIDE_MINUS_${idx + 1}`, useSnoutHead));
      });
    }
    return guideAxesForTangent(tangent, upDir).flatMap((axis) => {
      const dir = axisVector(`+${axis}`);
      const plusTip = add(point, scale(dir, contactRadius + gap));
      const minusTip = add(point, scale(dir, -contactRadius - gap));
      return arrowTowardTip(`${prefix}_PLUS_${axis}`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, `GUIDE_PLUS_${axis}`, useSnoutHead)
        .concat(arrowTowardTip(`${prefix}_MINUS_${axis}`, minusTip, dir, symbolLength, arrowRadius, material, `GUIDE_MINUS_${axis}`, useSnoutHead));
    });
  }
  if (spec.family === 'LINE_STOP' || spec.family === 'LIMIT_STOP') {
    const axTangent = (Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden)
      ? normalize(record.heldDirections[0])
      : tangent;
    return axialPair(prefix, point, axTangent, base.visualLane, gap, symbolLength, arrowRadius, material, spec.family, axialLaneDir, useSnoutHead);
  }
  if (spec.family === 'ANCHOR') {
    const anchorAxLane = isUxml
      ? diagonalLanePerpToTangent(tangent, upDir)
      : axialLaneDir;
    const anchorAxDist = isUxml ? contactRadius + arrowRadius * 1.8 : base.visualLane;
    const axial = axialPair(prefix, point, tangent, anchorAxDist, gap, symbolLength, arrowRadius, material, 'ANCHOR_AXIAL', anchorAxLane, useSnoutHead);
    const axes = isUxml ? allLateralAxesForTangent(tangent) : guideAxesForTangent(tangent, upDir);
    const lateral = axes.flatMap((axis) => {
      const dir = axisVector(`+${axis}`);
      const lanePoint = isUxml ? point : add(point, scale(orthogonal(tangent), base.visualLane * 1.15));
      const plusTip = add(lanePoint, scale(dir, contactRadius + gap));
      const minusTip = add(lanePoint, scale(dir, -contactRadius - gap));
      return arrowTowardTip(`${prefix}_ANCHOR_PLUS_${axis}`, plusTip, scale(dir, -1), symbolLength * 0.85, arrowRadius, material, `ANCHOR_PLUS_${axis}`, useSnoutHead)
        .concat(arrowTowardTip(`${prefix}_ANCHOR_MINUS_${axis}`, minusTip, dir, symbolLength * 0.85, arrowRadius, material, `ANCHOR_MINUS_${axis}`, useSnoutHead));
    });
    return axial.concat(lateral);
  }
  if (spec.family === 'AXIS_RESTRAINT') {
    if (Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden) {
      const dir = normalize(record.heldDirections[0]);
      const parallel = Math.abs(dot(dir, tangent)) > 0.85;
      const lane = parallel ? scale(axialLaneDir, base.visualLane) : [0, 0, 0];
      const radialDist = parallel ? (gap > 0 ? gap / 2 : 0) : (contactRadius + gap);
      const axisKey = String(record.axis || 'AXIS').replace(/[^A-Za-z0-9_+-]+/g, '_');
      if (record.unilateral === false) {
        const plusTip = add(add(point, lane), scale(dir, radialDist));
        const minusTip = add(add(point, lane), scale(dir, -radialDist));
        return arrowTowardTip(`${prefix}_${axisKey}_POS`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, 'AXIS_RESTRAINT_TWOWAY_POS', useSnoutHead)
          .concat(arrowTowardTip(`${prefix}_${axisKey}_NEG`, minusTip, dir, symbolLength, arrowRadius, material, 'AXIS_RESTRAINT_TWOWAY_NEG', useSnoutHead));
      }
      const pushTip = add(add(point, lane), scale(dir, -radialDist));
      return arrowTowardTip(`${prefix}_${axisKey}`, pushTip, dir, symbolLength, arrowRadius, material, 'AXIS_RESTRAINT_PUSH', useSnoutHead);
    }
    const dir = axisVector(record.axis || record.signAxis || '+X');
    const parallel = Math.abs(dot(dir, tangent)) > 0.85;
    const lane = parallel ? scale(axialLaneDir, base.visualLane) : [0, 0, 0];
    const tip = add(add(point, lane), scale(dir, contactRadius + gap));
    return arrowTowardTip(`${prefix}_${String(record.axis || 'AXIS').replace(/[^A-Za-z0-9_+-]+/g, '_')}`, tip, scale(dir, -1), symbolLength, arrowRadius, material, 'AXIS_RESTRAINT_ARROW', useSnoutHead);
  }
  if (spec.family === 'SPRING') {
    return springStack(prefix, point, upDir, contactRadius, gap, symbolLength, tangent, od, material, spec.coilCount || 5, supportScale, isUxml);
  }
  const boxExtent = od * 0.5 * supportScale;
  return [boxPrimitive(`${prefix}_UNKNOWN_BOX`, add(point, scale(upDir, Math.max(od, 100) * supportScale)), [boxExtent, boxExtent, boxExtent], material, 'UNKNOWN_WARNING_BOX')];
}

function normalizeContext(record, context, spec) {
  const od = positiveNumber(context.od ?? context.bore ?? record?.od ?? record?.bore, 100);
  const point = vector3(context.point ?? context.center ?? record?.point, [0, 0, 0]);
  const tangent = normalize(vector3(context.tangent ?? record?.tangent, [1, 0, 0]));
  const gapMm = Number(context.gapMm ?? record?.gapMm);
  const isUxml = String(record?.source || context.source || '').toUpperCase() === 'UXML';
  const gap = Number.isFinite(gapMm) ? (isUxml ? gapMm : gapMm * 10) : 0;
  const rawScale = Number(context.supportScale ?? record?.supportScale);
  const supportScale = Number.isFinite(rawScale) && rawScale > 0 ? Math.min(10, Math.max(0.1, rawScale)) : 1;
  const symbolLength = Math.max(od * spec.symbolLengthFactor, spec.minimumSymbolLength) * supportScale;
  const arrowRadius = Math.max(od * spec.arrowRadiusFactor, spec.minimumArrowRadius) * supportScale;
  const axisToken = String(record?.axis || context.axis || '').trim().toUpperCase();
  const restUp = isUxml
    ? [0, 0, 1]
    : (Array.isArray(context.modelUp)
      ? context.modelUp
      : (/^(?:GLOBAL_|[+-])?Z$/.test(axisToken) ? [0, 0, 1] : [0, 1, 0]));
  const safeNode = String(record?.node ?? context.node ?? 'NODE').replace(/[^A-Za-z0-9_+-]+/g, '_');
  const sourceClass = String(record?.sourceClass || context.sourceClass || 'SUPPORT').replace(/[^A-Za-z0-9_+-]+/g, '_');
  return {
    point,
    tangent,
    od,
    contactRadius: od / 2,
    visualLane: od * 2 / 3,
    gap,
    isUxml,
    supportScale,
    restUp,
    symbolLength,
    arrowRadius,
    material: context.material ?? record?.material ?? 0,
    prefix: `${sourceClass}_${safeNode}_${spec.family}`
  };
}

function stampPrimitive(primitive, spec, index) {
  return Object.freeze({
    ...primitive,
    supportCatalogue: true,
    supportVisualKey: spec.visualKey,
    supportVisualRecipeId: spec.recipeId,
    supportVisualSchema: spec.catalogSchemaVersion,
    supportVisualFamily: spec.family,
    proportionalFallback: spec.proportionalFallback,
    vendorDimensionalDbBacked: spec.vendorDimensionalDbBacked,
    adapterOrdinal: index,
    safeApproximationPolicyApplied: true
  });
}

function axialPair(prefix, point, tangent, visualLane, gap, symbolLength, arrowRadius, material, rolePrefix, laneAxis = orthogonal(tangent), useSnoutHead = false) {
  const lane = scale(laneAxis, visualLane);
  const center = add(point, lane);
  const separation = gap > 0 ? gap : 0;
  const tipA = add(center, scale(tangent, separation / 2));
  const tipB = add(center, scale(tangent, -separation / 2));
  return arrowTowardTip(`${prefix}_AXIAL_A`, tipA, scale(tangent, -1), symbolLength, arrowRadius, material, `${rolePrefix}_A`, useSnoutHead)
    .concat(arrowTowardTip(`${prefix}_AXIAL_B`, tipB, tangent, symbolLength, arrowRadius, material, `${rolePrefix}_B`, useSnoutHead));
}

function arrowTowardTip(name, tip, directionTowardTip, length, radius, material, role, useSnoutHead = false) {
  const dir = normalize(directionTowardTip);
  const headLength = length * 0.32;
  const stemLength = length - headLength;
  const stemCenter = sub(tip, scale(dir, headLength + stemLength / 2));
  const headCenter = sub(tip, scale(dir, headLength / 2));
  const stemRadius = useSnoutHead ? radius * 0.38 : radius * 0.35;
  const headPrimitive = useSnoutHead
    ? {
        kind: 'snout',
        name: `${name}_HEAD`,
        role: `${role}_HEAD`,
        center: headCenter,
        direction: dir,
        radiusBottom: radius * 1.45,
        radiusTop: Math.max(radius * 0.06, 0.5),
        height: headLength,
        offsetX: 0,
        offsetY: 0,
        material
      }
    : {
        kind: 'pyramid',
        name: `${name}_HEAD`,
        role: `${role}_HEAD`,
        center: headCenter,
        direction: dir,
        bottom: [radius * 2, radius * 2],
        top: [Math.max(radius * 0.05, 0.01), Math.max(radius * 0.05, 0.01)],
        offset: [0, 0],
        height: headLength,
        material
      };
  return [
    {
      kind: 'cylinder',
      name: `${name}_STEM`,
      role: `${role}_STEM`,
      center: stemCenter,
      direction: dir,
      radius: stemRadius,
      length: stemLength,
      material
    },
    headPrimitive
  ];
}

function boxPrimitive(name, center, lengths, material, role) {
  return {
    kind: 'box',
    name,
    role,
    center,
    direction: [0, 0, 1],
    lengths,
    material
  };
}

function springStack(prefix, point, upDir, contactRadius, gap, symbolLength, tangent, od, material, count, supportScale = 1, isUxml = false) {
  const spacing = Math.max(od * 0.18, 18) * supportScale;
  const radius = Math.max(od * 0.065, 6.5) * supportScale;
  if (isUxml) {
    const isVertical = Math.abs(dot(upDir, tangent)) > 0.85;
    const stackLen = Math.max((count - 1) * spacing, od * 0.65 * supportScale);
    const barLen = Math.max(od * 0.65, 52) * supportScale;
    const lateralOut = isVertical ? orthogonal(tangent) : [0, 0, 0];
    const center = isVertical
      ? add(point, scale(lateralOut, contactRadius + gap + Math.max(od * 0.45 * supportScale, 42)))
      : add(point, scale(upDir, -contactRadius - gap - symbolLength * 0.65));
    const coilDir = isVertical ? normalize(cross(upDir, lateralOut)) : orthogonal(tangent);
    const primitives = [];
    for (let index = 0; index < count; index += 1) {
      const offset = (index - (count - 1) / 2) * spacing;
      primitives.push({
        kind: 'cylinder',
        name: `${prefix}_SPRING_${index + 1}`,
        role: `SPRING_COIL_${index + 1}`,
        center: add(center, scale(upDir, offset)),
        direction: coilDir,
        radius,
        length: barLen,
        material
      });
    }
    const rodLen = stackLen + radius * 4;
    primitives.push({
      kind: 'cylinder',
      name: `${prefix}_SPRING_ROD`,
      role: 'SPRING_HANGER_ROD',
      center,
      direction: upDir,
      radius: radius * 0.55,
      length: rodLen,
      material
    });
    if (isVertical) {
      const armStart = add(point, scale(lateralOut, contactRadius));
      const armDelta = sub(center, armStart);
      const armLen = vecLength(armDelta);
      if (armLen > 1) {
        primitives.push({
          kind: 'cylinder',
          name: `${prefix}_SPRING_BRACKET`,
          role: 'SPRING_SIDE_BRACKET',
          center: scale(add(armStart, center), 0.5),
          direction: normalize(armDelta),
          radius: radius * 0.55,
          length: armLen,
          material
        });
      }
    }
    return primitives;
  }
  const center = add(point, scale(upDir, -contactRadius - gap - symbolLength * 0.65));
  const length = Math.max(od * 0.55, 45) * supportScale;
  const lateral = orthogonal(tangent);
  const primitives = [];
  for (let index = 0; index < count; index += 1) {
    const offset = (index - (count - 1) / 2) * spacing;
    primitives.push({
      kind: 'cylinder',
      name: `${prefix}_SPRING_${index + 1}`,
      role: `SPRING_COIL_${index + 1}`,
      center: add(center, scale(tangent, offset)),
      direction: lateral,
      radius: Math.max(od * 0.06, 6) * supportScale,
      length,
      material
    });
  }
  return primitives;
}

function guideAxesForTangent(tangent, modelUp = [0, 1, 0]) {
  const axis = dominantAxis(tangent);
  if (modelUp[2] > 0.5) {
    if (axis === 'X') return ['Y'];
    if (axis === 'Y') return ['X'];
    return ['X', 'Y'];
  }
  if (axis === 'X') return ['Z'];
  if (axis === 'Z') return ['X'];
  return ['X', 'Z'];
}

function allLateralAxesForTangent(tangent) {
  const axis = dominantAxis(tangent);
  if (axis === 'X') return ['Y', 'Z'];
  if (axis === 'Y') return ['X', 'Z'];
  return ['X', 'Y'];
}

function diagonalLanePerpToTangent(tangent, upDir) {
  const p1 = orthogonal(tangent);
  const p2 = normalize(cross(tangent, p1));
  const cand = normalize(add(p1, p2));
  return dot(cand, upDir) <= 0 ? cand : scale(cand, -1);
}

function dominantAxis(vector) {
  const values = [Math.abs(vector[0]), Math.abs(vector[1]), Math.abs(vector[2])];
  if (values[0] >= values[1] && values[0] >= values[2]) return 'X';
  if (values[1] >= values[0] && values[1] >= values[2]) return 'Y';
  return 'Z';
}

function axisVector(axis) {
  const value = String(axis || '+X');
  const sign = value.startsWith('-') ? -1 : 1;
  const name = value.replace(/[+\-]/g, '').toUpperCase();
  if (name === 'Y') return [0, sign, 0];
  if (name === 'Z') return [0, 0, sign];
  return [sign, 0, 0];
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(vector, factor) {
  return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function vecLength(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

function normalize(vector) {
  const length = vecLength(vector);
  return length > 1e-12 ? scale(vector, 1 / length) : [1, 0, 0];
}

function orthogonal(direction) {
  const dir = normalize(direction);
  const reference = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(dir, reference));
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function vector3(value, fallback) {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const parsed = [Number(value[0]), Number(value[1]), Number(value[2])];
  return parsed.every(Number.isFinite) ? parsed : fallback;
}

function assertFiniteVector(vector, label) {
  if (!Array.isArray(vector) || vector.length !== 3 || !vector.every(Number.isFinite)) {
    throw new Error(`${label} must be a finite 3-vector`);
  }
}

function assertPositiveFinite(value, label) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive finite number`);
  }
}
