import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { exportThreeSceneToGlbBuffer } from './glb-scene-exporter.js';
import { parseMarkupSource } from './source-parser.js';
import { createSupportSceneSymbols } from './support-scene-symbols.js';
import { buildLinearVisualPrimitivePlan, getValveFlangeVisualSpec } from './valve-flange-visual-catalog.js';
import {
  COLORS,
  mat,
  vectorFrom,
  cylinderBetween,
  createTextPlane,
  createNodeLabel,
  orthogonal
} from './geometry.js';
import {
  SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA,
  buildSupportMarkerGlbObject
} from './support-marker-primitive-policy.js';

const SCALE = 0.01;
const pipeMat = mat(COLORS.pipe, { roughness: 0.66, metalness: 0.08 });
const rigidMat = mat(COLORS.rigid, { roughness: 0.58, metalness: 0.14 });
const valveMat = mat(COLORS.valve, { roughness: 0.54, metalness: 0.12, emissive: 0x12091f, emissiveIntensity: 0.08 });
const flangeMat = mat(COLORS.rigid, { roughness: 0.52, metalness: 0.18, emissive: 0x101a2c, emissiveIntensity: 0.05 });
const boltMat = mat(0xd9e7f3, { roughness: 0.5, metalness: 0.22 });
const seamMat = mat(0x1b2328, { roughness: 0.72, metalness: 0.05, emissive: 0x050607, emissiveIntensity: 0.1 });
const bendMat = mat(COLORS.bend, { roughness: 0.6, metalness: 0.1, emissive: 0x032533, emissiveIntensity: 0.1 });

export async function convertInputXmlToGlb(sourceText, options = {}) {
  const model = parseMarkupSource(sourceText, options);
  const sourceKind = model.sourceKind || 'InputXML';
  const scene = new THREE.Scene();
  scene.name = `${sourceKind}_GLTF_SCENE`;
  scene.userData = {
    app: 'inputxml-glb-standalone',
    converterVersion: '1.1.1-uxml-route-aware-topology',
    sourceKind,
    sourceMode: options.supportMode || 'compare',
    generatedAt: new Date().toISOString()
  };

  const root = new THREE.Group();
  root.name = `${sourceKind}_GLB_ROOT`;
  scene.add(root);

  const nodesGroup = new THREE.Group(); nodesGroup.name = 'nodes';
  const pipesGroup = new THREE.Group(); pipesGroup.name = 'plant.geometry';
  const supportGroup = new THREE.Group(); supportGroup.name = 'supports.restraints';
  const annGroup = new THREE.Group(); annGroup.name = 'annotations';
  root.add(pipesGroup, supportGroup, annGroup, nodesGroup);

  const elementByNode = buildElementIndex(model);
  const audit = {
    sourceKind,
    sourceSchemaVersion: model.sourceSchemaVersion || '',
    componentCount: model.elements.length,
    nodeCount: model.nodes.size,
    inputXmlRestraints: model.restraints.length,
    actualRestraints: model.restraints.length,
    isonoteRecords: 0,
    supportSymbols: [],
    componentMetadataUpdated: model.elements.length,
    diagnostics: model.diagnostics || [],
    options: { ...options }
  };

  const renderOptions = { ...options, sourceKind };
  for (const element of model.elements) {
    createElementGeometry(element, pipesGroup, renderOptions, elementByNode);
  }

  if (options.nodeLabels !== false) {
    for (const node of model.nodes.values()) {
      const p = vectorFrom(node, SCALE);
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 10), mat(COLORS.node, { emissive: 0x0a3c66, emissiveIntensity: 0.18 }));
      sphere.name = `NODE_MARKER_${node.id}`;
      sphere.position.copy(p);
      sphere.userData = { TYPE: 'NODE', NODE: node.id, LABEL: `N${node.id}`, SOURCE: sourceKind, X: node.x, Y: node.y, Z: node.z };
      const label = createNodeLabel(`N${node.id}`, p.clone().add(new THREE.Vector3(0.35, 0.5, 0.32)), 0.7);
      label.lookAt(new THREE.Vector3(0, 0, 0));
      label.material.depthTest = false;
      label.renderOrder = 15;
      label.userData = { TYPE: 'NODE', NODE: node.id, LABEL: `N${node.id}`, SOURCE: sourceKind, X: node.x, Y: node.y, Z: node.z };
      nodesGroup.add(sphere, label);
    }
  }

  if (options.isonoteBoards !== false) {
    createIsonoteBoards(model, annGroup, elementByNode);
  }

  if (sourceKind === 'stagedJson' && Array.isArray(model.supports)) {
    supportGroup.name = 'supports.markers';
    audit.supportMarkerPolicy = SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA;
    audit.supportMarkerSource = 'contract.supports';
    for (const support of model.supports) {
      const marker = buildSupportMarkerGlbObject(support, { sceneScale: SCALE });
      supportGroup.add(marker);
      audit.supportSymbols.push(marker.userData);
    }
  } else {
    const symbols = createSupportSceneSymbols(model, options);
    audit.isonoteRecords = symbols.filter((symbol) => symbol.userData.sourceClass === 'expected').length;
    for (const symbol of symbols) {
      supportGroup.add(symbol);
      audit.supportSymbols.push(symbol.userData);
    }
  }

  frameScene(scene);
  const glb = await exportSceneToGlb(scene);
  return { scene, glb, audit, model };
}

