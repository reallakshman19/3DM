import {
  CONTROLLER_SCHEMA,
  MANAGED_STAGE_SCHEMA,
  MANAGED_STAGE_PROFILE,
  managedStageUiState,
  basenameWithoutExtension,
  log,
  setStatus,
  setConversionStatus,
  updateInputStatus,
  downloadBlob
} from './managed-stage-ui-state.js';
import { getManagedStageRuntimeModules, getUxmlRuntimeModules } from './managed-stage-ui-runtime-modules.js';
import {
  syncPreviewModeButtons,
  showManagedStagePreview,
  toggleProtocol3dViewport
} from './managed-stage-ui-preview.js';
import {
  installBrowserCylinderCode8PilotPanel,
  updatePilotStatusForActiveSource,
  runBrowserCylinderCode8PilotExport,
  runBrowserPipeBendPilotExport,
  runBrowserPipeBendFlangePilotExport,
  runBrowserValvePilotExport,
  runBrowserExportV2FullPilotPackage,
  runBrowserSupportMarkerPilotExport,
  getBrowserCylinderCode8PilotActionModel,
  getBrowserPipeBendPilotActionModel,
  getBrowserPipeBendFlangePilotActionModel,
  getBrowserValvePilotActionModel
} from './managed-stage-ui-pilot-exports.js';
import {
  exportActiveUxmlXml,
  downloadActiveUxmlXml,
  renderActiveGraphicSvg,
  exportActiveGlbBuffer,
  downloadActiveGlb,
  downloadActiveGraphicSvg,
  openActiveSvgPreviewDialog
} from './managed-stage-ui-exports.js';
import {
  buildManagedStageVisibleDiagnostics,
  updateDrawerSummary,
  updateUxmlUiSummary,
  updateManagedStageDiagnosticsPanel,
  logManagedStageSummary,
  logManagedStagePreviewCoordinateAudit,
  logManagedStageVisibleDiagnostics,
  showManagedStageAuditWarnings
} from './managed-stage-ui-summary.js';

const ACCEPTED_PICKER_FORMATS = '.uxml,.uxml.json,.json,.jscon,application/xml,text/xml,application/json';

const NON_BLOCKING_MANAGED_STAGE_AUDIT_PATTERNS = Object.freeze([
  '^expected skipped support records:',
  '^expected support records emitted to RVM:',
  '^expected support RVM primitive count:',
  '^expected topology component count:',
  '^expected topology geometry component count:',
  '^expected topology support count:',
  '^expected explicit BEND record count:',
  '^expected explicit BEND detail count:',
  '^expected missing explicit BEND detail count:',
  '^expected synthetic 1.5D trim blocked count:',
  '^expected support association-only count:',
  '^expected support topology blocked count:',
  '^expected support continuity edge count:',
  '^expected support inline face count:',
  '^expected code 1 pyramid primitives:',
  '^expected code 4 torus primitives:',
  '^expected code 8 cylinder primitives:',
  '^expected CNTB count:',
  '^expected PRIM count:'
]);

const BM_CII_STAGED_JSON_EXPECTATIONS = Object.freeze({
  geometryComponents: 40,
  supportRecordsSkippedFromGeometry: 12,
  supportRecordsEmittedToRvm: 12,
  supportRvmPrimitiveCount: 34,
  topologyComponentCount: 52,
  topologyGeometryComponentCount: 40,
  topologySupportCount: 12,
  explicitBendRecordCount: 7,
  explicitBendDetailCount: 7,
  missingExplicitBendDetailCount: 0,
  synthetic1p5DTrimBlockedCount: 7,
  supportAssociationOnlyCount: 12,
  supportTopologyBlockedCount: 0,
  supportContinuityEdgeCount: 0,
  supportInlineFaceCount: 0,
  primitiveCodeCounts: { 1: 0, 4: 0, 8: 149 },
  code1: 0,
  cntbCount: 56,
  primCount: 149,
  supportMaxGlyphExtentMm: 100,
  supportMaxClusterOffsetMm: 30,
  supportMaxPrimitiveSpanMm: 60,
  supportMaxBarRadiusMm: 3,
  forbiddenPrimitiveCodesPresent: [],
  nonBlockingAuditIssuePatterns: NON_BLOCKING_MANAGED_STAGE_AUDIT_PATTERNS
});

let activeLoadSeq = 0;

let isConverting = false;

let displayReconvertTimer = null;

installManagedStageJsonUi();

