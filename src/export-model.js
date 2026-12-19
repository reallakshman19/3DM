import { parseIsonoteExpectedRecords } from './parser.js';
import { modelUpVector } from './model-up-axis.js';
import { buildUxmlIsonoteMap } from './uxml-parser.js';
import { buildIsonoteSignageGeometry } from './rvm-vector-text.js';
import {
  SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA,
  buildSupportMarkerRvmNode
} from './support-marker-primitive-policy.js';

const MATERIALS = {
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

const UXML_RVM_MATERIAL_COLORS = Object.freeze({
  6: '#67d4ef',
  7: '#21d4c4',
  11: '#f8c34a',
  12: '#f0f4f8',
  17: '#18d5c0',
  19: '#f2a93b',
  22: '#f05ab9',
  27: '#8fb2d8',
  29: '#111827',
  31: '#d273ff'
});

/**
 * Builds a renderer-neutral export tree from parsed InputXML.
 * Parameters: parsed model from parseInputXml and explicit converter options.
 * Output: named hierarchy with RVM primitive records and ATT-ready attributes.
 * Fallback: missing dimensions use conservative visible defaults instead of silently omitting components.
 */
export function buildRvmExportModel(model, options) {
  const opts = options || {};
  const isUxml = model?.sourceKind === 'UXML';
  const supportScale = normalizeSupportScale(opts.supportScale);
  const normalizedOpts = { ...opts, supportScale };
  const elementByNode = buildElementIndex(model);
  const components = model.elements.map((element) => createComponentNode(element, elementByNode, model));
  const supports = createSupportNodes(model, normalizedOpts, elementByNode);
  const annotations = createAnnotationNodes(model, normalizedOpts, elementByNode);
  const root = {
    name: 'INPUTXML_RVM_ROOT',
    material: MATERIALS.pipe,
    attributes: {
      TYPE: 'MODEL_ROOT',
      SOURCE: model.sourceKind || 'InputXML',
      EXPORT_FORMAT: 'RVM_ATT',
      TARGET_VIEWER: 'Navisworks',
      SUPPORT_MODE: opts.supportMode || 'compare'
    },
    primitives: [],
    children: [
      {
        name: 'PLANT_GEOMETRY',
        material: MATERIALS.pipe,
        attributes: { TYPE: 'GROUP', ROLE: 'PLANT_GEOMETRY' },
        primitives: [],
        children: components
      },
      {
        name: 'SUPPORTS_RESTRAINTS',
        material: MATERIALS.warning,
        attributes: { TYPE: 'GROUP', ROLE: 'SUPPORTS_RESTRAINTS' },
        primitives: [],
        children: supports
      },
      {
        name: 'ANNOTATIONS',
        material: MATERIALS.warning,
        attributes: { TYPE: 'GROUP', ROLE: 'ANNOTATIONS' },
        primitives: [],
        children: annotations
      }
    ]
  };

  return {
    root,
    ...(isUxml ? { rvmMaterialColors: UXML_RVM_MATERIAL_COLORS } : {}),
    audit: {
      componentCount: components.length,
      supportCount: supports.length,
      annotationCount: annotations.length,
      isonoteBoardCount: annotations.filter((node) => node?.attributes?.TYPE === 'ISONOTE_NAME_PLATE').length,
      primitiveCount: countPrimitives(root),
      targetViewer: 'Navisworks',
      supportScale,
      overlayIsonote: isUxml
        ? (opts.overlayIsonote === true || (opts.overlayIsonote === undefined && Boolean(String(opts.isonoteText || '').trim())))
        : Boolean(opts.isonoteBoards !== false),
      supportMode: isUxml ? 'uxml-actual' : (opts.supportMode || 'compare'),
      supportMarkerPolicy: model.sourceKind === 'stagedJson' ? SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA : '',
      ...(isUxml && model.uxmlAudit ? { uxml: model.uxmlAudit } : {})
    }
  };
}

function createAnnotationNodes(model, options, elementByNode) {
  const nodes = [];
  const isUxml = model?.sourceKind === 'UXML';
  if (options.nodeLabels !== false) {
    for (const node of model.nodes.values()) {
      const point = pointFromNode(node);
      const od = localOd(elementByNode, node.id);
      const labelText = isUxml && node.displayNodeLabel ? String(node.displayNodeLabel) : `N${node.id}`;
      nodes.push({
        name: safeName(`NODE_LABEL_${node.id}`),
        material: MATERIALS.warning,
        attributes: {
          TYPE: 'NODE',
          NODE: node.id,
          LABEL: labelText,
          SOURCE: isUxml ? 'UXML' : 'InputXML',
          ...(isUxml && node.sourceAnchorId ? { SOURCE_ANCHOR_ID: node.sourceAnchorId } : {}),
          X: node.x,
          Y: node.y,
          Z: node.z
        },
        primitives: [{
          kind: 'sphere',
          name: safeName(`NODE_MARKER_${node.id}`),
          center: point,
          diameter: Math.max(od * 0.22, 20),
          material: MATERIALS.warning
        }],
        children: []
      });
    }
  }

  const customText = String(options.isonoteText || '').trim();
  const shouldEmitIsonotes = isUxml
    ? ((options.overlayIsonote === true || (options.overlayIsonote === undefined && Boolean(customText))) && options.isonoteBoards !== false)
    : options.isonoteBoards !== false;

  if (shouldEmitIsonotes) {
    const sScale = normalizeSupportScale(options.supportScale);
    const modelUp = modelUpVector(model);
    const restraintByNode = buildRestraintHostIndex(model);
    const sourceEntries = isUxml
      ? [...buildUxmlIsonoteMap(model, customText).entries()]
      : [...(model.isonoteMap?.entries?.() || [])].map(([nodeId, note]) => [
        nodeId,
        { nodeId, text: String(note || ''), supportTag: '', displayNodeLabel: `N${nodeId}`, source: 'ISONOTE SIDELOAD' }
      ]);

    for (const [nodeId, entry] of sourceEntries) {
      const node = nodePosition(model, nodeId);
      if (!node) continue;
      const point = pointFromNode(node);
      const host = restraintByNode.get(String(nodeId ?? '').trim())
        || restraintByNode.get(String(Number(nodeId)))
        || null;
      const tangent = normalize(host?.hostTangent || localTangent(elementByNode, nodeId));
      const od = positiveOptional(host?.hostOdMm) ?? localOd(elementByNode, nodeId);
      const noteText = entry.text || '';
      const signage = buildIsonoteSignageGeometry({
        anchorPoint: point,
        tangent,
        od,
        supportScale: isUxml ? sScale : 1,
        rawText: noteText,
        supportTag: entry.supportTag || '',
        nodeKey: nodeId,
        modelUp,
        isUxml,
        boxMaterial: MATERIALS.warning,
        textMaterial: 29,
        includeStem: isUxml || options.overlayIsonote === true
      });
      const textChild = signage.strokePrimitives.length
        ? [{
            name: safeName(`ISONOTE_TEXT_NODE_${nodeId}`),
            material: 29,
            attributes: {
              TYPE: 'ISONOTE_TEXT',
              NODE: /^\d+$/.test(String(nodeId ?? '').trim()) ? String(Number(nodeId)) : String(nodeId ?? ''),
              BOARD_TEXT: noteText,
              SOURCE: isUxml ? 'UXML_ISONOTE_TEXT' : 'ISONOTE_TEXT'
            },
            primitives: signage.strokePrimitives,
            children: []
          }]
        : [];

      const normalizedNodeAttr = /^\d+$/.test(String(nodeId ?? '').trim()) ? String(Number(nodeId)) : String(nodeId ?? '');
      nodes.push({
        name: safeName(`ISONOTE_BOARD_NODE_${nodeId}`),
        material: MATERIALS.warning,
        position: signage.boardPos,
        attributes: {
          TYPE: 'ISONOTE_NAME_PLATE',
          NODE: normalizedNodeAttr,
          SOURCE: isUxml ? (entry.source || 'UXML_ISONOTE_OVERLAY') : 'ISONOTE SIDELOAD',
          SOURCE_NOTE_NAME: entry.supportTag || noteText,
          BOARD_TEXT: noteText,
          ...(isUxml ? {
            DISPLAY_NODE_LABEL: entry.displayNodeLabel || String(nodeId),
            SUPPORT_TAG: entry.supportTag || 'N/A',
            PHYSICAL_SUPPORT_ID: entry.physicalSupportId || 'N/A',
            SUPPORT_SCALE: String(sScale)
          } : {})
        },
        primitives: signage.plaquePrimitives,
        children: textChild
      });
    }
  }

  return nodes;
}

function createComponentNode(element, elementByNode, model) {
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

function createUxmlComponentNode(element, elementByNode, model) {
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

function clampVal(value, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, value));
}

function normalizeSupportScale(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? clampVal(parsed, 0.1, 10) : 1;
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

function positiveOptional(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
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

function startBendTrim(element, elementByNode, pipeRadius) {
  const connected = elementByNode.get(String(Number(element.fromNode))) || [];
  const previousBend = connected.find((candidate) => candidate !== element && candidate.toNode === String(Number(element.fromNode)) && isBendElement(candidate));
  return previousBend ? bendCenterlineRadius(previousBend, pipeRadius) : 0;
}

function isBendElement(element) {
  return element.type.includes('BEND') || Boolean(element.props.bendRadius);
}

function bendSegmentPrimitives(element, elementByNode, pipeRadius) {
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

function bendCenterlineRadius(element, pipeRadius) {
  const explicit = Number(element.props.bendRadius);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return pipeRadius * 2 * 1.5;
}

function quadraticPoint(start, control, end, t) {
  const inv = 1 - t;
  return add(add(scale(start, inv * inv), scale(control, 2 * inv * t)), scale(end, t * t));
}

function componentAttributes(element) {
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

function createSupportNodes(model, options, elementByNode) {
  const sScale = normalizeSupportScale(options?.supportScale);
  if (model?.sourceKind === 'stagedJson' && Array.isArray(model.supports)) {
    return model.supports.map((support, index) => buildSupportMarkerRvmNode(support, {
      material: supportMaterial(support.supportFamily),
      index,
      supportScale: sScale
    }));
  }
  const records = collectSupportRecords(model, options);
  return records.flatMap((record, index) => {
    const pos = nodePosition(model, record.node);
    if (!pos) return [];
    const primitives = supportPrimitives(model, record, elementByNode, { ...options, supportScale: sScale });
    if (!primitives.length) return [];
    const sourceSeg = record.source || 'InputXML';
    const nodeSeg = record.node || 'NO_NODE';
    const familySeg = record.family || 'UNKNOWN';
    const name = `SUPPORT_MARKER/${sourceSeg}/${nodeSeg}/${familySeg}/${index + 1}`;
    return [{
      name,
      material: supportMaterial(record.family),
      attributes: supportAttributes(record, name, sScale),
      primitives,
      children: []
    }];
  });
}

function collectSupportRecords(model, options) {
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

function supportPrimitives(model, record, elementByNode, options = {}) {
  const node = nodePosition(model, record.node);
  if (!node) return [];
  const sScale = normalizeSupportScale(options.supportScale);
  const modelUp = options.modelUp || modelUpVector(model);
  const isUxmlRecord = record.source === 'UXML' || model?.sourceKind === 'UXML';
  const upDir = isUxmlRecord ? [0, 0, 1] : modelUp;
  const point = pointFromNode(node);
  const tangent = normalize(record.hostTangent || localTangent(elementByNode, record.node));
  const od = positiveOptional(record.hostOdMm) ?? localOd(elementByNode, record.node);
  const contactRadius = od / 2;
  const visualLane = od * 2 / 3;
  const useSnoutHead = isUxmlRecord;
  const axialLaneDir = Math.abs(dot(upDir, tangent)) < 0.85 ? scale(upDir, -1) : orthogonal(tangent);
  const gap = Number.isFinite(record.gapMm) ? (isUxmlRecord ? record.gapMm : record.gapMm * 10) : 0;
  const symbolLength = Math.max(od * 1.2, 80) * sScale;
  const arrowRadius = Math.max(od * 0.08, 8) * sScale;
  const material = supportMaterial(record.family);
  const prefix = safeName(`${record.sourceClass}_${record.node}_${record.family}`);

  if (record.notUnderstood || record.family === 'UNKNOWN_RESTRAINT') {
    return [boxPrimitive(`${prefix}_NOT_UNDERSTOOD_BOX`, add(point, scale(upDir, Math.max(od, 100) * sScale)), [od * 0.5 * sScale, od * 0.5 * sScale, od * 0.5 * sScale], MATERIALS.warning)];
  }

  if (record.family === 'REST') {
    const restDir = (Array.isArray(record.heldDirections) && record.heldDirections.length)
      ? normalize(record.heldDirections[0])
      : upDir;
    if (record.unilateral === false && !record.userOverridden) {
      const topTip = add(point, scale(restDir, contactRadius + gap));
      const bottomTip = add(point, scale(restDir, -contactRadius - gap));
      return arrowTowardTip(`${prefix}_DOWN`, topTip, scale(restDir, -1), symbolLength, arrowRadius, material, useSnoutHead)
        .concat(arrowTowardTip(`${prefix}_UP`, bottomTip, restDir, symbolLength, arrowRadius, material, useSnoutHead));
    }
    const tip = add(point, scale(restDir, -contactRadius - gap));
    return arrowTowardTip(`${prefix}_PLUS_Y`, tip, restDir, symbolLength, arrowRadius, material, useSnoutHead);
  }

  if (record.family === 'HOLDDOWN') {
    const topTip = add(point, scale(upDir, contactRadius + gap));
    const bottomTip = add(point, scale(upDir, -contactRadius - gap));
    return arrowTowardTip(`${prefix}_DOWN`, topTip, scale(upDir, -1), symbolLength, arrowRadius, material, useSnoutHead)
      .concat(arrowTowardTip(`${prefix}_UP`, bottomTip, upDir, symbolLength, arrowRadius, material, useSnoutHead));
  }

  if (record.family === 'GUIDE') {
    if (Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden) {
      return record.heldDirections.flatMap((rawDir, idx) => {
        const dir = normalize(rawDir);
        const plusTip = add(point, scale(dir, contactRadius + gap));
        const minusTip = add(point, scale(dir, -contactRadius - gap));
        return arrowTowardTip(`${prefix}_PLUS_${idx + 1}`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, useSnoutHead)
          .concat(arrowTowardTip(`${prefix}_MINUS_${idx + 1}`, minusTip, dir, symbolLength, arrowRadius, material, useSnoutHead));
      });
    }
    return guideAxesForTangent(tangent, modelUp).flatMap((axis) => {
      const dir = axisVector(`+${axis}`);
      const plusTip = add(point, scale(dir, contactRadius + gap));
      const minusTip = add(point, scale(dir, -contactRadius - gap));
      return arrowTowardTip(`${prefix}_PLUS_${axis}`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, useSnoutHead)
        .concat(arrowTowardTip(`${prefix}_MINUS_${axis}`, minusTip, dir, symbolLength, arrowRadius, material, useSnoutHead));
    });
  }

  if (record.family === 'LINE_STOP' || record.family === 'LIMIT' || record.family === 'ANCHOR') {
    const axDir = (record.family !== 'ANCHOR' && Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden)
      ? normalize(record.heldDirections[0])
      : tangent;
    const useDiag = record.family === 'ANCHOR' && isUxmlRecord;
    const anchorDiag = useDiag ? diagonalLanePerpToTangent(tangent, upDir) : axialLaneDir;
    const lane = scale(anchorDiag, useDiag ? (contactRadius + arrowRadius * 1.8) : visualLane);
    const center = add(point, lane);
    const separation = gap > 0 ? gap : 0;
    const tipA = add(center, scale(axDir, separation / 2));
    const tipB = add(center, scale(axDir, -separation / 2));
    const axial = arrowTowardTip(`${prefix}_AXIAL_A`, tipA, scale(axDir, -1), symbolLength, arrowRadius, material, useSnoutHead)
      .concat(arrowTowardTip(`${prefix}_AXIAL_B`, tipB, axDir, symbolLength, arrowRadius, material, useSnoutHead));
    if (useDiag) {
      const lateral = allLateralAxesForTangent(tangent).flatMap((axis) => {
        const dir = axisVector(`+${axis}`);
        const plusTip = add(point, scale(dir, contactRadius + gap));
        const minusTip = add(point, scale(dir, -contactRadius - gap));
        return arrowTowardTip(`${prefix}_ANCHOR_PLUS_${axis}`, plusTip, scale(dir, -1), symbolLength * 0.85, arrowRadius, material, useSnoutHead)
          .concat(arrowTowardTip(`${prefix}_ANCHOR_MINUS_${axis}`, minusTip, dir, symbolLength * 0.85, arrowRadius, material, useSnoutHead));
      });
      return axial.concat(lateral);
    }
    return axial;
  }

  if (record.family === 'AXIS_RESTRAINT') {
    if (Array.isArray(record.heldDirections) && record.heldDirections.length && !record.userOverridden) {
      const dir = normalize(record.heldDirections[0]);
      const parallel = Math.abs(dot(dir, tangent)) > 0.85;
      const lane = parallel ? scale(axialLaneDir, visualLane) : [0, 0, 0];
      const radialDist = parallel ? (gap > 0 ? gap / 2 : 0) : (contactRadius + gap);
      if (record.unilateral === false) {
        const plusTip = add(add(point, lane), scale(dir, radialDist));
        const minusTip = add(add(point, lane), scale(dir, -radialDist));
        return arrowTowardTip(`${prefix}_${record.axis || 'AXIS'}_POS`, plusTip, scale(dir, -1), symbolLength, arrowRadius, material, useSnoutHead)
          .concat(arrowTowardTip(`${prefix}_${record.axis || 'AXIS'}_NEG`, minusTip, dir, symbolLength, arrowRadius, material, useSnoutHead));
      }
      const pushTip = add(add(point, lane), scale(dir, -radialDist));
      return arrowTowardTip(`${prefix}_${record.axis || 'AXIS'}`, pushTip, dir, symbolLength, arrowRadius, material, useSnoutHead);
    }
    const dir = axisVector(record.axis || '+X');
    const parallel = Math.abs(dot(dir, tangent)) > 0.85;
    const lane = parallel ? scale(axialLaneDir, visualLane) : [0, 0, 0];
    const tip = add(add(point, lane), scale(dir, contactRadius + gap));
    return arrowTowardTip(`${prefix}_${record.axis || 'AXIS'}`, tip, scale(dir, -1), symbolLength, arrowRadius, material, useSnoutHead);
  }

  if (record.family === 'AXIS_RESTRAINT_UNRESOLVED') {
    return [boxPrimitive(`${prefix}_WARNING_BOX`, add(point, scale(upDir, Math.max(od, 100) * sScale)), [od * 0.5 * sScale, od * 0.5 * sScale, od * 0.5 * sScale], MATERIALS.warning)];
  }

  if (record.family === 'SPRING_WARNING' || record.family === 'SPRING') {
    return springWarningPrimitives(prefix, point, upDir, contactRadius, gap, symbolLength, tangent, od, material, sScale, isUxmlRecord);
  }

  return [boxPrimitive(`${prefix}_UNMAPPED_BOX`, add(point, scale(upDir, od * sScale)), [od * 0.45 * sScale, od * 0.45 * sScale, od * 0.45 * sScale], MATERIALS.warning)];
}

function supportAttributes(record, exportName, supportScale = 1) {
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

function arrowTowardTip(name, tip, directionTowardTip, length, radius, material, useSnoutHead = false) {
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
      center: stemCenter,
      direction: dir,
      radius: stemRadius,
      length: stemLength,
      material
    },
    headPrimitive
  ];
}

function boxPrimitive(name, center, lengths, material) {
  return {
    kind: 'box',
    name,
    center,
    direction: [0, 0, 1],
    lengths,
    material
  };
}

function springWarningPrimitives(prefix, point, upDir, contactRadius, gap, symbolLength, tangent, od, material, sScale = 1, isUxml = false) {
  const count = 5;
  const spacing = Math.max(od * 0.18, 18) * sScale;
  const radius = Math.max(od * 0.065, 6.5) * sScale;
  if (isUxml) {
    const isVertical = Math.abs(dot(upDir, tangent)) > 0.85;
    const stackLen = Math.max((count - 1) * spacing, od * 0.65 * sScale);
    const barLen = Math.max(od * 0.65, 52) * sScale;
    const lateralOut = isVertical ? orthogonal(tangent) : [0, 0, 0];
    const center = isVertical
      ? add(point, scale(lateralOut, contactRadius + gap + Math.max(od * 0.45 * sScale, 42)))
      : add(point, scale(upDir, -contactRadius - gap - symbolLength * 0.65));
    const coilDir = isVertical ? normalize(cross(upDir, lateralOut)) : orthogonal(tangent);
    const primitives = [];
    for (let index = 0; index < count; index += 1) {
      const offset = (index - (count - 1) / 2) * spacing;
      primitives.push({
        kind: 'cylinder',
        name: `${prefix}_SPRING_${index + 1}`,
        center: add(center, scale(upDir, offset)),
        direction: coilDir,
        radius,
        length: barLen,
        material
      });
    }
    primitives.push({
      kind: 'cylinder',
      name: `${prefix}_SPRING_ROD`,
      center,
      direction: upDir,
      radius: radius * 0.55,
      length: stackLen + radius * 4,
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
  const length = Math.max(od * 0.55, 45) * sScale;
  const lateral = orthogonal(tangent);
  const primitives = [];
  for (let index = 0; index < count; index += 1) {
    const offset = (index - (count - 1) / 2) * spacing;
    primitives.push({
      kind: 'cylinder',
      name: `${prefix}_SPRING_${index + 1}`,
      center: add(center, scale(tangent, offset)),
      direction: lateral,
      radius: Math.max(od * 0.06, 6) * sScale,
      length,
      material
    });
  }
  return primitives;
}

function buildElementIndex(model) {
  const index = new Map();
  for (const element of model.elements) {
    for (const node of [element.fromNode, element.toNode]) {
      if (!index.has(node)) index.set(node, []);
      index.get(node).push(element);
    }
  }
  return index;
}

function buildRestraintHostIndex(model) {
  const index = new Map();
  for (const r of model?.restraints || []) {
    const key = String(r?.node ?? '').trim();
    if (!key || index.has(key)) continue;
    index.set(key, r);
  }
  return index;
}

function nodePosition(model, nodeId) {
  const raw = String(nodeId ?? '').trim();
  return model.nodes.get(raw) || model.nodes.get(String(Number(nodeId))) || null;
}

function localTangent(elementByNode, nodeId) {
  const elements = elementByNode.get(String(nodeId ?? '').trim()) || elementByNode.get(String(Number(nodeId))) || [];
  if (!elements.length) return [1, 0, 0];
  const element = elements[0];
  const tangent = [element.dx, element.dy, element.dz];
  return vecLength(tangent) > 1e-8 ? tangent : [1, 0, 0];
}

function localOd(elementByNode, nodeId) {
  const elements = elementByNode.get(String(Number(nodeId))) || [];
  if (!elements.length) return 100;
  return positiveNumber(elements[0].props.odMm ?? elements[0].props.bore, 100);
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

function componentMaterial(element) {
  if (String(element.type || '').toUpperCase().includes('BEND') || String(element.rawType || '').toUpperCase() === 'ELBOW') return MATERIALS.bend;
  if (isRigidElement(element)) return MATERIALS.rigid;
  return MATERIALS.pipe;
}

function supportMaterial(family) {
  if (family === 'REST') return MATERIALS.rest;
  if (family === 'GUIDE') return MATERIALS.guide;
  if (family === 'LINE_STOP' || family === 'LINESTOP' || family === 'LIMIT' || family === 'ANCHOR' || family === 'AXIS_RESTRAINT') return MATERIALS.lineStop;
  if (family === 'HOLDDOWN') return MATERIALS.holddown;
  if (family === 'SPRING_WARNING' || family === 'SPRING') return MATERIALS.spring;
  return MATERIALS.warning;
}

function isRigidElement(element) {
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

function pointFromNode(node) {
  return [Number(node.x) || 0, Number(node.y) || 0, Number(node.z) || 0];
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function safeName(value) {
  const clean = String(value || 'UNNAMED').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'UNNAMED';
}

function countPrimitives(node) {
  const own = Array.isArray(node.primitives) ? node.primitives.length : 0;
  return own + (node.children || []).reduce((sum, child) => sum + countPrimitives(child), 0);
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