function createElementGeometry(element, group, options, elementByNode) {
  const fullA = vectorFrom(element.from, SCALE);
  const fullB = vectorFrom(element.to, SCALE);
  const od = numberValue(element.props.bore, 100) * SCALE;
  const radius = Math.max(0.04, (od / 2));
  const { a, b } = trimmedElementEndpoints(element, elementByNode, radius, fullA, fullB);
  const isRigid = element.rawType && element.rawType !== 'PIPE' && element.rawType !== 'BEND';
  const visualSpec = options.sourceKind === 'stagedJson' ? null : getValveFlangeVisualSpec(element);
  const baseUserData = buildComponentUserData(element);

  if (visualSpec) {
    const catalogVisual = createCatalogLinearComponentVisual(element, visualSpec, a, b, radius, baseUserData, options);
    if (catalogVisual) {
      group.add(catalogVisual);
      return;
    }
  }

  const isValve = visualSpec?.componentClass === 'VALVE' || (isRigid && /VALVE/i.test(element.rawType || element.props.rigidType || ''));
  const isFlange = visualSpec?.componentClass === 'FLANGE' || (isRigid && /FLANGE/i.test(element.rawType || element.props.rigidType || ''));
  const material = isValve ? valveMat : isFlange ? flangeMat : isRigid ? rigidMat : element.type === 'BEND' ? bendMat : pipeMat;
  const cyl = cylinderBetween(a, b, radius, material, options.compactMode === false ? 24 : 14, element.id);
  cyl.userData = baseUserData;
  group.add(cyl);

  if (isRigid) {
    const dir = b.clone().sub(a).normalize();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const collar1 = cylinderBetween(mid.clone().sub(dir.clone().multiplyScalar(0.18)), mid.clone().add(dir.clone().multiplyScalar(0.18)), radius * 1.35, rigidMat, 18, `${element.id}_RIGID_MARKER`);
    collar1.userData = { ...baseUserData, meshRole: 'RIGID_MARKER' };
    group.add(collar1);
  }

  if (isBendElement(element)) {
    const bend = createBendGeometry(element, elementByNode, radius, baseUserData, options);
    if (bend) group.add(bend);
  }
}

function trimmedElementEndpoints(element, elementByNode, pipeRadius, fullA, fullB) {
  const direction = fullB.clone().sub(fullA);
  const length = direction.length();
  if (length < 1e-8) return { a: fullA, b: fullB };
  const dir = direction.normalize();
  const startTrim = startBendTrim(element, elementByNode, pipeRadius);
  const endTrim = isBendElement(element) ? bendCenterlineRadius(element, pipeRadius) : 0;
  const limit = length * 0.42;
  const a = fullA.clone().add(dir.clone().multiplyScalar(Math.min(startTrim, limit)));
  const b = fullB.clone().sub(dir.clone().multiplyScalar(Math.min(endTrim, limit)));
  if (a.distanceTo(b) < Math.max(pipeRadius, 0.001)) return { a: fullA, b: fullB };
  return { a, b };
}