export function installManagedStageJsonUi() {
  if (window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.schema === CONTROLLER_SCHEMA) {
    return window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__;
  }

  const modelFileInput = ensureUnifiedModelFileInput();
  ensureUnifiedDropZone(modelFileInput);
  const button = ensureUnifiedModelButton(document.querySelector('.input-primary-actions'), modelFileInput);
  if (button && button.dataset.managedStageJsonUiBound !== '1') {
    button.dataset.managedStageJsonUiBound = '1';
    button.addEventListener('click', () => modelFileInput.click());
  }
  modelFileInput.addEventListener('change', onUnifiedModelFileChange, true);

  installManagedStageButtonInterceptors(modelFileInput);
  installConversionDisplayControls();
  installBrowserCylinderCode8PilotPanel();
  installSupportResolutionUiBridge();
  const api = {
    schema: CONTROLLER_SCHEMA,
    loadText: loadUnifiedSourceText,
    loadFile: loadUnifiedSourceFile,
    getActiveArtifact: () => managedStageUiState.artifact,
    getActiveSourceText: () => managedStageUiState.sourceText,
    getActiveSourceName: () => managedStageUiState.sourceName,
    getActiveSourceKind: () => managedStageUiState.sourceKind,
    getConversionDisplayOptions: readConversionDisplayOptions,
    getSupportOverrides: () => ({ ...managedStageUiState.supportOverrides }),
    applySupportOverride: (detail) => applySupportOverrideAndReconvert(detail),
    clearSupportOverrides: () => clearAllSupportOverridesAndReconvert(),
    reconvertActiveModel: () => (managedStageUiState.sourceText
      ? loadUnifiedSourceText(managedStageUiState.sourceText, managedStageUiState.sourceName || 'model.uxml', { preserveSupportOverrides: true, preserveProtocol3d: managedStageUiState.protocol3dActive })
      : Promise.resolve(null)),
    isConverting: () => isConverting,
    getPilotActionModel: getBrowserCylinderCode8PilotActionModel,
    getPipeBendPilotActionModel: getBrowserPipeBendPilotActionModel,
    getPipeBendFlangePilotActionModel: getBrowserPipeBendFlangePilotActionModel,
    getValvePilotActionModel: getBrowserValvePilotActionModel,
    exportActiveSvg: (view, options) => renderActiveGraphicSvg(view, options),
    downloadActiveSvg: (view, options) => downloadActiveGraphicSvg(view, options),
    previewActiveSvg: (view, options) => openActiveSvgPreviewDialog(view, options),
    exportActiveGlb: (options) => exportActiveGlbBuffer(options),
    downloadActiveGlb: (options) => downloadActiveGlb(options),
    exportActiveUxml: (options) => exportActiveUxmlXml(options),
    downloadActiveUxml: (options) => downloadActiveUxmlXml(options),
    toggleProtocol3dPreview: (forceState) => toggleProtocol3dViewport(forceState),
    generateCylinderCode8PilotExport: () => runBrowserCylinderCode8PilotExport(true),
    generatePipeBendPilotExport: () => runBrowserPipeBendPilotExport(true),
    generatePipeBendFlangePilotPackage: () => runBrowserPipeBendFlangePilotExport(true),
    generateCompleteRvmPackage: () => runBrowserExportV2FullPilotPackage(true),
    generatePipeBendFlangeValvePilotPackage: () => runBrowserValvePilotExport(true),
    generateSupportMarkerPilotPackage: () => runBrowserSupportMarkerPilotExport(true),
    clear: clearManagedStagePreview
  };
  window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__ = api;
  window.dispatchEvent(new CustomEvent('viewer:managed-stage-json-ui-ready', { detail: { schema: CONTROLLER_SCHEMA } }));
  return api;
}

function ensureUnifiedModelFileInput() {
  const input = document.getElementById('xmlFile');
  if (!input) throw new Error('Managed-stage JSON UI cannot find #xmlFile');
  input.accept = ACCEPTED_PICKER_FORMATS;
  input.setAttribute('aria-label', 'Choose UXML or StagedJSON');
  input.dataset.acceptsManagedStageJson = 'true';
  input.dataset.acceptsUxml = 'true';
  return input;
}

function ensureUnifiedDropZone(input) {
  const drop = input.closest('.file-drop');
  if (!drop) return;
  drop.title = 'Choose native UXML (.uxml / .uxml.json) or StagedJSON (.json / .jscon)';
  drop.setAttribute('aria-label', 'Choose UXML or StagedJSON');
  const span = drop.querySelector('span');
  if (span) span.textContent = 'Choose UXML or StagedJSON';
}

function ensureUnifiedModelButton() {
  const existing = document.getElementById('loadUnifiedModelFileBtn');
  if (existing) existing.remove();
  return null;
}

function onUnifiedModelFileChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  loadUnifiedSourceFile(file).catch((error) => {
    log(`ERROR load failed (${file.name}): ${error?.message || error}`);
  });
}

function snapshotState() {
  return {
    sourceKind: managedStageUiState.sourceKind,
    sourceTransport: managedStageUiState.sourceTransport,
    sourceText: managedStageUiState.sourceText,
    sourceName: managedStageUiState.sourceName,
    basename: managedStageUiState.basename,
    artifact: managedStageUiState.artifact,
    modelRoot: managedStageUiState.modelRoot,
    protocol3dActive: Boolean(managedStageUiState.protocol3dActive),
    supportOverrides: { ...(managedStageUiState.supportOverrides || {}) }
  };
}

function restoreState(snapshot) {
  managedStageUiState.sourceKind = snapshot.sourceKind;
  managedStageUiState.sourceTransport = snapshot.sourceTransport;
  managedStageUiState.sourceText = snapshot.sourceText;
  managedStageUiState.sourceName = snapshot.sourceName;
  managedStageUiState.basename = snapshot.basename;
  managedStageUiState.artifact = snapshot.artifact;
  managedStageUiState.modelRoot = snapshot.modelRoot;
  managedStageUiState.protocol3dActive = Boolean(snapshot.protocol3dActive);
  managedStageUiState.supportOverrides = { ...(snapshot.supportOverrides || {}) };
}

/** Support overrides and the vertical axis answer one source only; support ids repeat from file to file. */
function forgetSourceAnswers() {
  managedStageUiState.supportOverrides = {};
  const upSelect = document.getElementById('inputXmlUpSelect');
  if (upSelect) upSelect.value = 'auto';
}

async function loadUnifiedSourceFile(file) {
  cancelPendingDisplayReconvert();
  const seq = ++activeLoadSeq;
  const prior = snapshotState();
  const sourceName = String(file?.name || 'unnamed');
  isConverting = true;
  setDownloadsDisabledDuringConversion(true);
  updateInputStatus(`Reading ${sourceName}...`);
  setConversionStatus(`Reading ${sourceName}...`);
  setStatus('Converting...');
  window.dispatchEvent(new CustomEvent('viewer:conversion-started', { detail: { sourceName } }));

  try {
    const sourceText = await file.text();
    if (seq !== activeLoadSeq) return null;
    if (sourceText !== prior.sourceText || sourceName !== prior.sourceName) forgetSourceAnswers();
    return await processSourceTextWithSeq(sourceText, sourceName, seq, prior);
  } catch (error) {
    handleLoadFailure(error, sourceName, seq, prior);
    throw error;
  } finally {
    if (seq === activeLoadSeq) isConverting = false;
  }
}

