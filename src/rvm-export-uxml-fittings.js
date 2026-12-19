import { modelUpVector } from './model-up-axis.js';
import {
  MATERIALS,
  clampVal,
  positiveOptional,
  pointFromNode,
  safeName,
  add,
  sub,
  scale,
  dot,
  cross,
  vecLength,
  normalize,
  orthogonal
} from './rvm-export-common.js';
import {
  isBendElement,
  bendSegmentPrimitives,
  componentAttributes,
  componentMaterial
} from './rvm-export-component-parts.js';

/** UXML components drawn from the dimensions the CAD published. */

export function createUxmlComponentNode(element, elementByNode, model) {
  const fullStart = pointFromNode(element.from);
  const fullEnd = pointFromNode(element.to);
  const fullDelta = sub(fullEnd, fullStart);
  const fullLength = vecLength(fullDelta);

  if (!(fullLength > 1e-6)) {
    throw new Error(`Degenerate zero-length endpoints on UXML ${element.rawType || element.type} "${element.id}".`);
  }

  const rawType = String(element.rawType || element.type || '').toUpperCase();
  const requirePhysicalOd = rawType === 'PIPE' || element.props?.odSource === 'unresolved';
  const verifiedOd = requirePhysicalOd
    ? positiveOptional(element.props?.odMm)
    : (positiveOptional(element.props?.odMm) ?? positiveOptional(element.props?.nominalBoreMm));
  if (!(verifiedOd > 0)) {
    throw new Error(`Missing required physical outside diameter (odMm) for UXML ${element.rawType || element.type} "${element.id}".`);
  }

  const radius = verifiedOd / 2;
  const material = componentMaterial(element);
  const baseName = safeName(element.id);
  const dir = normalize(fullDelta);
  const modelUp = modelUpVector(model);
  const primitives = [];

  if (rawType === 'PIPE') {
    const pipeStart = Array.isArray(element.props?.trimmedStartMm) ? element.props.trimmedStartMm : fullStart;
    const pipeEnd = Array.isArray(element.props?.trimmedEndMm) ? element.props.trimmedEndMm : fullEnd;
    const pipeDelta = sub(pipeEnd, pipeStart);
    const pipeLength = vecLength(pipeDelta);
    if (!(pipeLength > 1e-6)) {
      throw new Error(`Degenerate zero-length endpoints after elbow trimming on UXML PIPE "${element.id}".`);
    }
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_BODY`,
      center: scale(add(pipeStart, pipeEnd), 0.5),
      direction: normalize(pipeDelta),
      radius,
      length: pipeLength,
      material
    });
  } else if (rawType === 'REDUCER') {
    primitives.push(...uxmlReducerPrimitives({
      baseName,
      fullStart,
      fullEnd,
      dir,
      fullLength,
      radius,
      element,
      material
    }));
  } else if (rawType === 'FLANGE') {
    primitives.push(...uxmlFlangePrimitives({
      baseName,
      fullStart,
      fullEnd,
      dir,
      fullLength,
      radius,
      element,
      material,
      modelUp
    }));
  } else if (rawType === 'TEE') {
    primitives.push(...uxmlTeePrimitives({
      baseName,
      fullStart,
      fullEnd,
      dir,
      fullLength,
      radius,
      verifiedOd,
      element,
      material
    }));
  } else if (rawType === 'VALVE') {
    primitives.push(...uxmlValvePrimitives({
      baseName,
      fullStart,
      fullEnd,
      dir,
      fullLength,
      radius,
      element,
      material,
      modelUp
    }));
  } else if (rawType === 'OLET') {
    primitives.push(...uxmlOletPrimitives({
      baseName,
      fullStart,
      fullEnd,
      dir,
      fullLength,
      radius,
      element,
      material
    }));
  } else if (rawType === 'ELBOW' || isBendElement(element)) {
    const ep1 = Array.isArray(element.props?.ep1PointMm) ? element.props.ep1PointMm : fullStart;
    const cp = Array.isArray(element.props?.cpPointMm) ? element.props.cpPointMm : null;
    const ep2 = Array.isArray(element.props?.ep2PointMm) ? element.props.ep2PointMm : fullEnd;
    const arcPrimitives = cp
      ? buildCircularElbowArcCylinders(ep1, cp, ep2, radius, material, baseName)
      : [];
    if (arcPrimitives.length) {
      primitives.push(...arcPrimitives);
    } else {
      const bendPrimitives = bendSegmentPrimitives(element, elementByNode, radius);
      if (bendPrimitives.length) {
        primitives.push(...bendPrimitives);
      } else {
        primitives.push({
          kind: 'cylinder',
          name: `${baseName}_BODY`,
          center: scale(add(fullStart, fullEnd), 0.5),
          direction: dir,
          radius,
          length: fullLength,
          material
        });
      }
    }
  } else {
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_BODY`,
      center: scale(add(fullStart, fullEnd), 0.5),
      direction: dir,
      radius,
      length: fullLength,
      material
    });
  }

  return {
    name: baseName,
    material,
    attributes: componentAttributes(element),
    primitives,
    children: []
  };
}