function startBendTrim(element, elementByNode, pipeRadius) {
  const connected = sameRouteElementsAtNode(elementByNode, element.fromNode, element);
  const previousBend = connected
    .filter((candidate) => candidate !== element && candidate.toNode === String(Number(element.fromNode)) && isBendElement(candidate))
    .sort((a, b) => topologyOrder(b) - topologyOrder(a))[0];
  return previousBend ? bendCenterlineRadius(previousBend, pipeRadius) : 0;
}

function isBendElement(element) {
  return element.type.includes('BEND') || Boolean(element.props.bendRadius);
}

function createBendGeometry(element, elementByNode, pipeRadius, userData, options) {
  const corner = vectorFrom(element.to, SCALE);
  const incoming = new THREE.Vector3(element.dx, element.dy, element.dz);
  if (incoming.lengthSq() < 1e-8) return null;
  const outgoing = connectedDirectionAtNode(elementByNode, element.toNode, element);
  if (!outgoing || outgoing.lengthSq() < 1e-8) return null;

  const inDir = incoming.normalize();
  const outDir = outgoing.normalize();
  const bendRadius = bendCenterlineRadius(element, pipeRadius);
  const start = corner.clone().sub(inDir.clone().multiplyScalar(bendRadius));
  const end = corner.clone().add(outDir.clone().multiplyScalar(bendRadius));
  const curve = new THREE.QuadraticBezierCurve3(start, corner, end);
  const segments = options.compactMode === false ? 36 : 22;
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, pipeRadius * 1.02, options.compactMode === false ? 18 : 12, false), bendMat);
  tube.name = `${element.id}_BEND_ELBOW_R${Math.round(bendRadius / SCALE)}`;
  tube.userData = {
    ...userData,
    meshRole: 'BEND_ELBOW',
    bendVisualBasis: element.props.bendRadius ? 'SOURCE RADIUS' : 'ASSUMED_1_5D',
    bendCenterlineRadius: bendRadius / SCALE
  };
  return tube;
}