async function loadUnifiedSourceText(sourceText, sourceName = 'BM_CII_INPUT_managed_stage.json', loadOptions = {}) {
  cancelPendingDisplayReconvert();
  const seq = ++activeLoadSeq;
  const prior = snapshotState();
  const isNewSource = sourceText !== prior.sourceText || sourceName !== prior.sourceName;
  if (isNewSource && loadOptions.preserveSupportOverrides !== true) forgetSourceAnswers();
  const keepProtocol3d = Boolean(loadOptions.preserveProtocol3d && prior.protocol3dActive);
  isConverting = true;
  setDownloadsDisabledDuringConversion(true);
  updateInputStatus(`Loading ${sourceName}...`);
  setConversionStatus(`Converting ${sourceName}...`);
  setStatus('Converting...');
  window.dispatchEvent(new CustomEvent('viewer:conversion-started', { detail: { sourceName } }));

  try {
    const artifact = await processSourceTextWithSeq(sourceText, sourceName, seq, prior);
    if (artifact && keepProtocol3d && seq === activeLoadSeq && artifact.graphicProtocol?.items?.length) {
      await toggleProtocol3dViewport(true);
    }
    return artifact;
  } catch (error) {
    handleLoadFailure(error, sourceName, seq, prior);
    throw error;
  } finally {
    if (seq === activeLoadSeq) isConverting = false;
  }
}

async function processSourceTextWithSeq(sourceText, sourceName, seq, prior) {
  const { detectSourceType } = await getUxmlRuntimeModules();
  if (seq !== activeLoadSeq) return null;

  const detected = detectSourceType(sourceText, sourceName);
  if (detected.kind === 'uxml') {
    return await runUxmlConversion(sourceText, sourceName, seq, detected);
  }
  if (detected.kind === 'stagedjson') {
    if (!looksLikeManagedStageJsonSchema(sourceText)) {
      throw new Error(`${sourceName} is JSON, but does not match ${MANAGED_STAGE_SCHEMA} / ${MANAGED_STAGE_PROFILE}.`);
    }
    return await runStagedJsonConversion(sourceText, sourceName, seq, detected);
  }
  if (detected.kind === 'inputxml') {
    return await runInputXmlConversion(sourceText, sourceName, seq, detected);
  }
  if (detected.kind === 'json-invalid') {
    throw new Error(`${sourceName} contains malformed JSON and cannot be imported.`);
  }
  throw new Error(`${sourceName} is not a supported UXML, StagedJSON, or InputXML source (detected: ${detected.label}).`);
}

async function runUxmlConversion(sourceText, sourceName, seq, detected) {
  const nextBasename = basenameWithoutExtension(sourceName, 'uxml_converted');
  setStatus('UXML converting');
  updateInputStatus(`${sourceName} — UXML${detected.transport === 'xml' ? ' (native XML)' : ' (JSON)'}`);
  log(`Loaded UXML ${sourceName} (${sourceText.length.toLocaleString()} chars, transport=${detected.transport})`);

  const { convertInputXmlToRvmAtt, createRvmPreviewScene } = await getUxmlRuntimeModules();
  if (seq !== activeLoadSeq) return null;

  const displayOpts = readConversionDisplayOptions();
  const result = convertInputXmlToRvmAtt(sourceText, {
    filename: sourceName,
    supportScale: displayOpts.supportScale,
    overlayIsonote: displayOpts.overlayIsonote,
    isonoteBoards: displayOpts.overlayIsonote,
    isonoteText: displayOpts.isonoteText,
    supportOverrides: managedStageUiState.supportOverrides
  });
  if (seq !== activeLoadSeq) return null;

  const previewScene = createRvmPreviewScene(result.exportModel, {
    recenter: false,
    sceneName: `${nextBasename}_EXPORTED_RVM_PREVIEW`,
    showIsonoteBoards: true
  });
  previewScene.userData = {
    ...(previewScene.userData || {}),
    TYPE: 'UXML_EXPORTED_RVM_PREVIEW',
    SOURCE_FORMAT: 'UXML',
    sourceKind: 'UXML',
    sourceTransport: detected.transport,
    sourceName,
    componentCount: result.audit?.componentCount || 0,
    supportCount: result.audit?.supportCount || 0,
    primitiveCount: result.audit?.rvmPrimitivePayloadContract?.primitiveCount || 0,
    previewPipeline: 'exported-rvm-export-model-geometry',
    uxmlAudit: result.audit?.uxml || null
  };

  if (seq !== activeLoadSeq) return null;

  managedStageUiState.sourceKind = 'UXML';
  managedStageUiState.sourceTransport = detected.transport;
  managedStageUiState.sourceText = sourceText;
  managedStageUiState.sourceName = sourceName;
  managedStageUiState.basename = nextBasename;
  managedStageUiState.protocol3dActive = false;
  managedStageUiState.artifact = {
    sourceKind: 'UXML',
    sourceTransport: detected.transport,
    sourceText,
    sourceName,
    basename: nextBasename,
    rvm: result.rvm,
    att: result.att,
    audit: result.audit,
    exportModel: result.exportModel,
    graphicProtocol: result.graphicProtocol || null,
    model: result.model,
    previewScene,
    previewPipeline: 'exported-rvm-export-model-geometry'
  };
  previewScene.userData.graphicMappingProtocol = result.audit?.graphicMappingProtocol || null;

  showManagedStagePreview(previewScene, 'uxml-rvm');
  enableManagedStageDownloads('UXML');
  setStatus('UXML RVM ready');
  updateUxmlUiSummary(sourceName, nextBasename, result.audit, detected);
  updatePilotStatusForActiveSource();

  for (const w of result.audit?.uxml?.warnings || []) {
    log(`UXML warning: ${w}`);
  }
  log(
    `UXML RVM ready (${sourceName}): ${result.audit.componentCount} components, `
    + `${result.audit.supportCount} restraints (${result.audit.uxml?.physicalSupportCount ?? result.audit.supportCount} supports), `
    + `${result.audit.primitiveCount} primitives, ${result.audit.rvmBytes} RVM bytes`
  );

  window.dispatchEvent(new CustomEvent('viewer:uxml-loaded', {
    detail: {
      sourceKind: 'UXML',
      sourceTransport: detected.transport,
      sourceName,
      basename: nextBasename,
      audit: result.audit,
      modelRoot: previewScene
    }
  }));
  window.dispatchEvent(new CustomEvent('viewer:conversion-complete', {
    detail: { sourceKind: 'UXML', sourceName, audit: result.audit }
  }));

  return managedStageUiState.artifact;
}