function uxmlReducerPrimitives({ baseName, fullStart, fullEnd, dir, fullLength, radius, element, material }) {
  const smallOd = positiveOptional(element.props?.smallOdMm);
  if (smallOd && Math.abs(smallOd - radius * 2) > 1e-3 && fullLength > 2e-6) {
    const startBore = parseBoreScalar(element.props?.startBore);
    const endBore = parseBoreScalar(element.props?.endBore);
    const isExpander = startBore && endBore && startBore < endBore;
    const r1 = isExpander ? smallOd / 2 : radius;
    const r2 = isExpander ? radius : smallOd / 2;
    return [{
      kind: 'snout',
      name: `${baseName}_CONICAL_BODY`,
      center: scale(add(fullStart, fullEnd), 0.5),
      direction: dir,
      radiusBottom: r1,
      radiusTop: r2,
      height: fullLength,
      offsetX: 0,
      offsetY: 0,
      material
    }];
  }
  return [{
    kind: 'cylinder',
    name: `${baseName}_BODY`,
    center: scale(add(fullStart, fullEnd), 0.5),
    direction: dir,
    radius,
    length: fullLength,
    material
  }];
}

function uxmlFlangePrimitives({ baseName, fullStart, fullEnd, dir, fullLength, radius, element, material, modelUp }) {
  const rawPlateT = positiveOptional(element.props?.flangeThicknessMm);
  const plateT = rawPlateT != null
    ? (rawPlateT < fullLength - 1e-3 ? rawPlateT : null)
    : (fullLength >= 18 ? clampVal(fullLength * 0.28, 8, fullLength * 0.65) : null);

  if (!plateT) {
    return [{
      kind: 'cylinder',
      name: `${baseName}_BODY`,
      center: scale(add(fullStart, fullEnd), 0.5),
      direction: dir,
      radius,
      length: fullLength,
      material
    }];
  }

  const primitives = [];
  const matingFace = String(element.props?.flangeMatingFace || '').toUpperCase();
  const matingAtStart = matingFace === 'EP1';
  const hubBaseR = (positiveOptional(element.props?.flangeHubBaseOdMm) ?? Math.max(radius * 1.42, 1)) / 2;
  const hubEndR = (positiveOptional(element.props?.flangeHubEndOdMm) ?? positiveOptional(element.props?.nominalBoreMm) ?? hubBaseR * 1.78) / 2;
  const hubLen = Math.max(fullLength - plateT, 1e-3);
  const rfLen = plateT > 6 ? clampVal(plateT * 0.14, 1.5, 4.5) : 0;
  const rfRadius = clampVal(Math.max(hubBaseR * 1.06, radius * 0.80), hubBaseR, radius * 0.96);

  const hubDir = matingAtStart ? sub([0, 0, 0], dir) : dir;
  const plateStart = matingAtStart ? add(fullStart, scale(dir, rfLen)) : sub(fullEnd, scale(dir, plateT));
  const plateEnd = matingAtStart ? add(fullStart, scale(dir, plateT)) : sub(fullEnd, scale(dir, rfLen));
  const plateLen = Math.max(plateT - rfLen, 1);
  const plateCenter = scale(add(plateStart, plateEnd), 0.5);

  // Tapered weld-neck hub (snout Bottom is pipe weld end, Top is flange hub base)
  if (matingAtStart) {
    const hubStart = add(fullStart, scale(dir, plateT));
    primitives.push({
      kind: 'snout',
      name: `${baseName}_WELD_NECK_HUB`,
      center: scale(add(hubStart, fullEnd), 0.5),
      direction: dir,
      radiusBottom: hubBaseR,
      radiusTop: hubEndR,
      height: hubLen,
      offsetX: 0,
      offsetY: 0,
      material
    });
  } else {
    const hubEnd = sub(fullEnd, scale(dir, plateT));
    primitives.push({
      kind: 'snout',
      name: `${baseName}_WELD_NECK_HUB`,
      center: scale(add(fullStart, hubEnd), 0.5),
      direction: dir,
      radiusBottom: hubEndR,
      radiusTop: hubBaseR,
      height: hubLen,
      offsetX: 0,
      offsetY: 0,
      material
    });
  }

  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_FLANGE_FACE`,
    center: plateCenter,
    direction: dir,
    radius,
    length: plateLen,
    material
  });

  if (rfLen > 0) {
    const rfCenter = matingAtStart
      ? add(fullStart, scale(dir, rfLen / 2))
      : sub(fullEnd, scale(dir, rfLen / 2));
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_RAISED_FACE`,
      center: rfCenter,
      direction: dir,
      radius: rfRadius,
      length: rfLen,
      material
    });
  }

  const boltCount = Math.min(Math.max(Math.round(Number(element.props?.flangeBoltCount || 0)), 0), 24);
  const boltCircleR = positiveOptional(element.props?.flangeBoltCircleMm)
    ? element.props.flangeBoltCircleMm / 2
    : (hubBaseR + radius) * 0.52;
  if (boltCount >= 4 && boltCircleR > hubBaseR && boltCircleR < radius) {
    const upRef = perpendicularUp(hubDir, modelUp);
    const uAxis = upRef;
    const vAxis = normalize(cross(dir, uAxis));
    const boltHoleDia = positiveOptional(element.props?.flangeBoltHoleMm) ?? plateT * 0.78;
    const boltDia = clampVal(Math.max(boltHoleDia, plateT * 1.12), 12, radius * 0.24);
    for (let i = 0; i < boltCount; i += 1) {
      const angle = (2 * Math.PI * i) / boltCount;
      const offset = add(scale(uAxis, boltCircleR * Math.cos(angle)), scale(vAxis, boltCircleR * Math.sin(angle)));
      primitives.push({
        kind: 'sphere',
        name: `${baseName}_BOLT_${String(i + 1).padStart(2, '0')}`,
        center: add(plateCenter, offset),
        diameter: boltDia,
        material: MATERIALS.pipe
      });
    }
  }

  return primitives;
}

