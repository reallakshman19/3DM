import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { buildScaledGlbExportScene } from '../src/glb-scene-exporter.js';
import { parseNativeUxmlXml, serializeNativeUxmlXml } from '../src/uxml-native-xml.js';
import { parseUxmlDocument } from '../src/uxml-parser.js';
import { rebuildControlsForUp, upAxisOfVector, viewDirectionFor } from '../src/view-up.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wt01 = fs.readFileSync(path.join(root, 'samples/WT01_C2.uxml'), 'utf8');

// A UXML in metres is saved in millimetres, and the same model comes back.
{
  const doc = parseNativeUxmlXml(wt01);
  const metres = structuredClone(doc);
  for (const anchor of metres.anchors) for (const key of ['x', 'y', 'z']) anchor.point[key] /= 1000;
  metres.units = { ...metres.units, coordinates: 'M' };
  const saved = parseNativeUxmlXml(serializeNativeUxmlXml(metres));
  assert.equal(saved.units.coordinates, 'MM');
  assert.equal(saved.header.axes.stored.unit, 'mm');
  saved.anchors.forEach((anchor, i) => {
    for (const key of ['x', 'y', 'z']) assert.ok(Math.abs(anchor.point[key] - doc.anchors[i].point[key]) < 1e-6);
  });
  assert.equal(metres.units.coordinates, 'M', 'saving does not change the open document');

  // Lengths and bores that inherited the coordinate unit keep it.
  const inherited = { ...structuredClone(metres), units: { coordinates: 'IN' } };
  assert.deepEqual(parseNativeUxmlXml(serializeNativeUxmlXml(inherited)).units, { coordinates: 'MM', length: 'IN', bore: 'IN' });

  // A file whose block says mm while its units say metres is read, and said aloud.
  const contradiction = { ...structuredClone(metres), header: saved.header };
  const model = parseUxmlDocument(contradiction);
  assert.ok(model.uxmlAudit.warnings.some((w) => w.startsWith('AXES_UNIT_CONTRADICTION')));
}

// The camera takes the model's vertical axis; the presets follow it.
{
  const camera = new THREE.PerspectiveCamera();
  const up = (x, y, z) => viewDirectionFor(camera, new THREE.Vector3(x, y, z)).toArray().map((v) => v + 0);
  assert.deepEqual(up(0, 1, 0.001), [0, 1, 0.001]);
  class Controls {
    constructor(object, domElement) { Object.assign(this, { object, domElement, target: new THREE.Vector3(), upWhenBuilt: object.up.clone() }); }
    dispose() { this.disposed = true; }
  }
  const before = new Controls(camera, 'canvas');
  before.target.set(1, 2, 3);
  before.zoomToCursor = true;
  assert.equal(rebuildControlsForUp(Controls, before, '+Y'), before, 'nothing to do when the axis is the same');
  const after = rebuildControlsForUp(Controls, before, '+Z');
  assert.ok(before.disposed && after !== before);
  assert.deepEqual(after.upWhenBuilt.toArray(), [0, 0, 1]);
  assert.deepEqual(after.target.toArray(), [1, 2, 3]);
  assert.equal(after.zoomToCursor, true);
  assert.deepEqual(up(0, 1, 0.001), [0, -0.001, 1], 'top looks down Z with north upwards');
  assert.deepEqual(up(0, 0.08, 1), [0, -1, 0.08], 'front looks north');
  assert.equal(upAxisOfVector([0, 0, 1]), '+Z');
  assert.equal(upAxisOfVector(undefined), '+Y');
}

// glTF is Y up: a Z-up model is exported standing, a Y-up model as it is.
for (const [upAxis, point, expected] of [['+Z', [1000, 2000, 3000], [1, 3, -2]], ['+Y', [1000, 2000, 3000], [1, 2, 3]]]) {
  const scene = new THREE.Scene();
  scene.userData.upAxis = upAxis;
  const mark = new THREE.Object3D();
  mark.name = 'mark';
  mark.position.set(...point);
  scene.add(mark);
  const out = buildScaledGlbExportScene(THREE, scene, 0.001);
  out.updateMatrixWorld(true);
  const at = out.getObjectByName('mark').getWorldPosition(new THREE.Vector3()).toArray();
  at.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `${upAxis}: ${at}`));
  assert.deepEqual(mark.position.toArray(), point);
}

// The batch CLI reads InputXML in Node, and --strict stops on an unknown vertical axis.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '3dm2-inputxml-'));
  const source = path.join(dir, 'run.xml');
  fs.writeFileSync(source, '<CAESARII><PIPINGMODEL><PIPINGELEMENT FROM_NODE="10" TO_NODE="20" DELTA_X="1000" DELTA_Y="0" DELTA_Z="0" DIAMETER="114.3"/></PIPINGMODEL></CAESARII>');
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'bin/convert.mjs'), source, '--out', dir, ...args], { encoding: 'utf8' });
  const plain = run();
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stderr, /INPUTXML_UP_UNKNOWN/);
  assert.equal(run('--strict').status, 2);
  const told = run('--strict', '--up', 'z');
  assert.equal(told.status, 0, told.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'run.audit.json'), 'utf8')).inputXml.verticalAxis, '+Z');
  assert.equal(run('--up', 'x').status, 1);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('stored-units-and-view-up.test.mjs: all assertions passed');
