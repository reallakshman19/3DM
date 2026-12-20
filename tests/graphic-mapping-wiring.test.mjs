import {routePinnedBrowserDependencies} from './browser-pinned-dependencies.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';

import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { createBmCiiManagedStageSampleJson } from '../src/managed-stage-bm-cii-json-sample-data.js';
import { createGraphicProtocolPreviewScene } from '../src/rvm-preview.js';
import { exportModelToSvg } from '../src/graphic-mapping/model-bridge.js';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE_PATH,
  'playwright',
  path.resolve('../3D_Converters/node_modules/playwright')
].filter(Boolean);

let chromium = null;
for (const candidate of PLAYWRIGHT_CANDIDATES) {
  try {
    ({ chromium } = require(candidate));
    if (chromium) break;
  } catch {
    /* next */
  }
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 1. Verify RVM converter + Three preview + SVG bridge wiring on native UXML
{
  const item = (obj) => `<Item data="${escapeXml(JSON.stringify(obj))}"/>`;
  const uxml = [
    `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">`,
    `  <Units data="${escapeXml(JSON.stringify({ coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' }))}"/>`,
    `  <Components>`,
    `    ${item({ id: 'P1', type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'L1', bore: 150, derived: { engineeringGeometry: { odMm: 168.3, wallThicknessMm: 7.11 } }, anchorIds: ['P1:A1', 'P1:A2'], segmentIds: ['P1:SEG'] })}`,
    `    ${item({ id: 'V1', type: 'VALVE', normalizedType: 'VALVE', normalized: { subtype: 'BALL_VALVE' }, pipelineRef: 'L1', bore: 150, derived: { engineeringGeometry: { odMm: 168.3, flangeOdMm: 280, flangeThicknessMm: 25 } }, anchorIds: ['V1:A1', 'V1:A2'], segmentIds: ['V1:SEG'] })}`,
    `  </Components>`,
    `  <Anchors>`,
    `    ${item({ id: 'P1:A1', componentId: 'P1', role: 'EP1', point: { x: 0, y: 0, z: 0 } })}`,
    `    ${item({ id: 'P1:A2', componentId: 'P1', role: 'EP2', point: { x: 1000, y: 0, z: 0 } })}`,
    `    ${item({ id: 'V1:A1', componentId: 'V1', role: 'EP1', point: { x: 1000, y: 0, z: 0 } })}`,
    `    ${item({ id: 'V1:A2', componentId: 'V1', role: 'EP2', point: { x: 1350, y: 0, z: 0 } })}`,
    `    ${item({ id: 'S1:A1', componentId: 'S1', role: 'SUPPORT', point: { x: 500, y: 0, z: 0 } })}`,
    `  </Anchors>`,
    `  <Ports></Ports>`,
    `  <Segments>`,
    `    ${item({ id: 'P1:SEG', componentId: 'P1', type: 'PIPE_AXIS', startAnchorId: 'P1:A1', endAnchorId: 'P1:A2', bore: 150 })}`,
    `    ${item({ id: 'V1:SEG', componentId: 'V1', type: 'PIPE_AXIS', startAnchorId: 'V1:A1', endAnchorId: 'V1:A2', bore: 150 })}`,
    `  </Segments>`,
    `  <Supports>`,
    `    ${item({ id: 'S1', supportAnchorId: 'S1:A1', supportKind: 'GUIDE', restraint: { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false, gap: 5 }, hostCandidates: [{ componentId: 'P1', segmentId: 'P1:SEG', confidence: 'EXACT_SOURCE' }] })}`,
    `  </Supports>`,
    `</UXML>`
  ].join('\n');

  const uxmlRes = convertInputXmlToRvmAtt(uxml, { filename: 'wired_test.uxml' });
  assert.ok(uxmlRes.audit.graphicMappingProtocol, 'UXML audit exposes graphicMappingProtocol summary');
  assert.equal(uxmlRes.audit.graphicMappingProtocol.defaultSvgView, 'iso_z_up');
  assert.deepEqual(uxmlRes.audit.graphicMappingProtocol.spanContinuityFailures, []);

  const threeScene = createGraphicProtocolPreviewScene(uxmlRes.graphicProtocol.items);
  const bbox = new THREE.Box3().setFromObject(threeScene);
  assert.equal(bbox.isEmpty(), false, 'createGraphicProtocolPreviewScene builds non-empty Three.js scene');

  const svgIso = exportModelToSvg({ model: uxmlRes.model, sourceKind: 'UXML' }, { view: 'iso_z_up' });
  assert.match(svgIso.svg, /<svg[^>]*data-view="iso_z_up"/);
  assert.match(svgIso.svg, /data-family="GUIDE"/);
  assert.match(svgIso.svg, /VALVE_BALL/);
}

// 2. Verify StagedJSON converter wiring on BM_CII sample
{
  const bmCiiJson = createBmCiiManagedStageSampleJson();
  const stagedRes = convertManagedStageJsonToRvmAtt(bmCiiJson, { filename: 'BM_CII_INPUT_managed_stage.json' });
  assert.ok(stagedRes.audit.graphicMappingProtocol, 'StagedJSON audit exposes graphicMappingProtocol summary');
  assert.ok(stagedRes.audit.graphicMappingProtocol.totalItems >= 40);
  assert.deepEqual(stagedRes.audit.graphicMappingProtocol.spanContinuityFailures, []);

  const svgPlan = exportModelToSvg({
    profile: stagedRes.profile,
    sourceContract: stagedRes.sourceContract,
    sourceKind: 'stagedJson'
  }, { view: 'plan_xz' });
  assert.match(svgPlan.svg, /<svg[^>]*data-view="plan_xz"/);
}

// 3. Browser E2E test for live UI Export SVG / Preview SVG / Protocol 3D toggle
if (chromium) {
  const chromeCandidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  const executablePath = chromeCandidates.find((p) => fs.existsSync(p));
  const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.uxml': 'application/xml; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
  };
  const rootDir = process.cwd();
  const server = http.createServer(async (req, res) => {
    const cleanUrl = String(req.url || '/').split('?')[0];
    const relPath = cleanUrl === '/' ? 'index.html' : decodeURIComponent(cleanUrl).replace(/^\/+/, '');
    const filePath = path.resolve(rootDir, relPath);
    if (!filePath.startsWith(path.resolve(rootDir))) { res.writeHead(403); res.end(); return; }
    const data = await fs.promises.readFile(filePath).catch(() => null);
    if (!data) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await routePinnedBrowserDependencies(page);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__) && Boolean(document.getElementById('loadUxmlSampleBtn')), null, { timeout: 20000 });
    await page.click('#loadUxmlSampleBtn');
    await page.waitForFunction(() => !document.getElementById('downloadSvgBtn')?.disabled, null, { timeout: 20000 });

    await page.selectOption('#exportSvgViewSelect', 'plan_xy');
    await page.click('#previewSvgBtn');
    await page.waitForSelector('#svgPreviewDialog[open] #svgPreviewStage svg', { timeout: 10000 });
    await page.selectOption('#svgModalViewSelect', 'iso_z_up');
    const modalTitle = await page.textContent('#svgPreviewTitle');
    assert.match(modalTitle, /iso_z_up/);
    await page.selectOption('#svgModalSheetModeSelect', 'drawing');
    await page.waitForSelector('#svgPreviewStage svg[data-sheet-mode="drawing"] [data-role="TITLE_BLOCK"]', { timeout: 10000 });
    await page.check('#svgModalIsonoteCheck');
    await page.waitForSelector('#svgPreviewStage svg [data-role="ISONOTE_LABEL"]', { timeout: 10000 });
    await page.check('#svgModalDimensionsCheck');
    await page.waitForSelector('#svgPreviewStage svg [data-role="LENGTH_DIMENSION"]', { timeout: 10000 });
    const [sheetDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#svgModalDownloadSheetBtn')
    ]);
    assert.match(sheetDl.suggestedFilename(), /^WT01_C2_iso_z_up_sheet\.svg$/);
    const sheetContent = fs.readFileSync(await sheetDl.path(), 'utf8');
    assert.match(sheetContent, /data-role="BOM_TABLE"/);
    assert.match(sheetContent, /data-role="SUPPORT_SCHEDULE_TABLE"/);
    assert.match(sheetContent, /data-layer="ISONOTE_LABELS"/);
    assert.match(sheetContent, /data-layer="LENGTH_DIMENSIONS"/);
    await page.uncheck('#svgModalIsonoteCheck');
    await page.uncheck('#svgModalDimensionsCheck');
    await page.click('#svgModalCloseBtn');

    const [svgDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#downloadSvgBtn')
    ]);
    assert.match(svgDl.suggestedFilename(), /^WT01_C2_iso_z_up\.svg$/);
    const svgContent = fs.readFileSync(await svgDl.path(), 'utf8');
    assert.match(svgContent, /^<svg[^>]*data-schema="SvgGraphicAdapter\.v1"/);

    await page.click('#toggleProtocol3dBtn');
    await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.protocolThreeScene && document.getElementById('runtimeStatus')?.textContent === 'Protocol 3D active', null, { timeout: 10000 });

    // Select popupRequired support S-06:SUPPORT in Protocol 3D and resolve it inline via #propertiesBody
    const popupBefore = await page.evaluate(() => {
      const api = window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__;
      const root = window.__viewerApi?.getModelRoot?.();
      let found = null;
      root?.traverse?.((obj) => {
        if (!found && obj.userData?.TYPE === 'SUPPORT_RESTRAINT' && obj.userData?.popupRequired) found = obj;
      });
      if (found) window.__viewerApi.selectObject(found);
      return api?.getActiveArtifact?.()?.audit?.graphicMappingProtocol?.popupRequiredCount;
    });
    assert.equal(popupBefore, 1);
    await page.waitForSelector('#propertiesBody [data-support-resolver-panel="1"][open] button[data-resolved-family="REST"]', { timeout: 10000 });
    await Promise.all([
      page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.audit?.graphicMappingProtocol?.popupRequiredCount === 0, null, { timeout: 15000 }),
      page.click('#propertiesBody [data-support-resolver-panel="1"] button[data-resolved-family="REST"]')
    ]);
    await page.waitForSelector('#propertiesBody [data-support-override-reset="1"]', { timeout: 10000 });
    const runtimeAfterOverride = await page.textContent('#runtimeStatus');
    assert.match(runtimeAfterOverride, /Protocol 3D active|Support override applied/);

    await page.click('#toggleProtocol3dBtn');
    await page.waitForFunction(() => document.getElementById('runtimeStatus')?.textContent === 'RVM preview restored', null, { timeout: 10000 });

    // Download GLB for WT01_C2.uxml and verify glTF 2.0 header & 0.001m root scale
    assert.equal(await page.isDisabled('#downloadGlbBtn'), false);
    const [uxmlGlbDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#downloadGlbBtn')
    ]);
    assert.match(uxmlGlbDl.suggestedFilename(), /^WT01_C2\.glb$/);
    const uxmlGlbBytes = fs.readFileSync(await uxmlGlbDl.path());
    const uxmlGlbDv = new DataView(uxmlGlbBytes.buffer, uxmlGlbBytes.byteOffset, uxmlGlbBytes.byteLength);
    assert.equal(uxmlGlbDv.getUint32(0, true), 0x46546c67);
    const uxmlJsonChunk = JSON.parse(new TextDecoder().decode(uxmlGlbBytes.subarray(20, 20 + uxmlGlbDv.getUint32(12, true))));
    const scaleNode = (uxmlJsonChunk.nodes || []).find((n) => n.name === 'GLB_UNIT_SCALE_ROOT');
    assert.ok(scaleNode);
    // The root also stands the Z-up model on glTF's Y axis, so the scale is the length of each column.
    const column = (i) => Math.hypot(...scaleNode.matrix.slice(i * 4, i * 4 + 3));
    (scaleNode.scale || [column(0), column(1), column(2)]).forEach((value) => assert.ok(Math.abs(value - 0.001) < 1e-12));
    if (scaleNode.matrix) assert.ok(Math.abs(scaleNode.matrix[9] - 0.001) < 1e-12, 'source +Z must point along glTF +Y');

    // Labels follow the camera on screen; the file must not depend on it, nor lose the labels the viewer hides.
    const glbWhileLabelsMove = await page.evaluate(async () => {
      const api = window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__;
      // Label images are encoded in parallel and land in any order, so compare the size and the node tree.
      const contents = async () => {
        const { buffer, byteLength } = await api.exportActiveGlb();
        const json = new Uint8Array(buffer, 20, new DataView(buffer).getUint32(12, true));
        const { nodes, meshes, images = [] } = JSON.parse(new TextDecoder().decode(json));
        return JSON.stringify({ byteLength, nodes, meshes, images: images.length });
      };
      const before = await contents();
      const scene = api.getActiveArtifact().previewScene;
      let hidden = 0;
      scene.traverse((object) => { if (/^NODE_LABEL_/.test(object.name)) { object.visible = false; object.position.x += 500; hidden += 1; } });
      return { hidden, same: before === await contents() };
    });
    assert.ok(glbWhileLabelsMove.hidden > 0);
    assert.equal(glbWhileLabelsMove.same, true, 'GLB must not depend on the viewer camera');

    // Load BM_CII StagedJSON and verify GLB download works too (and overrides from previous model cleared)
    await page.click('#loadSampleBtn');
    await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceKind?.() === 'stagedJson' && !document.getElementById('downloadGlbBtn')?.disabled, null, { timeout: 25000 });
    const smwClose = page.locator('#supportMappingIsonoteDialog[open] [data-smw-close]');
    if (await smwClose.count()) {
      await smwClose.first().click();
    } else {
      await page.waitForTimeout(300);
      if (await smwClose.count()) await smwClose.first().click();
    }
    const clearedOverrides = await page.evaluate(() => Object.keys(window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__.getSupportOverrides()));
    assert.deepEqual(clearedOverrides, []);
    const [stagedGlbDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#downloadGlbBtn')
    ]);
    assert.match(stagedGlbDl.suggestedFilename(), /^BM_CII_INPUT_managed_stage\.glb$/);
    const stagedGlbBytes = fs.readFileSync(await stagedGlbDl.path());
    assert.equal(new DataView(stagedGlbBytes.buffer, stagedGlbBytes.byteOffset, stagedGlbBytes.byteLength).getUint32(0, true), 0x46546c67);

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    server.close();
  }
}

console.log(`graphic-mapping-wiring.test.mjs: unit checks passed; browser checks ${chromium ? 'passed' : 'NOT RUN (set PLAYWRIGHT_MODULE_PATH)'}`);