function uxmlTeePrimitives({ baseName, fullStart, fullEnd, dir, fullLength, radius, verifiedOd, element, material }) {
  const primitives = [];
  const brOd = positiveOptional(element.props?.branchOdMm) ?? positiveOptional(element.props?.branchBoreMm) ?? verifiedOd;
  const brRadius = brOd / 2;
  const cp = Array.isArray(element.props?.cpPointMm) ? element.props.cpPointMm : scale(add(fullStart, fullEnd), 0.5);
  const bp = Array.isArray(element.props?.branchPointMm) ? element.props.branchPointMm : null;

  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_RUN_BODY`,
    center: scale(add(fullStart, fullEnd), 0.5),
    direction: dir,
    radius,
    length: fullLength,
    material
  });

  if (fullLength > 40) {
    const collarLen = clampVal(fullLength * 0.10, 10, 28);
    const collarR = radius * 1.07;
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_RUN_COLLAR_1`,
      center: add(fullStart, scale(dir, collarLen / 2)),
      direction: dir,
      radius: collarR,
      length: collarLen,
      material
    });
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_RUN_COLLAR_2`,
      center: sub(fullEnd, scale(dir, collarLen / 2)),
      direction: dir,
      radius: collarR,
      length: collarLen,
      material
    });
  }

  primitives.push({
    kind: 'sphere',
    name: `${baseName}_CROTCH_BODY`,
    center: cp,
    diameter: Math.max(verifiedOd, brOd) * 1.12,
    material
  });

  if (bp) {
    const brDelta = sub(bp, cp);
    const brLen = vecLength(brDelta);
    if (brLen > 1e-6) {
      const brDir = normalize(brDelta);
      if (brLen > 24) {
        const collarLen = clampVal(brLen * 0.22, 12, 36);
        const saddleLen = brLen - collarLen;
        const saddleEnd = sub(bp, scale(brDir, collarLen));
        const saddleR = Math.max(brRadius * 1.24, Math.min(radius * 1.04, brRadius * 1.38));
        primitives.push({
          kind: 'snout',
          name: `${baseName}_BRANCH_SADDLE`,
          center: scale(add(cp, saddleEnd), 0.5),
          direction: brDir,
          radiusBottom: saddleR,
          radiusTop: brRadius,
          height: saddleLen,
          offsetX: 0,
          offsetY: 0,
          material
        });
        primitives.push({
          kind: 'cylinder',
          name: `${baseName}_BRANCH_BODY`,
          center: scale(add(saddleEnd, bp), 0.5),
          direction: brDir,
          radius: brRadius,
          length: collarLen,
          material
        });
      } else {
        primitives.push({
          kind: 'cylinder',
          name: `${baseName}_BRANCH_BODY`,
          center: scale(add(cp, bp), 0.5),
          direction: brDir,
          radius: brRadius,
          length: brLen,
          material
        });
      }
    }
  }

  return primitives;
}

function uxmlOletPrimitives({ baseName, fullStart, fullEnd, dir, fullLength, radius, element, material }) {
  const outletOd = positiveOptional(element.props?.branchOdMm) ?? positiveOptional(element.props?.smallOdMm);
  const topR = outletOd ? outletOd / 2 : radius * 0.72;
  const bottomR = Math.max(radius * 1.12, topR * 1.35);
  return [{
    kind: 'snout',
    name: `${baseName}_OLET_SADDLE`,
    center: scale(add(fullStart, fullEnd), 0.5),
    direction: dir,
    radiusBottom: bottomR,
    radiusTop: topR,
    height: fullLength,
    offsetX: 0,
    offsetY: 0,
    material
  }];
}

function uxmlValvePrimitives({ baseName, fullStart, fullEnd, dir, fullLength, radius, element, material, modelUp }) {
  const primitives = [];
  const subtype = String(element.props?.valveSubtype || element.rawType || element.type || '').toUpperCase();
  const bodyMat = MATERIALS.valve;
  const endFlangeT = positiveOptional(element.props?.flangeThicknessMm) ?? clampVal(Math.min(fullLength * 0.085, radius * 0.34), 10, 34);
  const endFlangeR = clampVal(positiveOptional(element.props?.flangeOdMm) ? element.props.flangeOdMm / 2 : radius * 1.44, radius * 1.24, radius * 1.65);
  let innerStart = fullStart;
  let innerEnd = fullEnd;
  if (fullLength > endFlangeT * 2.5) {
    innerStart = add(fullStart, scale(dir, endFlangeT));
    innerEnd = sub(fullEnd, scale(dir, endFlangeT));
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_END_FLANGE_1`,
      center: scale(add(fullStart, innerStart), 0.5),
      direction: dir,
      radius: endFlangeR,
      length: endFlangeT,
      material
    });
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_END_FLANGE_2`,
      center: scale(add(innerEnd, fullEnd), 0.5),
      direction: dir,
      radius: endFlangeR,
      length: endFlangeT,
      material
    });
  }

  const innerLen = Math.max(vecLength(sub(innerEnd, innerStart)), 1);
  const isBallOrPlug = subtype.includes('BALL') || subtype.includes('PLUG');
  const bodyMargin = isBallOrPlug
    ? clampVal(radius * 1.28, radius * 1.12, innerLen * 0.35) * 0.55
    : clampVal(innerLen * 0.16, radius * 0.25, innerLen * 0.28);
  const cpRaw = Array.isArray(element.props?.cpPointMm) ? element.props.cpPointMm : null;
  let mid = scale(add(innerStart, innerEnd), 0.5);
  if (cpRaw) {
    const alongInner = dot(sub(cpRaw, innerStart), dir);
    if (alongInner > 0 && alongInner < innerLen) {
      const clampedAlong = clampVal(alongInner, bodyMargin, Math.max(bodyMargin, innerLen - bodyMargin));
      mid = add(innerStart, scale(dir, clampedAlong));
    }
  }
  if (isBallOrPlug) {
    const ballR = clampVal(radius * 1.28, radius * 1.12, innerLen * 0.35);
    primitives.push({
      kind: 'sphere',
      name: `${baseName}_BODY_SPHERE`,
      center: mid,
      diameter: ballR * 2,
      material: bodyMat
    });
    const neckEnd1 = sub(mid, scale(dir, ballR * 0.55));
    const neckStart2 = add(mid, scale(dir, ballR * 0.55));
    const n1Len = vecLength(sub(neckEnd1, innerStart));
    const n2Len = vecLength(sub(innerEnd, neckStart2));
    if (n1Len > 6) {
      primitives.push({
        kind: 'snout',
        name: `${baseName}_NECK_1`,
        center: scale(add(innerStart, neckEnd1), 0.5),
        direction: dir,
        radiusBottom: radius * 0.98,
        radiusTop: ballR * 0.86,
        height: n1Len,
        offsetX: 0,
        offsetY: 0,
        material: bodyMat
      });
    }
    if (n2Len > 6) {
      primitives.push({
        kind: 'snout',
        name: `${baseName}_NECK_2`,
        center: scale(add(neckStart2, innerEnd), 0.5),
        direction: dir,
        radiusBottom: ballR * 0.86,
        radiusTop: radius * 0.98,
        height: n2Len,
        offsetX: 0,
        offsetY: 0,
        material: bodyMat
      });
    }
  } else {
    const chestHalf = clampVal(innerLen * 0.16, radius * 0.25, innerLen * 0.28);
    const chestR = radius * 1.26;
    const chestStart = sub(mid, scale(dir, chestHalf));
    const chestEnd = add(mid, scale(dir, chestHalf));
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_BODY_CHEST`,
      center: mid,
      direction: dir,
      radius: chestR,
      length: chestHalf * 2,
      material: bodyMat
    });
    const n1Len = vecLength(sub(chestStart, innerStart));
    const n2Len = vecLength(sub(innerEnd, chestEnd));
    if (n1Len > 6) {
      primitives.push({
        kind: 'snout',
        name: `${baseName}_NECK_1`,
        center: scale(add(innerStart, chestStart), 0.5),
        direction: dir,
        radiusBottom: radius * 0.98,
        radiusTop: chestR,
        height: n1Len,
        offsetX: 0,
        offsetY: 0,
        material: bodyMat
      });
    }
    if (n2Len > 6) {
      primitives.push({
        kind: 'snout',
        name: `${baseName}_NECK_2`,
        center: scale(add(chestEnd, innerEnd), 0.5),
        direction: dir,
        radiusBottom: chestR,
        radiusTop: radius * 0.98,
        height: n2Len,
        offsetX: 0,
        offsetY: 0,
        material: bodyMat
      });
    }
  }

  const authoredStemAxis = resolveExplicitDirection(element.props?.operatorDir, dir);
  const stemAxis = authoredStemAxis || perpendicularUp(dir, modelUp);
  const uAxis = dir;
  const vAxis = normalize(cross(stemAxis, uAxis));

  if (subtype.includes('CHECK')) {
    const capPos = add(mid, scale(stemAxis, radius * 1.25));
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_CHECK_CAP`,
      center: capPos,
      direction: stemAxis,
      radius: radius * 0.65,
      length: radius * 0.5,
      material: bodyMat
    });
    const ptrCenter = add(mid, scale(stemAxis, radius * 1.65));
    primitives.push({
      kind: 'snout',
      name: `${baseName}_CHECK_ARROW`,
      center: ptrCenter,
      direction: dir,
      radiusBottom: radius * 0.36,
      radiusTop: Math.max(radius * 0.04, 0.5),
      height: Math.min(innerLen * 0.45, radius * 1.4),
      offsetX: 0,
      offsetY: 0,
      material: MATERIALS.warning
    });
    return primitives;
  }

  const overallH = positiveOptional(element.props?.valveOverallHeightMm) ?? Math.max(radius * 5.2, 420);
  const topReach = clampVal(overallH - radius * 1.25, radius * 2.6, Math.max(overallH, radius * 5.5));
  const bonnetBase = add(mid, scale(stemAxis, radius * 0.85));
  const bonnetLen = clampVal(topReach * 0.36, radius * 0.9, radius * 2.6);
  const bonnetTop = add(bonnetBase, scale(stemAxis, bonnetLen));

  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_BONNET`,
    center: scale(add(bonnetBase, bonnetTop), 0.5),
    direction: stemAxis,
    radius: radius * 0.56,
    length: bonnetLen,
    material: bodyMat
  });

  const bonnetFlangeT = clampVal(radius * 0.16, 12, 28);
  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_BONNET_FLANGE`,
    center: bonnetTop,
    direction: stemAxis,
    radius: radius * 0.78,
    length: bonnetFlangeT,
    material
  });

  const stemTop = add(mid, scale(stemAxis, topReach));
  const stemDelta = sub(stemTop, bonnetTop);
  const stemLen = vecLength(stemDelta);
  if (stemLen > 10) {
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_STEM`,
      center: scale(add(bonnetTop, stemTop), 0.5),
      direction: stemAxis,
      radius: clampVal(radius * 0.11, 8, 22),
      length: stemLen,
      material: MATERIALS.pipe
    });
  }

  const wheelDia = positiveOptional(element.props?.valveHandwheelDiaMm);
  if ((subtype.includes('BALL') || subtype.includes('PLUG')) && !wheelDia) {
    const leverCenter = add(mid, scale(stemAxis, topReach * 0.9));
    const leverLen = Math.max(radius * 2.6, 220);
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_LEVER`,
      center: add(leverCenter, scale(dir, leverLen * 0.35)),
      direction: dir,
      radius: clampVal(radius * 0.10, 8, 18),
      length: leverLen,
      material: MATERIALS.warning
    });
    return primitives;
  }

  const wheelR = (wheelDia ?? Math.max(radius * 2.6, 220)) / 2;
  const rimTubeR = clampVal(wheelR * 0.09, 9, 18);
  const wheelCenter = add(mid, scale(stemAxis, topReach * 0.9));

  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_HW_HUB`,
    center: wheelCenter,
    direction: stemAxis,
    radius: rimTubeR * 1.9,
    length: rimTubeR * 2.6,
    material: bodyMat
  });
  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_HW_SPOKE_1`,
    center: wheelCenter,
    direction: uAxis,
    radius: rimTubeR * 0.65,
    length: wheelR * 1.92,
    material: bodyMat
  });
  primitives.push({
    kind: 'cylinder',
    name: `${baseName}_HW_SPOKE_2`,
    center: wheelCenter,
    direction: vAxis,
    radius: rimTubeR * 0.65,
    length: wheelR * 1.92,
    material: bodyMat
  });

  const rimSegments = 12;
  const miterExt = rimTubeR * Math.tan(Math.PI / rimSegments);
  for (let i = 0; i < rimSegments; i += 1) {
    const a1 = (2 * Math.PI * i) / rimSegments;
    const a2 = (2 * Math.PI * (i + 1)) / rimSegments;
    const p1 = add(wheelCenter, add(scale(uAxis, wheelR * Math.cos(a1)), scale(vAxis, wheelR * Math.sin(a1))));
    const p2 = add(wheelCenter, add(scale(uAxis, wheelR * Math.cos(a2)), scale(vAxis, wheelR * Math.sin(a2))));
    const chord = sub(p2, p1);
    const chordLen = vecLength(chord);
    if (!(chordLen > 1e-3)) continue;
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_HW_RIM_${String(i + 1).padStart(2, '0')}`,
      center: scale(add(p1, p2), 0.5),
      direction: normalize(chord),
      radius: rimTubeR,
      length: chordLen + miterExt * 2,
      material: bodyMat
    });
  }

  return primitives;
}

