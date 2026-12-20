import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createManagedStageSupportPreviewObject,
  MANAGED_STAGE_SUPPORT_VISUAL_POLICY
} from '../src/managed-stage-support-visual-resolver.js';

function record(name, type, attrs, source) {
  return {
    name,
    rawName: name,
    type,
    dtxr: attrs.DTXR || type,
    attrs,
    fromNode: attrs.FROM_NODE || attrs.NODE || '',
    toNode: attrs.TO_NODE || attrs.NODE || '',
    source
  };
}

const pipe = record('PIPE_10_20', 'PIPE', {
  FROM_NODE: '10',
  TO_NODE: '20',
  DIAMETER: '114.3mm'
}, {
  apos: { x: 0, y: 0, z: 0 },
  lpos: { x: 0, y: 0, z: 1000 }
});

const rest = record('INPUTXML-10-REST', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'REST',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

const lineStop = record('INPUTXML-10-LINESTOP', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'LINESTOP',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

const mappedZLineStop = record('INPUTXML-10-LINESTOP-Z', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'LINESTOP',
  SUPPORT_AXIS_SOURCE_ORIGINAL: 'Z',
  SUPPORT_AXIS_CANVAS: '+Z',
  SUPPORT_AXIS_CANVAS_APPLIED: 'TRUE',
  AXIS: '+Z',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

const mappedMinusXLineStop = record('INPUTXML-10-LINESTOP-MINUS-X', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'LINESTOP',
  SUPPORT_AXIS_SOURCE_ORIGINAL: '-X',
  SUPPORT_AXIS_CANVAS: '-X',
  SUPPORT_AXIS_CANVAS_APPLIED: 'TRUE',
  AXIS: '-X',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

const guideWithMappedX = record('INPUTXML-10-GUIDE-X', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'GUIDE',
  SUPPORT_AXIS_SOURCE_ORIGINAL: 'X',
  SUPPORT_AXIS_CANVAS: '+X',
  SUPPORT_AXIS_CANVAS_APPLIED: 'TRUE',
  AXIS: '+X',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

const springCan = record('INPUTXML-10-SPRING-CAN', 'ATTA', {
  NODE: '10',
  SUPPORT_KIND: 'SPRING CAN',
  DIAMETER: '114.3mm'
}, {
  supportCoord: { x: 0, y: 0, z: 0 }
});

function meshesOf(object) {
  const meshes = [];
  object.traverse((child) => {
    if (child.isMesh) meshes.push(child);
  });
  return meshes;
}

function assertCanBePicked(object) {
  object.traverse((child) => assert.equal(child.userData.supportPreviewRaycastDisabled ?? false, false, `a click on ${child.name || child.type} opens its properties`));
}

assert.equal(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.previewGeometry, 'cone-and-can-support-glyphs');
assert.equal(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.supportConeCatalogue, true);
assert.equal(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.generalizedAxisTransform, true);
assert.equal(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.discCapsRemoved, true);
assert.equal(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.supportPreviewRaycastDisabled, false);
assert.match(MANAGED_STAGE_SUPPORT_VISUAL_POLICY.ringArtifactPolicy, /torus geometry is allowed only for the five SPRING_CAN coils/i);
assert.ok(!MANAGED_STAGE_SUPPORT_VISUAL_POLICY.blockedPreviewGeometry.includes('ConeGeometry'));

// Every support is a pin (head and rod) with its symbol: four cylinders an arrow, or five coils for a spring can.
for (const { support, family, axes, arrows = axes.length, coils = 0 } of [
  { support: rest, family: 'REST', axes: ['+Y'] },
  { support: lineStop, family: 'LINE_STOP', axes: ['+Z', '-Z'] },
  { support: mappedZLineStop, family: 'LINE_STOP', axes: ['+Z'], arrows: 2 }, // the source said Z, with no sign,
  { support: mappedMinusXLineStop, family: 'LINE_STOP', axes: ['-X'] },
  { support: guideWithMappedX, family: 'GUIDE', axes: ['+X'], arrows: 2 }, // a guide always holds both sides,
  { support: springCan, family: 'SPRING_CAN', axes: ['+Y'], arrows: 0, coils: 5 }
]) {
  const { object, supportVisual } = createManagedStageSupportPreviewObject(support, { records: [pipe, support], pointRadius: 10 });
  assert.equal(supportVisual.family, family);
  assert.deepEqual(supportVisual.supportActionAxes, axes, support.name);
  const shapes = meshesOf(object).map((mesh) => mesh.geometry.type);
  assert.equal(shapes.filter((shape) => shape === 'SphereGeometry').length, 1, support.name);
  assert.equal(shapes.filter((shape) => shape === 'CylinderGeometry').length, 1 + arrows * 4 + coils, support.name);
  assert.equal(shapes.length, 2 + arrows * 4 + coils, support.name + ' draws nothing else');
  assertCanBePicked(object);
}

console.log('managed-stage support preview cone/can catalogue: ok');