function createCatalogLinearComponentVisual(element, spec, a, b, pipeRadius, baseUserData, options = {}) {
  const axis = b.clone().sub(a);
  const length = axis.length();
  if (length < 1e-8) return null;
  const dir = axis.normalize();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const up = orthogonal(dir);
  const side = new THREE.Vector3().crossVectors(dir, up).normalize();
  const primitives = buildLinearVisualPrimitivePlan(spec, { length, pipeRadius });
  const material = spec.componentClass === 'VALVE' ? valveMat : flangeMat;
  const group = new THREE.Group();
  group.name = `${element.id}_${spec.visualKey}`;
  group.userData = catalogVisualUserData(baseUserData, spec, 'CATALOG_VISUAL_GROUP');

  const add = (object, role, extra = {}) => {
    object.userData = catalogVisualUserData(baseUserData, spec, role, extra);
    group.add(object);
    return object;
  };
  const pointAt = (offset) => mid.clone().add(dir.clone().multiplyScalar(offset || 0));
  const pointForPrimitive = (primitive) => pointAt(primitiveCenterOffset(primitive));
  const lengthForPrimitive = (primitive) => primitiveLocalLength(primitive);
  const spanUserData = (primitive, extra = {}) => ({
    ...primitive,
    renderedLocalAxisStart: primitiveLocalStart(primitive),
    renderedLocalAxisEnd: primitiveLocalEnd(primitive),
    renderedAxisLength: lengthForPrimitive(primitive),
    ...extra
  });

  for (const primitive of primitives) {
    if (primitive.hiddenBoreFill) continue;
    if (primitive.kind === 'seam-ring') {
      add(
        cylinderAlongAxis(
          pointForPrimitive(primitive),
          dir,
          lengthForPrimitive(primitive),
          Math.max(primitive.radius || pipeRadius * 1.08, pipeRadius * 1.04),
          seamMat,
          24,
          `${element.id}_${primitive.role}`
        ),
        primitive.role,
        spanUserData(primitive, { geometryKind: 'SEAM_RING' })
      );
      continue;
    }
    if (primitive.kind === 'disc') {
      if (isTaperedLinearPrimitive(primitive)) {
        const { radiusStart, radiusEnd } = taperedRadiiForPrimitive(primitive);
        add(
          frustumAlongAxis(pointForPrimitive(primitive), dir, lengthForPrimitive(primitive), radiusStart, radiusEnd, material, 24, `${element.id}_${primitive.role}`),
          primitive.role,
          spanUserData(primitive, { geometryKind: 'FRUSTUM', radiusStart, radiusEnd })
        );
      } else {
        add(cylinderAlongAxis(pointForPrimitive(primitive), dir, lengthForPrimitive(primitive), primitive.radius, material, 24, `${element.id}_${primitive.role}`), primitive.role, spanUserData(primitive, { geometryKind: 'CYLINDER' }));
      }
    } else if (primitive.role === 'VALVE_BODY') {
      add(createValveBodyMesh(pointForPrimitive(primitive), dir, primitive, material, `${element.id}_${primitive.role}`), primitive.role, spanUserData(primitive, { geometryKind: 'SPAN_FILLED_VALVE_BODY' }));
    } else if (primitive.role === 'BONNET_STEM') {
      const start = mid.clone().add(up.clone().multiplyScalar(primitive.radialOffset || pipeRadius * 1.2));
      const end = start.clone().add(up.clone().multiplyScalar(primitive.length));
      add(cylinderBetween(start, end, Math.max(pipeRadius * 0.18, 0.035), material, options.compactMode === false ? 16 : 10, `${element.id}_${primitive.role}`), primitive.role, primitive);
    } else if (primitive.role === 'HANDWHEEL') {
      const center = mid.clone().add(up.clone().multiplyScalar(pipeRadius * (spec.profile.bodyDiameterFactor + spec.profile.bonnetHeightFactor + 0.25)));
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(Math.max(primitive.radius, pipeRadius * 0.35), Math.max(pipeRadius * 0.045, 0.018), 8, 32), material);
      wheel.name = `${element.id}_${primitive.role}`;
      wheel.position.copy(center);
      wheel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up.clone().normalize());
      add(wheel, primitive.role, primitive);
    } else if (primitive.role === 'LEVER_HANDLE') {
      const center = mid.clone().add(up.clone().multiplyScalar(pipeRadius * (spec.profile.bodyDiameterFactor + 0.65)));
      const start = center.clone().sub(side.clone().multiplyScalar(primitive.length / 2));
      const end = center.clone().add(side.clone().multiplyScalar(primitive.length / 2));
      add(cylinderBetween(start, end, Math.max(pipeRadius * 0.08, 0.025), material, 10, `${element.id}_${primitive.role}`), primitive.role, primitive);
    } else if (primitive.role === 'FLOW_ARROW') {
      add(createFlowArrow(mid, dir, pipeRadius, primitive, material, `${element.id}_${primitive.role}`), primitive.role, primitive);
    } else if (primitive.role === 'ACTUATOR') {
      const center = mid.clone().add(up.clone().multiplyScalar(pipeRadius * (spec.profile.bodyDiameterFactor + spec.profile.bonnetHeightFactor + 0.35)));
      add(cylinderAlongAxis(center, up, primitive.length, primitive.radius, material, 18, `${element.id}_${primitive.role}`), primitive.role, primitive);
    } else if (primitive.kind === 'bolt-pattern') {
      addBoltPattern(group, baseUserData, spec, primitive, primitives, mid, dir, up, side, element.id);
    } else if (primitive.kind === 'neck-pair') {
      const discA = primitives.find((p) => p.role === 'FLANGE_DISC_A');
      const discB = primitives.find((p) => p.role === 'FLANGE_DISC_B');
      for (const [role, sign, disc] of [['WELD_NECK_A', -1, discA], ['WELD_NECK_B', 1, discB]]) {
        if (!disc) continue;
        const center = pointAt((disc.axialOffset || 0) - sign * (disc.length / 2 + primitive.length / 2));
        const radiusAtFlange = Math.max(primitive.radius, pipeRadius * 1.06);
        const radiusAtPipe = Math.max(pipeRadius * 1.02, 0.004);
        const radiusStart = role.endsWith('_A') ? radiusAtFlange : radiusAtPipe;
        const radiusEnd = role.endsWith('_A') ? radiusAtPipe : radiusAtFlange;
        add(
          frustumAlongAxis(center, dir, primitive.length, radiusStart, radiusEnd, material, 18, `${element.id}_${role}`),
          role,
          { ...primitive, geometryKind: 'FRUSTUM', radiusStart, radiusEnd }
        );
      }
    } else if (primitive.kind === 'cap') {
      add(cylinderAlongAxis(pointForPrimitive(primitive), dir, lengthForPrimitive(primitive), primitive.radius, material, 24, `${element.id}_${primitive.role}`), primitive.role, spanUserData(primitive, { geometryKind: 'CYLINDER' }));
    }
  }

  return group.children.length ? group : null;
}