function parseBoreScalar(value) {
  const n = Number.parseFloat(String(value ?? '').replace(/[^\d.]+/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function resolveExplicitDirection(rawDir, pipeDir) {
  if (!Array.isArray(rawDir) || rawDir.length < 3) return null;
  const vec = [Number(rawDir[0]), Number(rawDir[1]), Number(rawDir[2])];
  if (!vec.every(Number.isFinite) || vecLength(vec) <= 1e-6) return null;
  const projected = sub(vec, scale(pipeDir, dot(vec, pipeDir)));
  if (vecLength(projected) > 1e-4) return normalize(projected);
  return null;
}

function perpendicularUp(dir, modelUp) {
  const d = normalize(dir);
  const up = normalize(modelUp || [0, 1, 0]);
  const proj = sub(up, scale(d, dot(up, d)));
  if (vecLength(proj) > 0.25) return normalize(proj);
  return orthogonal(d);
}

function buildCircularElbowArcCylinders(ep1, cp, ep2, pipeRadius, material, baseName, segments = 12) {
  const inVec = sub(cp, ep1);
  const outVec = sub(ep2, cp);
  const len1 = vecLength(inVec);
  const len2 = vecLength(outVec);
  if (len1 < 1e-3 || len2 < 1e-3) return [];

  const d1 = normalize(inVec);
  const d2 = normalize(outVec);
  const dotVal = Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]));
  const theta = Math.acos(dotVal);
  if (!(theta > 1e-4 && theta < Math.PI - 1e-3)) return [];

  const tangent = Math.min(len1, len2);
  const tanHalf = Math.tan(theta / 2);
  if (!(tanHalf > 1e-6)) return [];
  const arcRadius = tangent / tanHalf;

  const perpRaw = sub(d2, scale(d1, dotVal));
  if (vecLength(perpRaw) < 1e-6) return [];
  const toCenter = normalize(perpRaw);
  const arcCenter = add(ep1, scale(toCenter, arcRadius));
  const v0 = sub(ep1, arcCenter);

  const pts = [];
  for (let i = 0; i <= segments; i += 1) {
    const phi = (theta * i) / segments;
    const p = add(
      arcCenter,
      add(scale(v0, Math.cos(phi)), scale(d1, arcRadius * Math.sin(phi)))
    );
    pts.push(p);
  }

  const deltaAngle = theta / segments;
  const miterExtend = pipeRadius * Math.tan(deltaAngle / 2);
  const primitives = [];

  for (let i = 0; i < segments; i += 1) {
    const pStart = pts[i];
    const pEnd = pts[i + 1];
    const chord = sub(pEnd, pStart);
    const chordLen = vecLength(chord);
    if (!(chordLen > 1e-6)) continue;
    const chordDir = normalize(chord);
    const extStart = i === 0 ? 0 : miterExtend;
    const extEnd = i === segments - 1 ? 0 : miterExtend;
    const segStart = sub(pStart, scale(chordDir, extStart));
    const segEnd = add(pEnd, scale(chordDir, extEnd));
    const segLen = chordLen + extStart + extEnd;
    primitives.push({
      kind: 'cylinder',
      name: `${baseName}_ELBOW_SEG_${String(i + 1).padStart(2, '0')}`,
      center: scale(add(segStart, segEnd), 0.5),
      direction: chordDir,
      radius: pipeRadius,
      length: segLen,
      material
    });
  }

  return primitives;
}