async function runStagedJsonConversion(sourceText, sourceName, seq, detected) {
  const nextBasename = basenameWithoutExtension(sourceName, 'managed-stage');
  setStatus('Managed-stage JSON converting');
  updateInputStatus(`${sourceName} — managed-stage JSON`);
  log(`Loaded managed-stage JSON ${sourceName} (${sourceText.length.toLocaleString()} chars)`);

  const {
    convertManagedStageJsonToRvmAtt,
    createManagedStagePreviewScene,
    buildSupportMarkerGlbObject,
    createRvmPreviewScene
  } = await getManagedStageRuntimeModules();
  if (seq !== activeLoadSeq) return null;

  const displayOpts = readConversionDisplayOptions();
  const options = {
    ...managedStageRvmOptions(sourceName),
    supportScale: displayOpts.supportScale,
    overlayIsonote: displayOpts.overlayIsonote,
    supportOverrides: managedStageUiState.supportOverrides,
    ...(displayOpts.isonoteText ? { isonoteText: displayOpts.isonoteText } : {})
  };
  const result = convertManagedStageJsonToRvmAtt(sourceText, options);
  if (seq !== activeLoadSeq) return null;

  resetSupportBasisToInputXml('managed-stage-file-load');

  let coordinateAuditScene = null;
  let previewAudit = null;
  try {
    coordinateAuditScene = createManagedStagePreviewScene(sourceText, { sourceName, exportModel: result.exportModel });
    replaceManagedStagePreviewSupportMarkers(coordinateAuditScene, result.sourceContract?.supports || [], buildSupportMarkerGlbObject, displayOpts.supportScale);
    previewAudit = coordinateAuditScene.userData?.managedStageCoordinateAudit || null;
  } catch (err) {
    log(`[managed-stage] Coordinate-preservation self-test skipped (non-blocking): ${err?.message || err}`);
  }

  const visibleDiagnostics = buildManagedStageVisibleDiagnostics(result.audit, previewAudit);
  const previewScene = createRvmPreviewScene(result.exportModel, {
    recenter: false,
    sceneName: `${nextBasename}_EXPORTED_RVM_PREVIEW`,
    showIsonoteBoards: true
  });
  previewScene.userData = {
    ...(previewScene.userData || {}),
    TYPE: 'MANAGED_STAGE_EXPORTED_RVM_PREVIEW',
    SOURCE_FORMAT: MANAGED_STAGE_SCHEMA,
    sourceKind: 'stagedJson',
    sourceName,
    geometryComponents: result.audit?.inputCounts?.geometryComponents,
    primitiveCount: result.audit?.rvmPrimitivePayloadContract?.primitiveCount,
    previewPipeline: 'exported-rvm-export-model-geometry',
    coordinatePreservationPipeline: 'raw-managed-stage-json-coordinate-preserving-explicit-bend-topology-gated',
    managedStageCoordinateAudit: previewAudit,
    managedStageVisibleDiagnostics: visibleDiagnostics
  };

  if (seq !== activeLoadSeq) return null;

  managedStageUiState.sourceKind = 'stagedJson';
  managedStageUiState.sourceTransport = detected?.transport || 'json';
  managedStageUiState.sourceText = sourceText;
  managedStageUiState.sourceName = sourceName;
  managedStageUiState.basename = nextBasename;
  managedStageUiState.protocol3dActive = false;
  managedStageUiState.artifact = {
    sourceKind: 'stagedJson',
    sourceText,
    sourceName,
    basename: nextBasename,
    rvm: result.rvm,
    att: result.att,
    audit: result.audit,
    exportModel: result.exportModel,
    graphicProtocol: result.graphicProtocol || null,
    profile: result.profile,
    sourceContract: result.sourceContract,
    previewScene,
    coordinateAuditScene,
    previewPipeline: 'exported-rvm-export-model-geometry',
    coordinatePreservationPipeline: 'raw-managed-stage-json-coordinate-preserving-explicit-bend-topology-gated',
    previewCoordinateAudit: previewAudit,
    visibleDiagnostics
  };
  previewScene.userData.graphicMappingProtocol = result.audit?.graphicMappingProtocol || null;

  showManagedStagePreview(previewScene, 'managed-stage-rvm');
  enableManagedStageDownloads('stagedJson');
  setStatus('Managed-stage RVM ready');
  updateDrawerSummary(result.audit, previewAudit);
  updateManagedStageDiagnosticsPanel(result.audit, previewAudit);
  updatePilotStatusForActiveSource();
  logManagedStageSummary(result.audit);
  logManagedStagePreviewCoordinateAudit(previewAudit);
  logManagedStageVisibleDiagnostics(visibleDiagnostics);
  showManagedStageAuditWarnings(result.audit?.managedStageStrictGate);

  window.dispatchEvent(new CustomEvent('viewer:managed-stage-json-loaded', {
    detail: {
      sourceName,
      sourceText,
      audit: result.audit,
      sourceContract: result.sourceContract,
      supportSourceBasis: result.sourceContract?.supportSourceBasis || result.audit?.supportSourceBasis || null,
      previewCoordinateAudit: previewAudit,
      visibleDiagnostics,
      modelRoot: previewScene
    }
  }));
  window.dispatchEvent(new CustomEvent('viewer:conversion-complete', {
    detail: { sourceKind: 'stagedJson', sourceName, audit: result.audit }
  }));

  return managedStageUiState.artifact;
}