function createValveBodyMesh(center, dir, primitive, material, name) {
  const radialSegments = primitive.kind === 'wafer-body' ? 28 : 24;
  if (primitive.kind === 'ball-body' || primitive.kind === 'round-body') {
    const radialRadius = Math.max(primitive.radius, 0.04);
    const axialLength = primitiveLocalLength(primitive);
    const axialRadius = Math.max(axialLength / 2, radialRadius * 0.18);
    const axialScale = Math.max(axialRadius / radialRadius, 0.08);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radialRadius, radialSegments, 16), material);
    mesh.name = name;
    mesh.position.copy(center);
    mesh.scale.set(1, axialScale, 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return mesh;
  }
  return cylinderAlongAxis(center, dir, primitiveLocalLength(primitive), primitive.radius, material, radialSegments, name);
}

function createFlowArrow(center, dir, pipeRadius, primitive, material, name) {
  const group = new THREE.Group();
  group.name = name;
  const arrowLength = Math.max(primitive.length, pipeRadius * 1.2);
  const start = center.clone().sub(dir.clone().multiplyScalar(arrowLength / 2));
  const stem = cylinderBetween(start, start.clone().add(dir.clone().multiplyScalar(arrowLength * 0.65)), Math.max(pipeRadius * 0.045, 0.018), material, 8, `${name}_stem`);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.max(pipeRadius * 0.22, 0.04), Math.max(pipeRadius * 0.42, 0.08), 16), material);
  cone.name = `${name}_head`;
  cone.position.copy(start).add(dir.clone().multiplyScalar(arrowLength * 0.82));
  cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  group.add(stem, cone);
  return group;
}

function addBoltPattern(group, baseUserData, spec, primitive, primitives, mid, dir, up, side, elementId) {
  const discs = primitives.filter((entry) => entry.role === 'FLANGE_DISC_A' || entry.role === 'FLANGE_DISC_B');
  const count = Math.max(4, Number(primitive.boltCount) || 8);
  for (const disc of discs) {
    for (let i = 0; i < count; i += 1) {
      const theta = (Math.PI * 2 * i) / count;
      const center = mid.clone()
        .add(dir.clone().multiplyScalar(disc.axialOffset || 0))
        .add(up.clone().multiplyScalar(Math.cos(theta) * primitive.boltCircleRadius))
        .add(side.clone().multiplyScalar(Math.sin(theta) * primitive.boltCircleRadius));
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(Math.max(primitive.boltRadius, 0.025), 10, 6), boltMat);
      bolt.name = `${elementId}_${disc.role}_BOLT_${i + 1}`;
      bolt.position.copy(center);
      bolt.userData = catalogVisualUserData(baseUserData, spec, `${disc.role}_BOLT`, { boltIndex: i + 1, boltCount: count });
      group.add(bolt);
    }
  }
}

