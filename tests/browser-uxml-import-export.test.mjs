import {routePinnedBrowserDependencies} from './browser-pinned-dependencies.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE_PATH,
  'playwright',
  path.resolve('../3D_Converters/node_modules/playwright')
].filter(Boolean);

function resolveRvmParserExecutable() {
  const fromEnv = process.env.RVMPARSER_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const probe = spawnSync(whichCmd, ['rvmparser'], { encoding: 'utf8' });
  if (probe.status === 0) {
    const candidate = String(probe.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}
let chromium = null;
for (const candidate of PLAYWRIGHT_CANDIDATES) {
  try {
    ({ chromium } = require(candidate));
    if (chromium) break;
  } catch {
    /* try next */
  }
}
if (!chromium) {
  console.log('browser-uxml-import-export.test.mjs: NOT RUN (set PLAYWRIGHT_MODULE_PATH)');
  process.exit(0);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.uxml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function startStaticServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const cleanUrl = String(req.url || '/').split('?')[0];
      const relPath = cleanUrl === '/' ? 'index.html' : decodeURIComponent(cleanUrl).replace(/^\/+/, '');
      const filePath = path.resolve(rootDir, relPath);
      if (!filePath.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const stat = await fs.promises.stat(filePath).catch(() => null);
      if (!stat || stat.isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const data = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': data.byteLength,
        'Cache-Control': 'no-store'
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err?.message || err));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildNativeFixtureXml(id, p1, p2, odMm = 219.1, bore = 200, units = { coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' }) {
  const item = (obj) => `<Item data="${escapeXml(JSON.stringify(obj))}"/>`;
  return [
    `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">`,
    `  <Units data="${escapeXml(JSON.stringify(units))}"/>`,
    `  <Components>${item({ id, type: 'PIPE', normalizedType: 'PIPE', pipelineRef: 'BR-TEST', bore, boreUnit: units.bore || 'MM', derived: { engineeringGeometry: { odMm, wallThicknessMm: 8.18 } }, anchorIds: [`${id}:A1`, `${id}:A2`], segmentIds: [`${id}:SEG`] })}</Components>`,
    `  <Anchors>${item({ id: `${id}:A1`, componentId: id, role: 'EP1', point: p1 })}${item({ id: `${id}:A2`, componentId: id, role: 'EP2', point: p2 })}</Anchors>`,
    `  <Ports></Ports>`,
    `  <Segments>${item({ id: `${id}:SEG`, componentId: id, type: 'PIPE_AXIS', startAnchorId: `${id}:A1`, endAnchorId: `${id}:A2`, bore, lengthUnit: units.length || 'MM' })}</Segments>`,
    `  <Supports></Supports>`,
    `</UXML>`
  ].join('\n');
}

async function captureDownloadsForClicks(page, selectors) {
  const downloads = [];
  for (const sel of selectors) {
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.click(sel)
    ]);
    const suggested = dl.suggestedFilename();
    const dlPath = await dl.path();
    const bytes = fs.readFileSync(dlPath);
    downloads.push({ selector: sel, filename: suggested, bytes });
  }
  return downloads;
}

const repoRoot = process.cwd();
const externalUrlArg = process.argv.find((a) => a.startsWith('--url='));
const ownedServer = externalUrlArg ? null : await startStaticServer(repoRoot);
const baseUrl = externalUrlArg ? externalUrlArg.slice(6) : ownedServer.url;

const tmpDir = path.join(repoRoot, 'tests', '.tmp-browser-uxml');
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(tmpDir, { recursive: true });

const obliquePath = path.join(tmpDir, 'oblique_picker.uxml');
fs.writeFileSync(obliquePath, buildNativeFixtureXml('OBL1', { x: 1000, y: -500, z: 2000 }, { x: 4000, y: 1500, z: 4500 }, 273.1, 250), 'utf8');

const malformedPath = path.join(tmpDir, 'malformed_bad.uxml');
fs.writeFileSync(malformedPath, '<UXML schemaVersion="uxml-topology-v1"><Components><Item data="{bad json}"/></Components>', 'utf8');

const badUnitPath = path.join(tmpDir, 'bad_unit.uxml');
fs.writeFileSync(badUnitPath, buildNativeFixtureXml('BADU', { x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, 219.1, 200, { coordinates: 'SMOOT', bore: 'MM', length: 'MM' }), 'utf8');

const badMapPath = path.join(tmpDir, 'mirror_axes.uxml');
fs.writeFileSync(badMapPath, [
  `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">`,
  `  <Header data="${escapeXml(JSON.stringify({ axes: { version: 'uxml-axes/1', stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm' }, source: { format: 'X', up: '+Y', map: 'X,Z,Y', plantNorth: null } } }))}"/>`,
  `  <Units data="${escapeXml(JSON.stringify({ coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' }))}"/>`,
  `</UXML>`
].join('\n'), 'utf8');

const inputXmlNoAxesPath = path.join(tmpDir, 'inputxml_no_axes.uxml');
fs.writeFileSync(inputXmlNoAxesPath, [
  `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">`,
  `  <Header data="${escapeXml(JSON.stringify({ createdBy: 'inputxml-to-uxml' }))}"/>`,
  `  <Units data="${escapeXml(JSON.stringify({ coordinates: 'MM', bore: 'MM', length: 'MM', rotation: 'DEGREES' }))}"/>`,
  `  <Sources><Item data="${escapeXml(JSON.stringify({ id: 'S1', format: 'CAESARII_INPUTXML' }))}"/></Sources>`,
  `</UXML>`
].join('\n'), 'utf8');

const firstRacePath = path.join(tmpDir, 'race_first.uxml');
const secondRacePath = path.join(tmpDir, 'race_second_winner.uxml');
fs.writeFileSync(firstRacePath, buildNativeFixtureXml('FIRST', { x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }), 'utf8');
fs.writeFileSync(secondRacePath, buildNativeFixtureXml('SECOND', { x: 100, y: 200, z: 300 }, { x: 1100, y: 200, z: 300 }), 'utf8');

const chromeCandidates = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter((p) => p && fs.existsSync(p));
const browser = await chromium.launch({
  headless: true,
  ...(chromeCandidates.length ? { executablePath: chromeCandidates[0] } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const pageErrors = [];
const consoleErrors = [];

try {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await routePinnedBrowserDependencies(page);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => Boolean(window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__ && window.__3D_MARKUP_UXML_MOCK_SAMPLE__ && window.__viewerApi),
    null,
    { timeout: 30000 }
  );

  console.log('Browser Check 1: Picker label, accept attribute, and Mock UXML button...');
  const pickerMeta = await page.evaluate(() => {
    const input = document.getElementById('xmlFile');
    const dropSpan = document.querySelector('.file-drop span')?.textContent || '';
    const mockBtn = document.getElementById('loadUxmlSampleBtn');
    const mockIcon = mockBtn?.querySelector('svg, i');
    const inputBox = document.querySelector('[data-section="input"]')?.getBoundingClientRect();
    const btnBox = mockBtn?.getBoundingClientRect();
    const supBox = document.querySelector('[data-section="support-mapping"]')?.getBoundingClientRect();
    return {
      accept: input?.getAttribute('accept') || '',
      ariaLabel: input?.getAttribute('aria-label') || '',
      dropSpan,
      mockVisible: Boolean(mockBtn && mockBtn.offsetParent !== null),
      mockText: mockBtn?.textContent?.trim() || '',
      hasIcon: Boolean(mockIcon),
      noOverlap: Boolean(inputBox && btnBox && supBox && btnBox.bottom <= inputBox.bottom + 1 && supBox.top >= inputBox.bottom - 1)
    };
  });
  assert.ok(pickerMeta.accept.includes('.uxml'), `Expected #xmlFile accept to include .uxml, got ${pickerMeta.accept}`);
  assert.equal(pickerMeta.dropSpan, 'Choose UXML or StagedJSON');
  assert.equal(pickerMeta.mockVisible, true, 'Mock UXML button must be visible');
  assert.equal(pickerMeta.hasIcon, true, 'Mock UXML button must have icon');
  assert.equal(pickerMeta.noOverlap, true, 'Mock UXML button must fit cleanly inside input card without overlapping Support Mapping');

  console.log('Browser Check 2: Click Mock UXML button -> WT01_C2.uxml preview + downloads + rvmparser readback...');
  await page.click('#loadUxmlSampleBtn');
  await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.() === 'WT01_C2.uxml', null, { timeout: 15000 });
  const wtStatus = await page.evaluate(() => ({
    inputStatus: document.getElementById('inputStatus')?.textContent || '',
    conversionStatus: document.getElementById('conversionStatus')?.textContent || '',
    sourceKind: window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceKind?.(),
    rootFormat: window.__viewerApi?.getModelRoot?.()?.userData?.SOURCE_FORMAT || '',
    childCount: window.__viewerApi?.getModelRoot?.()?.children?.length || 0,
    objectsText: document.getElementById('componentStatus')?.textContent || '',
    downloadRvmDisabled: document.getElementById('downloadRvmBtn')?.disabled
  }));
  assert.ok(wtStatus.inputStatus.includes('WT01_C2.uxml') && wtStatus.inputStatus.includes('UXML'));
  assert.ok(wtStatus.conversionStatus.includes('AXES_NOT_STATED'), `Expected AXES_NOT_STATED warning in status, got: ${wtStatus.conversionStatus}`);
  assert.equal(wtStatus.sourceKind, 'UXML');
  assert.equal(wtStatus.rootFormat, 'UXML');
  assert.ok(wtStatus.childCount > 0, 'Expected Three.js preview scene to have children');
  assert.notEqual(wtStatus.objectsText, 'Objects: -', 'Expected viewer statusbar object count updated');
  assert.equal(wtStatus.downloadRvmDisabled, false);

  const wtDownloads = await captureDownloadsForClicks(page, ['#downloadRvmBtn', '#downloadAttBtn', '#downloadAuditBtn', '#downloadUxmlBtn']);
  assert.equal(wtDownloads[0].filename, 'WT01_C2.rvm');
  assert.equal(wtDownloads[1].filename, 'WT01_C2.att');
  assert.equal(wtDownloads[2].filename, 'WT01_C2.audit.json');
  assert.equal(wtDownloads[3].filename, 'WT01_C2.uxml');
  assert.ok(wtDownloads[3].bytes.toString('utf8').includes('uxml-axes/1'), 'Downloaded UXML carries uxml-axes/1 header block');
  assert.ok(wtDownloads[0].bytes.byteLength > 1000, 'Downloaded WT01_C2.rvm must be non-empty');
  assert.ok(wtDownloads[1].bytes.toString('utf8').includes('CADC_Attributes_File'), 'Downloaded WT01_C2.att valid header');
  const wtAudit = JSON.parse(wtDownloads[2].bytes.toString('utf8'));
  assert.equal(wtAudit.componentCount, 25);
  assert.equal(wtAudit.uxml.synthesizedCornerElbowCount, 4);
  assert.equal(wtAudit.uxml.physicalSupportCount, 11);
  assert.equal(wtAudit.uxml.restraintCount, 12);

  // Run independent rvmparser readback on actual browser-downloaded bytes when available!
  const rvmParserPath = resolveRvmParserExecutable();
  if (rvmParserPath) {
    const dlDir = path.join(tmpDir, 'browser-dl');
    fs.mkdirSync(dlDir, { recursive: true });
    fs.writeFileSync(path.join(dlDir, 'WT01_C2.rvm'), wtDownloads[0].bytes);
    fs.writeFileSync(path.join(dlDir, 'WT01_C2.att'), wtDownloads[1].bytes);
    execFileSync(rvmParserPath, [
      `--output-gltf=${path.join(dlDir, 'WT01_C2.glb')}`,
      '--output-gltf-center=false',
      '--output-gltf-rotate-z-to-y=false',
      path.join(dlDir, 'WT01_C2.rvm'),
      path.join(dlDir, 'WT01_C2.att')
    ]);
    assert.ok(fs.statSync(path.join(dlDir, 'WT01_C2.glb')).size > 10000);
  } else {
    console.log('   SKIP: rvmparser executable not found (set RVMPARSER_PATH to enable independent browser binary readback).');
  }

  console.log('Browser Check 2b: Adjust Support Scale (2x) + Overlay ISONOTE -> live canvas & RVM/ATT update...');
  await page.fill('#supportScaleInput', '2');
  await page.dispatchEvent('#supportScaleInput', 'change');
  await page.check('#overlayIsonoteToggle');
  await page.waitForFunction(() => {
    const s = document.getElementById('conversionStatus')?.textContent || '';
    return s.includes('supScale=2x') && s.includes('ISONOTE=11');
  }, null, { timeout: 15000 });
  const updatedCanvas = await page.evaluate(() => {
    const root = window.__viewerApi?.getModelRoot?.();
    let boards = 0;
    let vectorStrokes = 0;
    let snouts = 0;
    let supportHeads = 0;
    let hwRims = 0;
    root?.traverse?.((obj) => {
      if (obj.name?.endsWith('_TEXT_BOARD')) boards += 1;
      if (obj.isMesh && obj.name?.startsWith('ISONOTE_TEXT_')) vectorStrokes += 1;
      if (obj.isMesh && /(_CONICAL_BODY|_WELD_NECK_HUB|_NECK_\d+|_BRANCH_SADDLE|_OLET_SADDLE)$/.test(obj.name || '')) snouts += 1;
      if (obj.isMesh && obj.userData?.primitiveCode === 7 && /_HEAD$/.test(obj.name || '')) supportHeads += 1;
      if (obj.isMesh && /_HW_RIM_\d+$/.test(obj.name || '')) hwRims += 1;
    });
    return { boards, vectorStrokes, snouts, supportHeads, hwRims };
  });
  assert.equal(updatedCanvas.boards, 11, 'Canvas renders all 11 ISONOTE boards when Overlay ISONOTE is enabled');
  assert.ok(updatedCanvas.vectorStrokes >= 300, `Canvas renders 3D ISONOTE_TEXT stroke cylinders (got ${updatedCanvas.vectorStrokes})`);
  assert.ok(updatedCanvas.snouts >= 8, `Canvas renders upgraded snout geometry on UXML fittings (got ${updatedCanvas.snouts})`);
  assert.ok(updatedCanvas.supportHeads >= 28, `Canvas renders code-7 snout support arrowheads (got ${updatedCanvas.supportHeads})`);
  assert.equal(updatedCanvas.hwRims, 12, 'Canvas renders 12-segment valve handwheel rim');
  const scaledDl = await captureDownloadsForClicks(page, ['#downloadRvmBtn', '#downloadAttBtn', '#downloadAuditBtn']);
  const scaledAudit = JSON.parse(scaledDl[2].bytes.toString('utf8'));
  assert.equal(scaledAudit.supportScale, 2);
  assert.equal(scaledAudit.isonoteBoardCount, 11);
  assert.ok(scaledDl[1].bytes.toString('utf8').includes("TYPE := 'ISONOTE_NAME_PLATE'"));
  assert.ok(scaledDl[1].bytes.toString('utf8').includes("TYPE := 'ISONOTE_TEXT'"));
  assert.ok(scaledDl[1].bytes.toString('utf8').includes("SUPPORT_SCALE := '2'"));
  // Ensure unchecking Overlay ISONOTE removes overlays even while #overlayIsonoteText has text
  await page.click('.workflow-isonote-notes summary');
  await page.fill('#overlayIsonoteText', 'S-01: CUSTOM TEST');
  await page.dispatchEvent('#overlayIsonoteText', 'change');
  await page.waitForFunction(() => (window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.audit?.isonoteBoardCount || 0) === 11, null, { timeout: 15000 });
  await page.uncheck('#overlayIsonoteToggle');
  await page.waitForFunction(() => {
    const a = window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.audit;
    return a && a.isonoteBoardCount === 0;
  }, null, { timeout: 15000 });
  await page.fill('#overlayIsonoteText', '');
  await page.fill('#supportScaleInput', '1');
  await page.dispatchEvent('#supportScaleInput', 'change');
  await page.waitForFunction(() => {
    const a = window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.audit;
    return a && a.supportScale === 1 && a.isonoteBoardCount === 0;
  }, null, { timeout: 15000 });

  console.log('Browser Check 3: Upload malformed, bad-unit, mirror-map, & InputXML-without-axes .uxml -> error code shown & prior WT01_C2 export preserved...');
  for (const [badPath, expectedToken] of [
    [malformedPath, 'Error'],
    [badUnitPath, 'Unsupported unit'],
    [badMapPath, 'AXES_MAP_WRONG'],
    [inputXmlNoAxesPath, 'AXES_MISSING_INPUTXML']
  ]) {
    await page.setInputFiles('#xmlFile', badPath);
    await page.waitForFunction(({ fname, token }) => {
      const s = document.getElementById('inputStatus')?.textContent || '';
      return s.includes('Error') && s.includes(fname) && s.includes(token);
    }, { fname: path.basename(badPath), token: expectedToken }, { timeout: 10000 });
    const afterBad = await page.evaluate(() => ({
      activeName: window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.(),
      downloadEnabled: !document.getElementById('downloadRvmBtn')?.disabled
    }));
    assert.equal(afterBad.activeName, 'WT01_C2.uxml', 'Prior valid artifact remains active after invalid import');
    assert.equal(afterBad.downloadEnabled, true, 'Prior download button remains enabled');
  }
  const preservedDownload = await captureDownloadsForClicks(page, ['#downloadRvmBtn']);
  assert.equal(preservedDownload[0].filename, 'WT01_C2.rvm', 'Prior basename preserved after failure');

  console.log('Browser Check 4: Export V2 scoped strictly to StagedJSON (blocked on UXML)...');
  await page.click('#newCorePilotExportPanel summary');
  await page.click('#generateCylinderCode8PilotRvmBtn');
  await page.waitForFunction(() => (document.getElementById('newCorePilotExportStatus')?.textContent || '').includes('scoped to StagedJSON'), null, { timeout: 10000 });

  console.log('Browser Check 5: True overlapping async #xmlFile read race (latest selection wins)...');
  const firstXml = fs.readFileSync(firstRacePath, 'utf8');
  const secondXml = fs.readFileSync(secondRacePath, 'utf8');
  await page.evaluate(({ firstXml, secondXml }) => {
    const input = document.getElementById('xmlFile');
    const makeFile = (text, name, delayMs) => {
      const f = new File([text], name, { type: 'application/xml' });
      if (delayMs > 0) {
        const origText = f.text.bind(f);
        f.text = () => new Promise((resolve) => setTimeout(() => origText().then(resolve), delayMs));
      }
      const dt = new DataTransfer();
      dt.items.add(f);
      return dt.files;
    };
    Object.defineProperty(input, 'files', { configurable: true, writable: true, value: makeFile(firstXml, 'race_first.uxml', 120) });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    setTimeout(() => {
      Object.defineProperty(input, 'files', { configurable: true, writable: true, value: makeFile(secondXml, 'race_second_winner.uxml', 0) });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, 15);
  }, { firstXml, secondXml });
  await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.() === 'race_second_winner.uxml', null, { timeout: 10000 });
  // Wait long enough for slow first file's 120ms timer to finish and confirm it did NOT overwrite winner!
  await page.waitForTimeout(220);
  const raceState = await page.evaluate(() => ({
    activeName: window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.(),
    inputStatus: document.getElementById('inputStatus')?.textContent || ''
  }));
  assert.equal(raceState.activeName, 'race_second_winner.uxml');
  assert.ok(raceState.inputStatus.includes('race_second_winner.uxml'));
  const raceDl = await captureDownloadsForClicks(page, ['#downloadRvmBtn', '#downloadAttBtn']);
  assert.equal(raceDl[0].filename, 'race_second_winner.rvm');
  assert.equal(raceDl[1].filename, 'race_second_winner.att');
  // Restore normal HTMLInputElement.prototype files descriptor for subsequent setInputFiles calls!
  await page.evaluate(() => { delete document.getElementById('xmlFile').files; });

  console.log('Browser Check 6: Real picker upload of oblique_picker.uxml cancels pending displayReconvertTimer...');
  // Trigger a 120ms debounced reconvert right before uploading oblique_picker.uxml; timer must NOT clobber the new upload
  await page.fill('#supportScaleInput', '1.5');
  await page.dispatchEvent('#supportScaleInput', 'change');
  await page.setInputFiles('#xmlFile', obliquePath);
  await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.() === 'oblique_picker.uxml', null, { timeout: 10000 });
  await page.waitForTimeout(220);
  assert.equal(await page.evaluate(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveSourceName?.()), 'oblique_picker.uxml');
  await page.fill('#supportScaleInput', '1');
  await page.dispatchEvent('#supportScaleInput', 'change');
  await page.waitForFunction(() => window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.getActiveArtifact?.()?.audit?.supportScale === 1, null, { timeout: 10000 });
  const oblDl = await captureDownloadsForClicks(page, ['#downloadRvmBtn', '#downloadAttBtn', '#downloadAuditBtn']);
  assert.equal(oblDl[0].filename, 'oblique_picker.rvm');
  assert.equal(oblDl[1].filename, 'oblique_picker.att');
  assert.equal(oblDl[2].filename, 'oblique_picker.audit.json');

  console.log('Browser Check 7: Existing BM_CII StagedJSON workflow + Export V2 works cleanly...');
  await page.click('#loadSampleBtn');
  await page.waitForFunction(() => (document.getElementById('conversionStatus')?.textContent || '').includes('Managed-stage RVM ready'), null, { timeout: 20000 });
  // Pre-existing support-mapping workbench dialog opens automatically after StagedJSON loads; dismiss it before clicking Export buttons.
  const smwClose = page.locator('#supportMappingIsonoteDialog[open] [data-smw-close]');
  if (await smwClose.count()) {
    await smwClose.first().click();
  }
  const bmDl = await captureDownloadsForClicks(page, ['#downloadRvmBtn', '#downloadAttBtn']);
  assert.equal(bmDl[0].filename, 'BM_CII_INPUT_managed_stage.rvm');
  assert.equal(bmDl[1].filename, 'BM_CII_INPUT_managed_stage.att');
  await page.click('#newCorePilotExportPanel summary');
  const [pilotDl] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#generateCylinderCode8PilotRvmBtn')
  ]);
  assert.ok(pilotDl.suggestedFilename().endsWith('.rvm'), `Expected StagedJSON Export V2 RVM download, got ${pilotDl.suggestedFilename()}`);

  assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join(' | ')}`);
  assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join(' | ')}`);
  console.log('✅ All browser Playwright E2E checks passed (0 page/console errors).');
} finally {
  await browser.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  if (ownedServer) ownedServer.server.close();
}