async function runInputXmlConversion(sourceText, sourceName, seq, detected) {
  const nextBasename = basenameWithoutExtension(sourceName, 'inputxml_converted');
  setStatus('InputXML converting');
  updateInputStatus(`${sourceName} — InputXML`);
  log(`Loaded InputXML ${sourceName} (${sourceText.length.toLocaleString()} chars)`);

  const { convertInputXmlToRvmAtt, createRvmPreviewScene } = await getUxmlRuntimeModules();
  if (seq !== activeLoadSeq) return null;

  const displayOpts = readConversionDisplayOptions();
  const overlayToggle = document.getElementById('overlayIsonoteToggle');
  const compatBoards = document.getElementById('isonoteBoards');
  const showBoards = overlayToggle?.dataset?.userTouched === '1'
    ? displayOpts.overlayIsonote
    : (displayOpts.overlayIsonote || Boolean(compatBoards?.checked ?? true));
  const compatIsonoteText = document.getElementById('isonoteText')?.value || '';
  const result = convertInputXmlToRvmAtt(sourceText, {
    filename: sourceName,
    supportScale: displayOpts.supportScale,
    overlayIsonote: displayOpts.overlayIsonote,
    isonoteBoards: showBoards,
    isonoteText: displayOpts.isonoteText || compatIsonoteText,
    sourceUp: displayOpts.sourceUp,
    supportOverrides: managedStageUiState.supportOverrides
  });
  if (seq !== activeLoadSeq) return null;

  const previewScene = createRvmPreviewScene(result.exportModel, {
    recenter: false,
    sceneName: `${nextBasename}_EXPORTED_RVM_PREVIEW`,
    showIsonoteBoards: showBoards
  });
  previewScene.userData = {
    ...(previewScene.userData || {}),
    TYPE: 'INPUTXML_EXPORTED_RVM_PREVIEW',
    SOURCE_FORMAT: 'InputXML',
    sourceKind: 'InputXML',
    sourceName
  };

  if (seq !== activeLoadSeq) return null;

  managedStageUiState.sourceKind = 'InputXML';
  managedStageUiState.sourceTransport = detected?.transport || 'xml';
  managedStageUiState.sourceText = sourceText;
  managedStageUiState.sourceName = sourceName;
  managedStageUiState.basename = nextBasename;
  managedStageUiState.protocol3dActive = false;
  managedStageUiState.artifact = {
    sourceKind: 'InputXML',
    sourceText,
    sourceName,
    basename: nextBasename,
    rvm: result.rvm,
    att: result.att,
    audit: result.audit,
    exportModel: result.exportModel,
    graphicProtocol: result.graphicProtocol || null,
    model: result.model,
    previewScene
  };
  previewScene.userData.graphicMappingProtocol = result.audit?.graphicMappingProtocol || null;

  showManagedStagePreview(previewScene, 'inputxml-rvm');
  enableManagedStageDownloads('InputXML');
  setStatus('InputXML RVM ready');
  const axes = result.audit?.inputXml;
  const upNote = axes?.verticalAxisBasis === 'ASSUMED'
    ? 'The file does not say which way is up: drawn with Y up. Choose the vertical axis if that is wrong.'
    : `Vertical axis ${axes?.verticalAxis || '+Y'}.`;
  setConversionStatus(`InputXML RVM ready — ${result.audit.componentCount} components, ${result.audit.primitiveCount} primitives. ${upNote}`);
  updatePilotStatusForActiveSource();
  for (const warning of result.audit?.inputXml?.warnings || []) log(`InputXML warning: ${warning}`);
  window.dispatchEvent(new CustomEvent('viewer:conversion-complete', {
    detail: { sourceKind: 'InputXML', sourceName, audit: result.audit }
  }));
  return managedStageUiState.artifact;
}

function handleLoadFailure(error, sourceName, seq, prior) {
  if (seq !== activeLoadSeq) return;
  restoreState(prior);
  const rawMessage = error?.message || String(error || 'Unknown error');
  const code = error?.code ? String(error.code) : '';
  const message = code && !rawMessage.includes(code) ? `${code}: ${rawMessage}` : rawMessage;
  updateInputStatus(`Error (${sourceName}): ${message}`, message);
  log(`ERROR (${sourceName}): ${message}`);
  setStatus(code ? `Import blocked (${code})` : 'Import failed');
  const retainedSuffix = prior.artifact ? ` (retained prior export: ${prior.sourceName})` : '';
  setConversionStatus(`Failed (${sourceName}): ${message}${retainedSuffix}`);
  if (prior.artifact) {
    enableManagedStageDownloads(prior.sourceKind);
  } else {
    setDownloadsDisabledDuringConversion(true);
  }
  updatePilotStatusForActiveSource();
  window.dispatchEvent(new CustomEvent('viewer:conversion-failed', { detail: { sourceName, code, message } }));
}

function replaceManagedStagePreviewSupportMarkers(scene, supports, buildSupportMarkerGlbObject, supportScale = 1) {
  const removals = [];
  scene?.traverse?.((object) => { if (object?.userData?.TYPE === 'MANAGED_STAGE_SUPPORT_RESTRAINT_PREVIEW') removals.push(object); });
  for (const object of removals) object.parent?.remove(object);
  if (!Array.isArray(supports) || !supports.length) return;
  for (const support of supports) scene.add(buildSupportMarkerGlbObject(support, { sceneScale: 1, supportScale }));
  scene.userData = { ...(scene.userData || {}), supportMarkerSource: 'contract.supports', supportMarkerCount: supports.length, supportMarkerPolicy: 'SupportMarkerPrimitivePolicy.v1' };
  const audit = scene.userData?.managedStageCoordinateAudit;
  if (audit) {
    audit.supportMarkerSource = 'contract.supports';
    audit.supportMarkerCount = supports.length;
    audit.supportPreviewSelectable = true;
    audit.supportVisualPolicy = { ...(audit.supportVisualPolicy || {}), selectableContract: 'SUPPORT_MARKER', supportPreviewRaycastDisabled: false };
  }
}