function primitiveLocalStart(primitive = {}) {
  const start = Number(primitive.localAxisStart);
  if (Number.isFinite(start)) return start;
  return primitiveCenterOffset(primitive) - primitiveLocalLength(primitive) / 2;
}

function primitiveLocalEnd(primitive = {}) {
  const end = Number(primitive.localAxisEnd);
  if (Number.isFinite(end)) return end;
  return primitiveCenterOffset(primitive) + primitiveLocalLength(primitive) / 2;
}

function primitiveCenterOffset(primitive = {}) {
  const start = Number(primitive.localAxisStart);
  const end = Number(primitive.localAxisEnd);
  if (Number.isFinite(start) && Number.isFinite(end)) return (start + end) / 2;
  return Number.isFinite(primitive.axialOffset) ? primitive.axialOffset : 0;
}

function primitiveLocalLength(primitive = {}) {
  const start = Number(primitive.localAxisStart);
  const end = Number(primitive.localAxisEnd);
  if (Number.isFinite(start) && Number.isFinite(end)) return Math.max(Math.abs(end - start), 0.0001);
  return Math.max(Number(primitive.length) || 0, 0.0001);
}

function cylinderAlongAxis(center, dir, length, radius, material, radialSegments, name) {
  const half = dir.clone().normalize().multiplyScalar(Math.max(length, 0.0001) / 2);
  return cylinderBetween(center.clone().sub(half), center.clone().add(half), Math.max(radius, 0.004), material, radialSegments, name);
}

function isTaperedLinearPrimitive(primitive = {}) {
  const innerRadius = Number(primitive.innerRadius);
  const outerRadius = Number(primitive.outerRadius);
  if (!Number.isFinite(innerRadius) || !Number.isFinite(outerRadius)) return false;
  if (Math.abs(innerRadius - outerRadius) < 1e-6) return false;
  return primitive.proportionalShoulder === true || /(?:NECK|SHOULDER)/i.test(String(primitive.role || ''));
}

function taperedRadiiForPrimitive(primitive = {}) {
  const explicitStart = Number(primitive.radiusStart);
  const explicitEnd = Number(primitive.radiusEnd);
  if (Number.isFinite(explicitStart) && Number.isFinite(explicitEnd)) {
    return { radiusStart: Math.max(explicitStart, 0.004), radiusEnd: Math.max(explicitEnd, 0.004) };
  }
  const innerRadius = Math.max(Number(primitive.innerRadius), 0.004);
  const outerRadius = Math.max(Number(primitive.outerRadius), 0.004);
  const role = String(primitive.role || '').toUpperCase();
  if (role.endsWith('_B')) return { radiusStart: outerRadius, radiusEnd: innerRadius };
  return { radiusStart: innerRadius, radiusEnd: outerRadius };
}

