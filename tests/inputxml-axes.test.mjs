import assert from 'node:assert/strict';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { createBmCiiManagedStageSampleJson } from '../src/managed-stage-bm-cii-json-sample-data.js';
import { buildManagedStageUxmlTopologyDocument } from '../src/managed-stage-uxml-topology-adapter.js';
import { readAxes } from '../vendor/uxml-axes/uxml-axes.mjs';

const Y_UP = 'NORTH_X="0" NORTH_Y="0" NORTH_Z="-1"';
const Z_UP = 'NORTH_X="0" NORTH_Y="1" NORTH_Z="0"';
const restraint = (type, [x, y, z] = [-1.0101, -1.0101, -1.0101], node = 20) => `<RESTRAINT NODE="${node}" TYPE="${type}" GAP="-1.0101" XCOSINE="${x}" YCOSINE="${y}" ZCOSINE="${z}"/>`;
const xml = (north, restraints, turn = false) => `<?xml version="1.0"?><CAESARII><PIPINGMODEL ${north}>
<PIPINGELEMENT FROM_NODE="10" TO_NODE="20" DELTA_X="1000" DELTA_Y="0" DELTA_Z="0" DIAMETER="114.3">${restraints}</PIPINGELEMENT>
<PIPINGELEMENT FROM_NODE="20" TO_NODE="30" DELTA_X="${turn ? 0 : 1000}" DELTA_Y="${turn ? 1000 : 0}" DELTA_Z="0" DIAMETER="114.3"/></PIPINGMODEL></CAESARII>`;
const convert = (text, options = {}) => convertInputXmlToRvmAtt(text, { supportMode: 'inputxml-actual', ...options });
const heads = (result) => result.exportModel.root.children.find((c) => c.attributes?.ROLE === 'SUPPORTS_RESTRAINTS').children
  .map((node) => node.primitives.filter((p) => /_HEAD$/.test(p.name)).map((p) => p.direction.map((v) => Math.round(v) + 0)));

// The vertical axis comes from NORTH, and 17/18 carry the pipe upwards.
{
  const y = convert(xml(Y_UP, restraint(17, [0, 1, 0])));
  assert.equal(y.audit.inputXml.verticalAxis, '+Y');
  assert.equal(y.model.restraints[0].family, 'REST');
  assert.deepEqual(heads(y), [[[0, 1, 0]]]);
  const z = convert(xml(Z_UP, restraint(18, [0, 0, 1])));
  assert.equal(z.audit.inputXml.verticalAxisBasis, 'NORTH');
  assert.deepEqual(z.graphicProtocol.worldUp, [0, 0, 1]);
  assert.deepEqual(heads(z), [[[0, 0, 1]]]);
}

// InputXML numbers are its own: 0 is the anchor, 1 is X, 7 and 10 follow the pipe whatever the numbers say.
{
  const result = convert(xml(Y_UP, [restraint('0.000000'), restraint(1), restraint(7, [1, 0, 0]), restraint(10, [0, 1, 0]), restraint(-1.0101)].join('')));
  assert.deepEqual(result.model.restraints.map((r) => r.family), ['ANCHOR', 'AXIS_RESTRAINT', 'GUIDE', 'LINE_STOP']);
  assert.deepEqual(result.model.restraints[2].heldDirections.map((d) => d.map(Math.abs)), [[0, 0, 1]]);
  assert.deepEqual(result.model.restraints[3].heldDirections.map((d) => d.map(Math.abs)), [[1, 0, 0]]);
}

// Two axis restraints at one node keep their own directions.
{
  const [x, z] = heads(convert(xml(Y_UP, restraint(1) + restraint(3))));
  assert.deepEqual(x.map((d) => d.map(Math.abs)), [[1, 0, 0], [1, 0, 0]]);
  assert.deepEqual(z.map((d) => d.map(Math.abs)), [[0, 0, 1], [0, 0, 1]]);
}

// A restraint along Z does not turn a Y-up model on its side, and a rest on a sloped pipe stays vertical.
{
  const result = convert(xml(Y_UP, restraint(3) + restraint(17)));
  assert.deepEqual(result.graphicProtocol.worldUp, [0, 1, 0]);
  assert.deepEqual(heads(result)[1], [[0, 1, 0]]);
  const sloped = xml(Y_UP, restraint(17)).replaceAll('DELTA_Y="0"', 'DELTA_Y="1000"');
  const [head] = convert(sloped).exportModel.root.children.find((c) => c.attributes?.ROLE === 'SUPPORTS_RESTRAINTS').children[0]
    .primitives.filter((p) => /_HEAD$/.test(p.name));
  assert.deepEqual(head.direction, [0, 1, 0]);
}

// What is not known is kept and named, never guessed; a user's answer then replaces it completely.
{
  const unknown = xml(Y_UP, restraint(12));
  const result = convert(unknown);
  assert.equal(result.model.restraints[0].problemCode, 'RESTRAINT_TYPE_UNKNOWN');
  assert.equal(result.graphicProtocol.summary.popupRequiredCount, 1);
  assert.equal(convert(xml(Y_UP, restraint(7), true)).model.restraints[0].problemCode, 'SUPPORT_HOST_NOT_UNIQUE');
  const solved = convert(unknown, { supportOverrides: { INPUTXML_RESTRAINT_1: { resolvedFamily: 'REST' } } });
  assert.equal(solved.graphicProtocol.summary.popupRequiredCount, 0);
  assert.deepEqual(heads(solved), [[[0, 1, 0]]], 'a rest chosen by the user stays vertical in a Y-up file');
  assert.equal(convert(xml('', '')).audit.inputXml.verticalAxisBasis, 'ASSUMED');
  assert.equal(convert(xml('', ''), { sourceUp: '+Z' }).audit.inputXml.verticalAxis, '+Z');
}

// Converting the same file twice gives the same files.
{
  const once = () => convert(xml(Y_UP, restraint(7)), { supportMode: 'compare', isonoteText: 'NODE,ISONOTE\n20,"REST (10kN), GUIDE"' });
  const first = once();
  assert.match(first.att, /ISONOTE_20_REST_1/);
  assert.equal(once().att, first.att);
}

assert.throws(() => convert('<PSI116><BRANCH/></PSI116>'), { code: 'INPUTXML_NO_PIPING' });
assert.throws(() => convert('<CAESARII><PIPINGMODEL></CAESARII>'), /Invalid XML/);

// Staged JSON made from an InputXML is Y up, so it must not claim the stored Z-up axes.
assert.throws(() => readAxes(buildManagedStageUxmlTopologyDocument(createBmCiiManagedStageSampleJson())), { code: 'AXES_MISSING_INPUTXML' });

console.log('inputxml-axes.test.mjs: all assertions passed');
