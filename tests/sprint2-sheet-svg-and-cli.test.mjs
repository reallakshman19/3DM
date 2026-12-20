import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { exportModelToSvg } from '../src/graphic-mapping/model-bridge.js';

// 1. Verify zero internal ?v=bust-cache-* / ?v=phase* queries remain in src/
const staleInternal = [];
function scanSrc(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scanSrc(full);
    else if (full.endsWith('.js') || full.endsWith('.mjs')) {
      const txt = fs.readFileSync(full, 'utf8');
      if (/\.js\?v=(?:bust-cache-|phase\d+-)/.test(txt)) staleInternal.push(path.relative(process.cwd(), full));
    }
  }
}
scanSrc('src');
assert.deepEqual(staleInternal, [], `No internal ?v=bust-cache-*/?v=phase* queries should remain in src/: ${staleInternal.join(', ')}`);

// 2. Verify app-loader.js uses bounded parallel Promise.all batches
const appLoader = fs.readFileSync('src/app-loader.js', 'utf8');
assert.match(appLoader, /const batches = \[/);
assert.match(appLoader, /Promise\.all\(/);

// 3. Verify ISO Drawing Sheet SVG mode + ISONOTE labels + Length dimensions
const uxmlText = fs.readFileSync('samples/WT01_C2.uxml', 'utf8');
const uxmlRes = convertInputXmlToRvmAtt(uxmlText, { sourceName: 'WT01_C2.uxml', overlayIsonote: true });
const sheetDark = exportModelToSvg(
  { model: uxmlRes.model, exportModel: uxmlRes.exportModel, sourceKind: 'UXML', sourceName: 'WT01_C2.uxml' },
  { view: 'iso_z_up', sheetMode: 'drawing', sheetDate: '2026-12-19', showIsonoteLabels: true, showDimensions: true }
);
assert.equal(sheetDark.sheetMode, 'drawing');
assert.match(sheetDark.svg, /data-sheet-mode="drawing"/);
assert.match(sheetDark.svg, /data-role="SHEET_BORDER"/);
assert.match(sheetDark.svg, /data-role="SHEET_MODEL_VIEWPORT"/);
assert.match(sheetDark.svg, /data-role="NORTH_INDICATOR"/);
assert.match(sheetDark.svg, /data-role="BOM_TABLE"/);
assert.match(sheetDark.svg, /data-role="SUPPORT_SCHEDULE_TABLE"/);
assert.match(sheetDark.svg, /data-role="TITLE_BLOCK"/);
assert.match(sheetDark.svg, /data-layer="ISONOTE_LABELS"/);
assert.match(sheetDark.svg, /data-role="ISONOTE_LABEL"/);
assert.match(sheetDark.svg, /S-01 :ISONOTE/);
assert.match(sheetDark.svg, /data-layer="LENGTH_DIMENSIONS"/);
assert.match(sheetDark.svg, /data-role="LENGTH_DIMENSION"/);
assert.match(sheetDark.svg, /\d+ mm/);
assert.match(sheetDark.svg, /WT01_C2\.uxml/);
assert.match(sheetDark.svg, /2026-12-19/);
assert.match(sheetDark.svg, /Popup Required: 1/);

// Verify light theme + metre dimension unit + off-by-default overlays
const sheetLight = exportModelToSvg(
  { model: uxmlRes.model, sourceKind: 'UXML', sourceName: 'WT01_C2.uxml' },
  { view: 'plan_xy', sheetMode: 'drawing', theme: 'light', sheetDate: '2026-12-19', showDimensions: true, dimensionUnit: 'm' }
);
assert.match(sheetLight.svg, /fill="#ffffff"/);
assert.match(sheetLight.svg, /\d+\.\d{2} m/);
assert.doesNotMatch(sheetLight.svg, /data-layer="ISONOTE_LABELS"/);

// 4. Verify headless Node CLI bin/convert.mjs (normal + --strict exit code 2 + StagedJSON exit 0)
const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), '3dm-cli-'));
try {
  // WT01_C2 has 1 popupRequired support (S-06:SUPPORT spring), so without --strict -> exit 0, with --strict -> exit 2
  execFileSync('node', ['bin/convert.mjs', 'samples/WT01_C2.uxml', '--out', tmpOut, '--svg', 'iso_z_up', '--sheet', '--isonote', '--dimensions'], { stdio: 'pipe' });
  for (const name of ['WT01_C2.rvm', 'WT01_C2.att', 'WT01_C2.audit.json', 'WT01_C2_iso_z_up_sheet.svg']) {
    const p = path.join(tmpOut, name);
    assert.ok(fs.existsSync(p), `CLI must emit ${name}`);
    assert.ok(fs.statSync(p).size > 100, `CLI output ${name} must be non-empty`);
  }
  const sheetFromCli = fs.readFileSync(path.join(tmpOut, 'WT01_C2_iso_z_up_sheet.svg'), 'utf8');
  assert.match(sheetFromCli, /data-sheet-mode="drawing"/);
  assert.match(sheetFromCli, /data-layer="ISONOTE_LABELS"/);
  assert.match(sheetFromCli, /data-layer="LENGTH_DIMENSIONS"/);

  const strictRun = spawnSync('node', ['bin/convert.mjs', 'samples/WT01_C2.uxml', '--out', tmpOut, '--strict'], { encoding: 'utf8' });
  assert.equal(strictRun.status, 2, `CLI --strict must exit with code 2 when popupRequiredCount > 0 (got ${strictRun.status}: ${strictRun.stderr})`);
  assert.match(strictRun.stdout, /STRICT_FAIL/);

  // BM_CII StagedJSON has 0 popupRequired & 0 spanContinuityFailures -> --strict exits 0
  const stagedRun = spawnSync('node', ['bin/convert.mjs', 'src/BM_CII_INPUT_managed_stage.json', '--out', tmpOut, '--svg', 'auto', '--strict'], { encoding: 'utf8' });
  assert.equal(stagedRun.status, 0, `BM_CII StagedJSON --strict should pass with exit 0 (got ${stagedRun.status}: ${stagedRun.stderr})`);
  assert.ok(fs.existsSync(path.join(tmpOut, 'BM_CII_INPUT_managed_stage.rvm')));
  assert.ok(fs.existsSync(path.join(tmpOut, 'BM_CII_INPUT_managed_stage_iso_ne.svg')));
} finally {
  fs.rmSync(tmpOut, { recursive: true, force: true });
}

console.log('sprint2-sheet-svg-and-cli.test.mjs: all assertions passed');
