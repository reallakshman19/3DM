#!/usr/bin/env node
/**
 * Zero-DOM headless batch CLI for converting UXML, StagedJSON, and InputXML
 * files into Navisworks RVM, ATT, audit JSON, and optional SVG / ISO Drawing Sheet.
 *
 * Usage:
 *   node bin/convert.mjs <file-or-dir...> [--out <dir>] [--svg <view>] [--sheet] [--theme dark|light] [--support-scale <num>] [--up y|z] [--strict]
 *
 * Exit codes:
 *   0 — all inputs converted cleanly (or warnings only without --strict)
 *   1 — usage / IO / conversion error
 *   2 — --strict gate failed (popupRequiredCount > 0 or spanContinuityFailures.length > 0,
 *       a restraint not understood, or an InputXML that does not say which way is up)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { detectSourceType } from '../src/source-parser.js';
import { convertInputXmlToRvmAtt } from '../src/rvm-converter.js';
import { convertManagedStageJsonToRvmAtt } from '../src/managed-stage-rvm-converter.js';
import { renderGraphicIrToSvg } from '../src/graphic-mapping/svg-adapter.js';
import { serializeNativeUxmlXml } from '../src/uxml-native-xml.js';

const SUPPORTED_EXTS = ['.uxml', '.json', '.jscon', '.xml'];

function parseArgs(argv) {
  const args = {
    inputs: [],
    outDir: '',
    svgView: '',
    sheet: false,
    isonote: false,
    dimensions: false,
    dimUnit: 'mm',
    theme: 'dark',
    supportScale: 1,
    sourceUp: null,
    writeUxml: false,
    strict: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--out' || token === '-o') {
      args.outDir = String(argv[++i] || '');
    } else if (token.startsWith('--out=')) {
      args.outDir = token.slice('--out='.length);
    } else if (token === '--svg') {
      args.svgView = String(argv[++i] || 'auto');
    } else if (token.startsWith('--svg=')) {
      args.svgView = token.slice('--svg='.length) || 'auto';
    } else if (token === '--sheet') {
      args.sheet = true;
      if (!args.svgView) args.svgView = 'auto';
    } else if (token === '--isonote') {
      args.isonote = true;
      if (!args.svgView) args.svgView = 'auto';
    } else if (token === '--dimensions' || token === '--lengths') {
      args.dimensions = true;
      if (!args.svgView) args.svgView = 'auto';
    } else if (token === '--dim-unit') {
      args.dimUnit = String(argv[++i] || 'mm') === 'm' ? 'm' : 'mm';
    } else if (token.startsWith('--dim-unit=')) {
      args.dimUnit = token.slice('--dim-unit='.length) === 'm' ? 'm' : 'mm';
    } else if (token === '--theme') {
      args.theme = String(argv[++i] || 'dark');
    } else if (token.startsWith('--theme=')) {
      args.theme = token.slice('--theme='.length) || 'dark';
    } else if (token === '--support-scale') {
      args.supportScale = Number(argv[++i]);
    } else if (token.startsWith('--support-scale=')) {
      args.supportScale = Number(token.slice('--support-scale='.length));
    } else if (token === '--up' || token.startsWith('--up=')) {
      const value = String(token === '--up' ? argv[++i] : token.slice('--up='.length)).replace(/^\+/, '').toUpperCase();
      if (value !== 'Y' && value !== 'Z') throw new Error(`Invalid --up value: ${value} (use y or z)`);
      args.sourceUp = `+${value}`;
    } else if (token === '--write-uxml' || token === '--save-uxml') {
      args.writeUxml = true;
    } else if (token === '--strict') {
      args.strict = true;
    } else if (token.startsWith('-')) {
      throw new Error(`Unknown flag: ${token}`);
    } else {
      args.inputs.push(token);
    }
  }

  if (!Number.isFinite(args.supportScale) || args.supportScale <= 0) {
    throw new Error(`Invalid --support-scale value: ${args.supportScale}`);
  }
  return args;
}

function basenameWithoutExtension(filePath) {
  const base = path.basename(filePath);
  if (/\.uxml\.json$/i.test(base)) return base.slice(0, -10);
  return base.replace(/\.[^.]+$/, '') || 'model';
}

async function expandInputFiles(rawInputs) {
  const files = [];
  for (const input of rawInputs) {
    const resolved = path.resolve(input);
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const lower = entry.name.toLowerCase();
        if (lower.endsWith('.audit.json')) continue;
        if (SUPPORTED_EXTS.some((ext) => lower.endsWith(ext))) {
          files.push(path.join(resolved, entry.name));
        }
      }
    } else if (stat.isFile()) {
      files.push(resolved);
    }
  }
  return [...new Set(files)].sort();
}

function printUsage() {
  console.log([
    'Usage: node bin/convert.mjs <file-or-dir...> [options]',
    '',
    'Options:',
    '  --out <dir>            Output directory (defaults to input file directory)',
    '  --svg <view>           Emit SVG (auto, iso_z_up, iso_ne, plan_xy, plan_xz, elev_xz, elev_xy, elev_yz)',
    '  --sheet                Render ISO Drawing Sheet SVG with border, North arrow, BOM, Support table & Title Block',
    '  --isonote              Overlay ISONOTE callout labels on SVG supports',
    '  --dimensions           Overlay true 3D length dimension lines on SVG pipes/components',
    '  --dim-unit <mm|m>      Length dimension unit (default: mm)',
    '  --theme <dark|light>   SVG sheet theme (default: dark)',
    '  --support-scale <num>  Support marker scale multiplier (default: 1)',
    '  --up <y|z>             Vertical axis of an InputXML, when its NORTH does not say it',
    '  --write-uxml           Save normalized .uxml with uxml-axes/1 header',
    '  --strict               Exit code 2 if popupRequiredCount > 0 or spanContinuityFailures.length > 0',
    '                         (also: restraint not understood, or InputXML vertical axis unknown)',
    '  -h, --help             Show this help message'
  ].join('\n'));
}

async function convertSingleFile(filePath, opts) {
  const sourceText = await fs.readFile(filePath, 'utf8');
  const sourceName = path.basename(filePath);
  const base = basenameWithoutExtension(filePath);
  const detected = detectSourceType(sourceText, sourceName);

  let result;
  if (detected.kind === 'stagedjson') {
    result = convertManagedStageJsonToRvmAtt(sourceText, {
      filename: sourceName,
      sourceName,
      supportScale: opts.supportScale,
      warningOnlyManagedStageGates: true,
      nonBlockingGeometryGates: true
    });
  } else if (detected.kind === 'uxml' || detected.kind === 'inputxml') {
    result = convertInputXmlToRvmAtt(sourceText, {
      filename: sourceName,
      sourceName,
      supportScale: opts.supportScale,
      overlayIsonote: opts.isonote,
      isonoteBoards: opts.isonote,
      sourceUp: opts.sourceUp
    });
  } else {
    throw new Error(`Unsupported source kind "${detected.kind}" (${detected.label}) for ${sourceName}`);
  }

  const outDir = opts.outDir ? path.resolve(opts.outDir) : path.dirname(filePath);
  await fs.mkdir(outDir, { recursive: true });

  const rvmPath = path.join(outDir, `${base}.rvm`);
  const attPath = path.join(outDir, `${base}.att`);
  const auditPath = path.join(outDir, `${base}.audit.json`);
  const rvmBytes = result.rvm instanceof ArrayBuffer
    ? Buffer.from(result.rvm)
    : Buffer.from(result.rvm.buffer, result.rvm.byteOffset, result.rvm.byteLength);

  await fs.writeFile(rvmPath, rvmBytes);
  await fs.writeFile(attPath, result.att, 'utf8');
  await fs.writeFile(auditPath, `${JSON.stringify(result.audit, null, 2)}\n`, 'utf8');

  let normalizedUxmlPath = null;
  if (opts.writeUxml && result.model?.rawUxml) {
    normalizedUxmlPath = path.join(outDir, `${base}.normalized.uxml`);
    const uxmlXml = serializeNativeUxmlXml(result.model.rawUxml);
    await fs.writeFile(normalizedUxmlPath, `${uxmlXml}\n`, 'utf8');
  }

  let svgPath = null;
  const gp = result.graphicProtocol;
  if (opts.svgView && gp?.items?.length) {
    const view = opts.svgView === 'auto' ? (gp.defaultSvgView || 'iso_ne') : opts.svgView;
    const sheetMode = opts.sheet ? 'drawing' : 'model-only';
    const svg = renderGraphicIrToSvg(gp.items, {
      view,
      sheetMode,
      showIsonoteLabels: opts.isonote,
      showDimensions: opts.dimensions,
      dimensionUnit: opts.dimUnit,
      theme: opts.theme,
      sourceName,
      worldUp: gp.worldUp,
      width: sheetMode === 'drawing' ? 1188 : 960,
      height: sheetMode === 'drawing' ? 840 : 640
    });
    const suffix = sheetMode === 'drawing' ? '_sheet' : '';
    svgPath = path.join(outDir, `${base}_${view}${suffix}.svg`);
    await fs.writeFile(svgPath, svg, 'utf8');
  }

  const summary = gp?.summary || {};
  const spanFailures = Array.isArray(summary.spanContinuityFailures) ? summary.spanContinuityFailures.length : 0;
  const popupCount = Number(summary.popupRequiredCount || 0);
  const sourceAudit = result.audit?.uxml || result.audit?.inputXml || {};
  const notUnderstoodCount = Number(sourceAudit.notUnderstoodRestraintCount || 0);
  const warnings = Array.isArray(sourceAudit.warnings) ? sourceAudit.warnings : [];
  const upUnknown = sourceAudit.verticalAxisBasis === 'ASSUMED';
  const strictFailed = opts.strict && (spanFailures > 0 || popupCount > 0 || notUnderstoodCount > 0 || upUnknown);

  return {
    sourceName,
    kind: detected.kind,
    rvmBytes: rvmBytes.byteLength,
    outputs: { rvmPath, attPath, auditPath, ...(normalizedUxmlPath ? { normalizedUxmlPath } : {}), ...(svgPath ? { svgPath } : {}) },
    spanFailures,
    popupCount,
    notUnderstoodCount,
    warnings,
    strictFailed
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.inputs.length) {
    printUsage();
    process.exitCode = args.help ? 0 : 1;
    return;
  }

  const files = await expandInputFiles(args.inputs);
  if (!files.length) {
    throw new Error(`No supported input files found in: ${args.inputs.join(', ')}`);
  }

  let anyStrictFailure = false;
  const reports = [];
  for (const filePath of files) {
    const report = await convertSingleFile(filePath, args);
    reports.push(report);
    if (report.strictFailed) anyStrictFailure = true;
    for (const warning of report.warnings) console.warn(`[WARN] ${report.sourceName}: ${warning}`);
    const status = report.strictFailed ? 'STRICT_FAIL' : 'OK';
    console.log(`[${status}] ${report.sourceName} (${report.kind}) rvm=${report.rvmBytes}B popups=${report.popupCount} spanFailures=${report.spanFailures}${report.outputs.svgPath ? ` svg=${path.basename(report.outputs.svgPath)}` : ''}`);
  }

  if (anyStrictFailure) {
    console.error('Strict gate failed: unresolved supports, span continuity failures or an unknown vertical axis detected.');
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(`[convert] ERROR: ${error?.message || error}`);
  process.exitCode = 1;
});
