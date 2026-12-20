import assert from 'node:assert/strict';
import fs from 'node:fs';
import { convertInputXmlToGlb } from '../src/converter.js';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';

// The GLB scene and the RVM must show the same supports: same parts, same places, all of them visible.
const root = new URL('..', import.meta.url);
const empty = -1.0101;
const skewedPipe = (type, gap = empty) => `<CAESARII><PIPINGMODEL NORTH_X="0" NORTH_Y="0" NORTH_Z="-1">
<PIPINGELEMENT FROM_NODE="10" TO_NODE="20" DELTA_X="3000" DELTA_Y="0" DELTA_Z="3000" DIAMETER="168.3">
<RESTRAINT NODE="20" TYPE="${type}" GAP="${gap}" XCOSINE="${empty}" YCOSINE="${empty}" ZCOSINE="${empty}"/></PIPINGELEMENT></PIPINGMODEL></CAESARII>`;

const cases = {
  ...Object.fromEntries([0, 1, 3, 7, 10, 17, 99, 'SPRING HANGER'].map((type) => [`InputXML type ${type}`, skewedPipe(type)])),
  'InputXML guide with a gap': skewedPipe(7, 5),
  'UXML WT01': fs.readFileSync(new URL('samples/WT01_C2.uxml', root), 'utf8'),
  'InputXML BM_CII': fs.readFileSync(new URL('samples/BM_CII_Enriched_v8_lite.XML', root), 'utf8')
};

for (const [name, source] of Object.entries(cases)) {
  const { scene } = await convertInputXmlToGlb(source, { nodeLabels: false });
  scene.updateMatrixWorld(true);
  const symbols = [];
  scene.traverse((object) => { if (object.userData?.TYPE === 'SUPPORT_RESTRAINT') symbols.push(object); });

  const supports = convertInputXmlToRvmAtt(source, {}).exportModel.root.children
    .find((child) => child.attributes.ROLE === 'SUPPORTS_RESTRAINTS').children;
  assert.ok(supports.length > 0, `${name}: has supports`);
  assert.equal(symbols.length, supports.length, `${name}: number of supports`);

  symbols.forEach((symbol, i) => {
    const { primitives } = supports[i];
    assert.ok(symbol.visible, `${name}: ${symbol.name} is visible`);
    assert.equal(symbol.children.length, primitives.length, `${name}: parts of ${symbol.name}`);
    symbol.children.forEach((part, j) => {
      assert.equal(part.userData.primitiveKind, primitives[j].kind);
      const at = part.getWorldPosition(part.position.clone()).sub(scene.position).divideScalar(0.01).toArray();
      at.forEach((value, axis) => assert.ok(Math.abs(value - primitives[j].center[axis]) < 1e-6, `${name}: ${part.name} at ${at}, RVM ${primitives[j].center}`));
    });
  });
}

console.log('glb-and-rvm-supports-agree.test.mjs: all assertions passed');