function clearManagedStagePreview() {
  cancelPendingDisplayReconvert();
  activeLoadSeq += 1;
  isConverting = false;
  if (managedStageUiState.modelRoot?.parent) managedStageUiState.modelRoot.parent.remove(managedStageUiState.modelRoot);
  managedStageUiState.sourceKind = '';
  managedStageUiState.sourceTransport = '';
  managedStageUiState.sourceText = '';
  managedStageUiState.sourceName = '';
  managedStageUiState.basename = 'managed-stage';
  managedStageUiState.artifact = null;
  managedStageUiState.modelRoot = null;
  managedStageUiState.protocol3dActive = false;
  managedStageUiState.supportOverrides = {};
  setDownloadsDisabledDuringConversion(true);
  updateInputStatus('No file chosen');
  setConversionStatus('Idle — choose UXML, stagedJson, or a sample.');
  updatePilotStatusForActiveSource();
}

function setDownloadsDisabledDuringConversion(disabled) {
  for (const id of ['downloadGlbBtn', 'downloadRvmBtn', 'downloadAttBtn', 'downloadAuditBtn', 'downloadUxmlBtn', 'previewGlbBtn', 'previewRvmBtn', 'downloadSvgBtn', 'previewSvgBtn', 'toggleProtocol3dBtn']) {
    const button = document.getElementById(id);
    if (button) button.disabled = Boolean(disabled);
  }
  for (const id of ['exportSvgViewSelect', 'exportSvgIsonoteCheck', 'exportSvgDimensionsCheck']) {
    const ctrl = document.getElementById(id);
    if (ctrl) ctrl.disabled = Boolean(disabled);
  }
}

function enableManagedStageDownloads(kind = managedStageUiState.sourceKind) {
  if (!managedStageUiState.artifact) {
    setDownloadsDisabledDuringConversion(true);
    return;
  }
  const base = managedStageUiState.basename || 'converted';
  setButton('downloadRvmBtn', false, () => downloadBlob(managedStageUiState.artifact.rvm, `${base}.rvm`, 'application/octet-stream'), `Download ${base}.rvm`);
  setButton('downloadAttBtn', false, () => downloadBlob(managedStageUiState.artifact.att, `${base}.att`, 'text/plain'), `Download ${base}.att`);
  setButton('downloadAuditBtn', false, () => downloadBlob(JSON.stringify(managedStageUiState.artifact.audit, null, 2), `${base}.audit.json`, 'application/json'), `Download ${base}.audit.json`);
  const rvmMode = kind === 'UXML' ? 'uxml-rvm' : (kind === 'ACTUAL_INPUTXML' ? 'inputxml-rvm' : 'managed-stage-rvm');
  setButton('previewRvmBtn', false, () => {
    managedStageUiState.protocol3dActive = false;
    showManagedStagePreview(managedStageUiState.artifact.previewScene, rvmMode);
    setStatus(`${kind || 'RVM'} RVM preview active`);
  }, 'Preview exported RVM 3D view');
  const hasProtocol = Boolean(managedStageUiState.artifact.graphicProtocol?.items?.length);
  setButton('previewSvgBtn', !hasProtocol, () => { openActiveSvgPreviewDialog().catch((err) => log(`SVG preview error: ${err?.message || err}`)); }, 'Preview live orthographic / isometric SVG');
  setButton('downloadSvgBtn', !hasProtocol, () => { downloadActiveGraphicSvg().catch((err) => log(`SVG export error: ${err?.message || err}`)); }, `Download ${base}.svg`);
  setButton('toggleProtocol3dBtn', !hasProtocol, () => { toggleProtocol3dViewport().catch((err) => log(`Protocol 3D preview error: ${err?.message || err}`)); }, 'Toggle GraphicMappingProtocol.v1 Three.js preview');
  for (const id of ['exportSvgViewSelect', 'exportSvgIsonoteCheck', 'exportSvgDimensionsCheck']) {
    const ctrl = document.getElementById(id);
    if (ctrl) ctrl.disabled = !hasProtocol;
  }
  setButton('downloadGlbBtn', false, () => {
    downloadActiveGlb().catch((err) => log(`GLB export error: ${err?.message || err}`));
  }, `Download ${base}.glb (glTF 2.0 metres)`);
  setButton(
    'previewGlbBtn',
    !hasProtocol,
    () => { toggleProtocol3dViewport(true).catch((err) => log(`Protocol 3D preview error: ${err?.message || err}`)); },
    hasProtocol ? 'Preview GraphicMappingProtocol 3D view' : 'Protocol 3D preview unavailable'
  );
  const canExportUxml = Boolean(managedStageUiState.artifact?.model?.rawUxml || managedStageUiState.sourceKind === 'UXML');
  setButton(
    'downloadUxmlBtn',
    !canExportUxml,
    () => { downloadActiveUxmlXml().catch((err) => log(`UXML export error: ${err?.message || err}`)); },
    canExportUxml ? `Download ${base}_normalized.uxml (uxml-axes/1)` : 'Normalized UXML export applies to UXML models'
  );
  syncPreviewModeButtons(managedStageUiState.protocol3dActive);
}

function setButton(id, disabled, onClick, title = '') {
  const button = document.getElementById(id);
  if (!button) return;
  button.disabled = disabled;
  if (title) button.title = title;
  button.__managedAction = onClick || null;
  if (button.dataset.managedCaptureClickBound !== '1') {
    button.dataset.managedCaptureClickBound = '1';
    button.addEventListener('click', (event) => {
      if (button.disabled || !button.__managedAction) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      button.__managedAction();
    }, true);
  }
}

function installManagedStageButtonInterceptors() {
  document.getElementById('loadSampleBtn')?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    loadBundledManagedStageSample().catch((error) => {
      log(`ERROR loading BM_CII stagedJson sample: ${error?.message || error}`);
    });
  }, true);

  document.getElementById('convertBtn')?.addEventListener('click', (event) => {
    if (!managedStageUiState.sourceText) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadUnifiedSourceText(managedStageUiState.sourceText, managedStageUiState.sourceName || 'model.uxml').catch((error) => {
      log(`ERROR reconverting ${managedStageUiState.sourceName}: ${error?.message || error}`);
    });
  }, true);
}

function cancelPendingDisplayReconvert() {
  if (displayReconvertTimer) {
    clearTimeout(displayReconvertTimer);
    displayReconvertTimer = null;
  }
}