function frustumAlongAxis(center, dir, length, radiusStart, radiusEnd, material, radialSegments, name) {
  const safeLength = Math.max(length, 0.0001);
  const geom = new THREE.CylinderGeometry(Math.max(radiusEnd, 0.004), Math.max(radiusStart, 0.004), safeLength, radialSegments, 1, false);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = name;
  mesh.position.copy(center);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

function catalogVisualUserData(baseUserData, spec, meshRole, extra = {}) {
  return {
    ...baseUserData,
    meshRole,
    componentClass: spec.componentClass,
    componentType: spec.componentType,
    visualCatalogSchema: spec.catalogSchemaVersion,
    visualRecipeId: spec.visualRecipeId,
    visualKey: spec.visualKey,
    ...extra
  };
}

function connectedDirectionAtNode(elementByNode, nodeId, currentElement) {
  const key = String(Number(nodeId));
  const currentOrder = topologyOrder(currentElement);
  const sameRoute = sameRouteElementsAtNode(elementByNode, key, currentElement)
    .filter((element) => element !== currentElement)
    .sort((a, b) => topologyOrder(a) - topologyOrder(b));

  const forwardSameRoute = sameRoute.find((element) => element.fromNode === key && topologyOrder(element) >= currentOrder)
    || sameRoute.find((element) => element.fromNode === key)
    || sameRoute.find((element) => topologyOrder(element) >= currentOrder)
    || sameRoute[0];
  if (forwardSameRoute) return directionForNode(forwardSameRoute, key);

  // UXML contains explicit branches/ports. At TEE/OLET nodes, falling back to any
  // connected element can draw a false elbow across a different branch. If no
  // same-route continuation exists, skip the decorative bend instead of guessing.
  if (String(currentElement.props?.source || '').toUpperCase() === 'UXML') return null;

  const candidates = (elementByNode.get(key) || []).filter((element) => element !== currentElement);
  const next = candidates.find((element) => element.fromNode === key) || candidates[0];
  return next ? directionForNode(next, key) : null;
}

function sameRouteElementsAtNode(elementByNode, nodeId, currentElement) {
  const key = String(Number(nodeId));
  const currentRoute = routeKey(currentElement);
  const currentLine = lineKey(currentElement);
  return (elementByNode.get(key) || []).filter((candidate) => {
    if (candidate === currentElement) return true;
    if (currentRoute && routeKey(candidate) === currentRoute) return true;
    if (currentLine && lineKey(candidate) === currentLine) return true;
    return false;
  });
}

function directionForNode(element, nodeId) {
  const key = String(Number(nodeId));
  if (element.fromNode === key) return new THREE.Vector3(element.dx, element.dy, element.dz);
  return new THREE.Vector3(-element.dx, -element.dy, -element.dz);
}

function routeKey(element) {
  const p = element.props || {};
  const explicit = p.uxmlRouteKey || p.routeKey || p.branchName || p.owner || p.rawAttributes?.OWNER;
  if (explicit) return String(explicit);
  return lineKey(element);
}

function lineKey(element) {
  return String(element.props?.lineNo || '').trim();
}

function topologyOrder(element) {
  const p = element.props || {};
  for (const value of [p.topologyOrder, p.sourceOrder, p.rawAttributes?.SOURCE_INDEX]) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  const id = String(p.uxmlComponentId || p.id || element.id || '');
  const m = id.match(/[:/_-](\d{1,8})$/);
  if (m) return Number(m[1]);
  return 0;
}

function bendCenterlineRadius(element, pipeRadius) {
  const explicit = numberValue(element.props.bendRadius, NaN);
  if (Number.isFinite(explicit) && explicit > 0) return explicit * SCALE;
  return pipeRadius * 2 * 1.5;
}

function buildComponentUserData(element) {
  const p = element.props;
  const resolved = (x) => typeof x === 'object' && x ? x.value : x;
  const source = (x) => typeof x === 'object' && x ? x.source : 'explicit';
  return {
    TYPE: 'COMPONENT',
    ID: p.id,
    id: p.id,
    refNo: p.refNo,
    engineeringType: p.type,
    meshRole: p.meshRole,
    lineNo: p.lineNo,
    lineNoSource: p.lineNoSource,
    fromNode: p.fromNode,
    toNode: p.toNode,
    bore: p.bore,
    branchBore: p.branchBore,
    startBore: p.startBore,
    endBore: p.endBore,
    uxmlComponentId: p.uxmlComponentId,
    uxmlSegmentId: p.uxmlSegmentId,
    uxmlNormalizedType: p.uxmlNormalizedType,
    topologyOrder: p.topologyOrder,
    routeKey: p.uxmlRouteKey || p.routeKey || p.lineNo,
    wallThickness: resolved(p.wallThickness),
    wallThicknessSource: source(p.wallThickness),
    materialThickness: resolved(p.materialThickness),
    materialThicknessSource: source(p.materialThickness),
    material: resolved(p.material),
    materialSource: source(p.material),
    pressure: resolved(p.pressure),
    pressureSource: source(p.pressure),
    hydroPressure: resolved(p.hydroPressure),
    hydroPressureSource: source(p.hydroPressure),
    temp1: resolved(p.temp1),
    temp1Source: source(p.temp1),
    temp2: resolved(p.temp2),
    temp2Source: source(p.temp2),
    temp3: resolved(p.temp3),
    temp3Source: source(p.temp3),
    rigidType: p.rigidType,
    rigidWeight: p.rigidWeight,
    bendRadius: p.bendRadius,
    bendAngle: p.bendAngle,
    rawAttributes: p.rawAttributes,
    source: p.source
  };
}

function buildElementIndex(model) {
  const index = new Map();
  for (const el of model.elements) {
    for (const n of [el.fromNode, el.toNode]) {
      if (!index.has(n)) index.set(n, []);
      index.get(n).push(el);
    }
  }
  for (const list of index.values()) {
    list.sort((a, b) => topologyOrder(a) - topologyOrder(b));
  }
  return index;
}

function createIsonoteBoards(model, group, elementByNode) {
  for (const [node, note] of model.isonoteMap.entries()) {
    const pos = nodePosition(model, node);
    if (!pos) continue;
    const p = vectorFrom(pos, SCALE);
    const tangent = localTangent(elementByNode, node);
    const lateral = orthogonal(tangent);
    const vertical = new THREE.Vector3(0, 1, 0);
    const boardPos = p.clone().add(lateral.clone().multiplyScalar(2.35)).add(vertical.clone().multiplyScalar(1.55));
    const board = createTextPlane(note, { width: 900, height: 270, fontSize: 31, scale: 1.08, name: `ISONOTE_BOARD_NODE_${node}`, bg: 'rgba(33,27,46,0.94)', border: '#f8c34a' });
    board.position.copy(boardPos);
    board.lookAt(p.clone().add(new THREE.Vector3(0, 0.2, 0)));
    board.material.depthTest = false;
    board.renderOrder = 14;
    board.userData = { TYPE: 'ISONOTE_NAME_PLATE', NODE: node, node, sourceNoteName: note, SOURCE_NOTE_NAME: note, BOARD_TEXT: note, source: 'ISONOTE SIDELOAD', SOURCE: 'ISONOTE SIDELOAD' };
    const leader = cylinderBetween(p, boardPos, 0.025, mat(0xf8c34a, { emissive: 0x3b2a00, emissiveIntensity: 0.16 }), 10, `ISONOTE_LEADER_NODE_${node}`);
    leader.userData = { TYPE: 'ISONOTE_LEADER', NODE: node, node, sourceNoteName: note, SOURCE_NOTE_NAME: note };
    group.add(leader, board);
  }
}

function nodePosition(model, nodeId) {
  return model.nodes.get(String(Number(nodeId))) || null;
}

function localTangent(elementByNode, nodeId) {
  const key = String(Number(nodeId));
  const els = elementByNode.get(key) || [];
  if (!els.length) return new THREE.Vector3(1, 0, 0);
  const e = els.find((candidate) => candidate.fromNode === key) || els[0];
  const v = directionForNode(e, key);
  if (v.lengthSq() < 1e-8) return new THREE.Vector3(1, 0, 0);
  return v.normalize();
}

function frameScene(scene) {
  const box = new THREE.Box3().setFromObject(scene);
  const center = box.getCenter(new THREE.Vector3());
  scene.position.sub(center);
}

function numberValue(value, fallback = 0) {
  if (value && typeof value === 'object' && 'value' in value) value = value.value;
  const match = String(value ?? '').match(/-?\d+(?:\.\d+)?/);
  if (!match) return fallback;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : fallback;
}

export function exportSceneToGlb(scene, options = {}) {
  return exportThreeSceneToGlbBuffer(GLTFExporter, scene, {
    sceneScale: options.sceneScale ?? 1,
    THREE,
    trs: options.trs,
    onlyVisible: options.onlyVisible
  });
}