function readConversionDisplayOptions() {
  const rawScale = Number(document.getElementById('supportScaleInput')?.value ?? document.getElementById('supportScaleRange')?.value ?? 1);
  const supportScale = Number.isFinite(rawScale) && rawScale > 0 ? Math.min(10, Math.max(0.1, rawScale)) : 1;
  const overlayToggle = document.getElementById('overlayIsonoteToggle');
  const overlayIsonote = Boolean(overlayToggle?.checked);
  const isonoteText = String(document.getElementById('overlayIsonoteText')?.value || '').trim();
  const chosenUp = document.getElementById('inputXmlUpSelect')?.value;
  const sourceUp = chosenUp === '+Y' || chosenUp === '+Z' ? chosenUp : null;
  return { supportScale, overlayIsonote, isonoteText, sourceUp };
}

function installConversionDisplayControls() {
  const rangeEl = document.getElementById('supportScaleRange');
  const numEl = document.getElementById('supportScaleInput');
  const overlayEl = document.getElementById('overlayIsonoteToggle');
  const noteEl = document.getElementById('overlayIsonoteText');

  const scheduleReconvert = () => {
    if (!managedStageUiState.sourceText) return;
    cancelPendingDisplayReconvert();
    const expectedSeq = activeLoadSeq;
    const expectedSource = managedStageUiState.sourceText;
    displayReconvertTimer = setTimeout(() => {
      displayReconvertTimer = null;
      if (isConverting || expectedSeq !== activeLoadSeq || !managedStageUiState.sourceText || managedStageUiState.sourceText !== expectedSource) {
        return;
      }
      loadUnifiedSourceText(managedStageUiState.sourceText, managedStageUiState.sourceName || 'model.uxml').catch((error) => {
        log(`ERROR updating view (${managedStageUiState.sourceName}): ${error?.message || error}`);
      });
    }, 120);
  };

  if (rangeEl && numEl && rangeEl.dataset.boundDisplay !== '1') {
    rangeEl.dataset.boundDisplay = '1';
    rangeEl.addEventListener('input', () => {
      numEl.value = rangeEl.value;
    });
    rangeEl.addEventListener('change', () => {
      numEl.value = rangeEl.value;
      scheduleReconvert();
    });
    numEl.addEventListener('change', () => {
      const val = Number(numEl.value);
      const clamped = Number.isFinite(val) && val > 0 ? Math.min(10, Math.max(0.1, val)) : 1;
      numEl.value = String(clamped);
      rangeEl.value = String(Math.min(4, Math.max(0.2, clamped)));
      scheduleReconvert();
    });
  }

  if (overlayEl && overlayEl.dataset.boundDisplay !== '1') {
    overlayEl.dataset.boundDisplay = '1';
    overlayEl.addEventListener('change', () => {
      overlayEl.dataset.userTouched = '1';
      const compat = document.getElementById('isonoteBoards');
      if (compat && managedStageUiState.sourceKind === 'InputXML') {
        compat.checked = overlayEl.checked;
      }
      scheduleReconvert();
    });
  }

  const upEl = document.getElementById('inputXmlUpSelect');
  if (upEl && upEl.dataset.boundDisplay !== '1') {
    upEl.dataset.boundDisplay = '1';
    upEl.addEventListener('change', () => {
      if (managedStageUiState.sourceKind === 'InputXML') scheduleReconvert();
    });
  }

  if (noteEl && noteEl.dataset.boundDisplay !== '1') {
    noteEl.dataset.boundDisplay = '1';
    noteEl.addEventListener('change', () => {
      if (overlayEl && noteEl.value.trim() && !overlayEl.checked) {
        overlayEl.checked = true;
      }
      scheduleReconvert();
    });
  }
}

function installSupportResolutionUiBridge() {
  if (document.documentElement.dataset.supportResolutionBridgeBound === '1') return;
  document.documentElement.dataset.supportResolutionBridgeBound = '1';

  document.addEventListener('click', (event) => {
    const button = event.target?.closest?.('button[data-support-override-btn="1"]');
    if (!button) return;
    const propsBody = document.getElementById('propertiesBody');
    if (propsBody && !propsBody.contains(button)) return;
    event.preventDefault();
    event.stopPropagation();
    const detail = {
      key: button.dataset.overrideKey || '',
      markerId: button.dataset.markerId || '',
      nodeId: button.dataset.nodeId || '',
      resolvedSign: button.dataset.resolvedSign || '',
      resolvedAxis: button.dataset.resolvedAxis || '',
      resolvedFamily: button.dataset.resolvedFamily || '',
      reset: button.dataset.supportOverrideReset === '1'
    };
    window.dispatchEvent(new CustomEvent('viewer:support-resolution-override', { detail }));
  }, true);

  window.addEventListener('viewer:support-resolution-override', (event) => {
    applySupportOverrideAndReconvert(event.detail).catch((err) => {
      log(`Support override error: ${err?.message || err}`);
    });
  });
}

function resolveOverrideKeyFromDetail(detail = {}) {
  const candidates = [detail.key, detail.overrideKey, detail.markerId, detail.id, detail.nodeId ? `node:${detail.nodeId}` : ''];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s) return s;
  }
  return '';
}

function findMatchingSupportSceneObject(root, detail = {}) {
  if (!root || typeof root.traverse !== 'function') return null;
  const targets = [detail.key, detail.overrideKey, detail.markerId, detail.id]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  let matched = null;
  root.traverse((obj) => {
    if (matched) return;
    const d = obj.userData || {};
    if (d.TYPE !== 'SUPPORT_RESTRAINT' && d.TYPE !== 'SUPPORT_MARKER') return;
    const objKeys = [d.OVERRIDE_KEY, d.PHYSICAL_SUPPORT_ID, d.SUPPORT_MARKER_ID, d.supportMarkerId, d.ID, d.id, d.COMPONENT_ID, d.node ? `node:${d.node}` : '', d.NODE ? `node:${d.NODE}` : '']
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    if (targets.some((t) => objKeys.includes(t))) matched = obj;
    else if (detail.nodeId && (String(d.NODE || d.node || d.nodeId || '') === String(detail.nodeId))) matched = obj;
  });
  return matched;
}

async function applySupportOverrideAndReconvert(detail = {}) {
  const key = resolveOverrideKeyFromDetail(detail);
  if (!key) return null;
  const nextOverrides = { ...(managedStageUiState.supportOverrides || {}) };
  if (detail.reset) {
    delete nextOverrides[key];
    if (detail.markerId) delete nextOverrides[detail.markerId];
    if (detail.nodeId) delete nextOverrides[`node:${detail.nodeId}`];
  } else {
    const prev = nextOverrides[key] || {};
    nextOverrides[key] = {
      key,
      markerId: detail.markerId || prev.markerId || key,
      nodeId: detail.nodeId || prev.nodeId || '',
      resolvedSign: detail.resolvedSign || prev.resolvedSign || '',
      resolvedAxis: detail.resolvedAxis || prev.resolvedAxis || '',
      resolvedFamily: detail.resolvedFamily || prev.resolvedFamily || ''
    };
  }
  managedStageUiState.supportOverrides = nextOverrides;
  if (!managedStageUiState.sourceText) return null;
  const artifact = await loadUnifiedSourceText(managedStageUiState.sourceText, managedStageUiState.sourceName || 'model.uxml', {
    preserveSupportOverrides: true,
    preserveProtocol3d: managedStageUiState.protocol3dActive
  });
  const activeRoot = window.__viewerApi?.getModelRoot?.() || managedStageUiState.modelRoot;
  const targetObj = findMatchingSupportSceneObject(activeRoot, detail);
  if (targetObj && window.__viewerApi?.selectObject) {
    window.__viewerApi.selectObject(targetObj);
  }
  setStatus(detail.reset ? 'Support override cleared' : 'Support override applied');
  log(`${detail.reset ? 'Cleared' : 'Applied'} support override for ${key}${detail.resolvedFamily ? ` family=${detail.resolvedFamily}` : ''}${detail.resolvedSign ? ` sign=${detail.resolvedSign}${detail.resolvedAxis || ''}` : ''}`);
  window.dispatchEvent(new CustomEvent('viewer:support-resolution-applied', {
    detail: { key, detail, supportOverrides: { ...managedStageUiState.supportOverrides } }
  }));
  return artifact;
}

async function clearAllSupportOverridesAndReconvert() {
  managedStageUiState.supportOverrides = {};
  if (!managedStageUiState.sourceText) return null;
  return loadUnifiedSourceText(managedStageUiState.sourceText, managedStageUiState.sourceName || 'model.uxml', {
    preserveSupportOverrides: true,
    preserveProtocol3d: managedStageUiState.protocol3dActive
  });
}

async function loadBundledManagedStageSample() {
  resetSupportBasisToInputXml('bm-cii-bundled-sample');
  const dataModule = await import('./managed-stage-bm-cii-json-sample-data.js').catch(() => null);
  if (typeof dataModule?.createBmCiiManagedStageSampleJson === 'function') {
    const text = dataModule.createBmCiiManagedStageSampleJson();
    const name = dataModule.BM_CII_MANAGED_STAGE_SAMPLE_NAME || 'BM_CII_INPUT_managed_stage.json';
    log(`Loaded bundled ${name} (${text.length.toLocaleString()} chars) via in-memory sample data`);
    return loadUnifiedSourceText(text, name);
  }
  const text = await fetchManagedStageSampleText();
  return loadUnifiedSourceText(text, 'BM_CII_INPUT_managed_stage.json');
}

async function fetchManagedStageSampleText() {
  const candidates = ['./src/BM_CII_INPUT_managed_stage.json', './BM_CII_INPUT_managed_stage.json', './samples/BM_CII_INPUT_managed_stage.json'];
  const failures = [];
  for (const url of candidates) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        log(`Loaded BM_CII stagedJson sample from ${url}`);
        return response.text();
      }
      failures.push(`${url}: HTTP ${response.status}`);
    } catch (error) {
      failures.push(`${url}: ${error?.message || error}`);
    }
  }
  throw new Error(`Unable to load BM_CII_INPUT_managed_stage.json from bundled data or fallback URLs. ${failures.join(' | ')}`);
}

function resetSupportBasisToInputXml(reason = 'managed-stage-load') {
  const select = document.getElementById('supportMode');
  if (select) {
    ensureSupportModeOption(select, 'stagedJson', 'InputXML Basis — use staged InputXML supports');
    if (select.value !== 'stagedJson') {
      select.value = 'stagedJson';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  const supportUi = window.__3D_MARKUP_SUPPORT_SOURCE_UI__;
  if (supportUi && typeof supportUi === 'object') {
    supportUi.sourceMode = 'stagedJson';
    supportUi.activeBasis = 'InputXML Basis';
    supportUi.lastBasisResetReason = reason;
  }
  window.dispatchEvent(new CustomEvent('viewer:support-basis-reset', { detail: { reason, sourceMode: 'stagedJson', activeBasis: 'InputXML Basis' } }));
}

function ensureSupportModeOption(select, value, label) {
  if (Array.from(select.options || []).some((option) => option.value === value)) return;
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label || value;
  select.appendChild(option);
}

function looksLikeManagedStageJsonSchema(sourceText) {
  try {
    const parsed = JSON.parse(sourceText);
    return parsed?.schema === MANAGED_STAGE_SCHEMA && parsed?.profile === MANAGED_STAGE_PROFILE;
  } catch (_) {
    return false;
  }
}

function bmCiiLikeSourceName(name = '') {
  return /BM_CII/i.test(String(name));
}

function managedStageRvmOptions(sourceName = '') {
  return {
    ...(bmCiiLikeSourceName(sourceName) ? { strictAuditExpectations: BM_CII_STAGED_JSON_EXPECTATIONS } : {}),
    excludeBendsWhileProcessingInputXmlBasedJson: true,
    allowManagedStageCode4Elbows: false
  };
}
