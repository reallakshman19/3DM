import { upAxisOfVector } from './view-up.js';

const CONTROLLER_SCHEMA = 'ManagedStageJsonUiController.v5';
const MANAGED_STAGE_SCHEMA = 'inputxml-managed-stage/v1';
const MANAGED_STAGE_PROFILE = 'AVEVA_JSON_FOR_3D_RVM_VIEWER';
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

const managedStageUiState = {
  sourceKind: '',
  sourceTransport: '',
  sourceText: '',
  sourceName: '',
  basename: 'managed-stage',
  artifact: null,
  modelRoot: null,
  protocol3dActive: false,
  supportOverrides: {}
};

let activeLoadSeq = 0;
let isConverting = false;
let displayReconvertTimer = null;
let managedStageRuntimeModulesPromise = null;
let uxmlRuntimeModulesPromise = null;
let graphicProtocolModulesPromise = null;
let glbExporterModulesPromise = null;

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

function getManagedStageRuntimeModules() {
  if (!managedStageRuntimeModulesPromise) {
    managedStageRuntimeModulesPromise = Promise.all([
      import('./managed-stage-rvm-converter.js'),
      import('./managed-stage-preview-scene-explicit-bend.js'),
      import('./support-marker-primitive-policy.js'),
      import('./rvm-preview.js')
    ]).then(([converter, preview, markerPolicy, rvmPreview]) => ({
      convertManagedStageJsonToRvmAtt: converter.convertManagedStageJsonToRvmAtt,
      createManagedStagePreviewScene: preview.createManagedStagePreviewScene,
      buildSupportMarkerGlbObject: markerPolicy.buildSupportMarkerGlbObject,
      createRvmPreviewScene: rvmPreview.createRvmPreviewScene
    }));
  }
  return managedStageRuntimeModulesPromise;
}

function getUxmlRuntimeModules() {
  if (!uxmlRuntimeModulesPromise) {
    uxmlRuntimeModulesPromise = Promise.all([
      import('./source-parser.js'),
      import('./rvm-converter.js'),
      import('./rvm-preview.js'),
      import('./uxml-native-xml.js')
    ]).then(([sourceParser, rvmConverter, rvmPreview, uxmlNativeXml]) => ({
      detectSourceType: sourceParser.detectSourceType,
      convertInputXmlToRvmAtt: rvmConverter.convertInputXmlToRvmAtt,
      createRvmPreviewScene: rvmPreview.createRvmPreviewScene,
      serializeNativeUxmlXml: uxmlNativeXml.serializeNativeUxmlXml,
      prepareUxmlDocumentForAxesWrite: uxmlNativeXml.prepareUxmlDocumentForAxesWrite
    }));
  }
  return uxmlRuntimeModulesPromise;
}

function getGraphicProtocolModules() {
  if (!graphicProtocolModulesPromise) {
    graphicProtocolModulesPromise = Promise.all([
      import('./graphic-mapping/svg-adapter.js'),
      import('./rvm-preview.js')
    ]).then(([svgAdapter, rvmPreview]) => ({
      renderGraphicIrToSvg: svgAdapter.renderGraphicIrToSvg,
      createGraphicProtocolPreviewScene: rvmPreview.createGraphicProtocolPreviewScene
    }));
  }
  return graphicProtocolModulesPromise;
}

function getGlbExporterModules() {
  if (!glbExporterModulesPromise) {
    glbExporterModulesPromise = import('./glb-scene-exporter.js').then((mod) => ({
      DEFAULT_GLB_SCENE_SCALE: mod.DEFAULT_GLB_SCENE_SCALE,
      exportDefaultThreeSceneToGlbBuffer: mod.exportDefaultThreeSceneToGlbBuffer
    }));
  }
  return glbExporterModulesPromise;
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

function syncPreviewModeButtons(protocol3dActive) {
  const isProtocol = Boolean(protocol3dActive);
  document.getElementById('toggleProtocol3dBtn')?.classList.toggle('active', isProtocol);
  document.getElementById('previewGlbBtn')?.classList.toggle('active', isProtocol);
  document.getElementById('previewRvmBtn')?.classList.toggle('active', Boolean(managedStageUiState.artifact) && !isProtocol);
}

function showManagedStagePreview(previewScene, mode = 'managed-stage-rvm') {
  managedStageUiState.modelRoot = previewScene;
  const upAxis = upAxisOfVector(managedStageUiState.artifact?.graphicProtocol?.worldUp);
  previewScene.userData = { ...(previewScene.userData || {}), upAxis };
  const hint = document.getElementById('hint');
  if (hint) hint.style.display = 'none';
  const api = window.__viewerApi;
  if (api?.setModelRoot) {
    api.setModelRoot(previewScene, { source: CONTROLLER_SCHEMA, mode });
  } else if (window.__3D_MARKUP_VIEWER_RUNTIME__?.scene) {
    const scene = window.__3D_MARKUP_VIEWER_RUNTIME__.scene;
    if (managedStageUiState.modelRoot?.parent === scene) scene.remove(managedStageUiState.modelRoot);
    scene.add(previewScene);
  }
  syncPreviewModeButtons(mode === 'graphic-protocol-3d');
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

function installBrowserCylinderCode8PilotPanel() {
  const host = document.querySelector('[data-section="export"]') || document.querySelector('.input-primary-actions') || document.body;
  const grid = host.querySelector?.('.download-grid') || null;
  installGraphicProtocolSvgPanel(host, grid);
  if (document.getElementById('newCorePilotExportPanel')) return;
  const panel = document.createElement('details');
  panel.id = 'newCorePilotExportPanel';
  panel.className = 'export-v2-menu advanced-pilot-export-panel';
  const valveLabel = window.__3D_MARKUP_EXPORT_V2_FULL_MODEL_ENABLED__ === true
    ? 'Export Full Production Package'
    : 'Export Full Pilot Package';
  panel.innerHTML = `<summary class="export-v2-trigger"><i data-lucide="package-plus"></i><span>Export V2</span></summary><div class="export-v2-menu-list" role="menu" aria-label="Export V2 pilot actions"><button id="generateCylinderCode8PilotRvmBtn" type="button" role="menuitem">Export Cylinders (RVM)</button><button id="generatePipeBendPilotRvmBtn" type="button" role="menuitem">Export Pipes + Bends (RVM)</button><button id="generatePipeBendFlangePilotPackageBtn" type="button" role="menuitem">Export Pipes + Bends + Flanges (Package)</button><button id="generatePipeBendFlangeValvePilotPackageBtn" type="button" role="menuitem">${valveLabel}</button><button id="generateSupportMarkerPilotPackageBtn" type="button" role="menuitem">Export Support Markers Only (Package)</button><div id="newCorePilotExportStatus" aria-live="polite">Pilot export idle.</div></div>`;
  (grid || host).appendChild(panel);
  bindExportV2Action(panel, '#generateCylinderCode8PilotRvmBtn', runBrowserCylinderCode8PilotExport);
  bindExportV2Action(panel, '#generatePipeBendPilotRvmBtn', runBrowserPipeBendPilotExport);
  bindExportV2Action(panel, '#generatePipeBendFlangePilotPackageBtn', runBrowserPipeBendFlangePilotExport);
  bindExportV2Action(panel, '#generatePipeBendFlangeValvePilotPackageBtn', runBrowserExportV2FullPilotPackage);
  bindExportV2Action(panel, '#generateSupportMarkerPilotPackageBtn', runBrowserSupportMarkerPilotExport);
  window.lucide?.createIcons?.();
}

function installGraphicProtocolSvgPanel(host, grid) {
  if (!host || document.getElementById('graphicMappingSvgControls')) return;
  const bar = document.createElement('div');
  bar.id = 'graphicMappingSvgControls';
  bar.style.cssText = 'display:grid;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.22);';
  bar.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
      <label for="exportSvgViewSelect" style="font-size:11.5px;font-weight:600;color:#cbd5e1;">2D SVG View</label>
      <select id="exportSvgViewSelect" disabled aria-label="SVG projection view" style="flex:1;min-width:0;padding:4px 6px;border-radius:6px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(148,163,184,0.3);font-size:11.5px;">
        <option value="auto" selected>Auto Iso</option>
        <option value="iso_z_up">Isometric (Z-Up)</option>
        <option value="iso_ne">Isometric (Y-Up)</option>
        <option value="plan_xy">Plan Top (XY)</option>
        <option value="plan_xz">Plan Top (XZ)</option>
        <option value="elev_xz">Front Elev (XZ)</option>
        <option value="elev_xy">Front Elev (XY)</option>
        <option value="elev_yz">Side Elev (YZ)</option>
      </select>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11px;color:#cbd5e1;">
      <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input id="exportSvgIsonoteCheck" type="checkbox" disabled /><span>ISONOTE labels</span></label>
      <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input id="exportSvgDimensionsCheck" type="checkbox" disabled /><span>Lengths (mm)</span></label>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:6px;">
      <button id="previewSvgBtn" type="button" class="ghost" disabled title="Preview 2D orthographic or isometric SVG" style="min-height:36px;padding:6px 6px;font-size:11.5px;"><span>Preview SVG</span></button>
      <button id="downloadSvgBtn" type="button" class="ghost" disabled title="Download live SVG drawing" style="min-height:36px;padding:6px 6px;font-size:11.5px;"><span>SVG</span></button>
      <button id="toggleProtocol3dBtn" type="button" class="ghost" disabled title="Toggle unified GraphicMappingProtocol.v1 Three.js view" style="min-height:36px;padding:6px 6px;font-size:11.5px;"><span>Protocol 3D</span></button>
      <button id="downloadUxmlBtn" type="button" class="ghost" disabled title="Download UXML with uxml-axes/1 header" style="min-height:36px;padding:6px 6px;font-size:11.5px;"><span>UXML</span></button>
    </div>
  `;
  if (grid && grid.parentNode === host) host.insertBefore(bar, grid.nextSibling);
  else host.appendChild(bar);
  bar.querySelector('#exportSvgIsonoteCheck')?.addEventListener('change', (ev) => {
    const modalChk = document.getElementById('svgModalIsonoteCheck');
    if (modalChk) modalChk.checked = ev.target.checked;
  });
  bar.querySelector('#exportSvgDimensionsCheck')?.addEventListener('change', (ev) => {
    const modalChk = document.getElementById('svgModalDimensionsCheck');
    if (modalChk) modalChk.checked = ev.target.checked;
  });
}

function readSvgOverlayOptions(overrides = {}) {
  const showIsonoteLabels = typeof overrides.showIsonoteLabels === 'boolean'
    ? overrides.showIsonoteLabels
    : Boolean(document.getElementById('svgModalIsonoteCheck')?.checked ?? document.getElementById('exportSvgIsonoteCheck')?.checked ?? false);
  const showDimensions = typeof overrides.showDimensions === 'boolean'
    ? overrides.showDimensions
    : Boolean(document.getElementById('svgModalDimensionsCheck')?.checked ?? document.getElementById('exportSvgDimensionsCheck')?.checked ?? false);
  const dimensionUnit = overrides.dimensionUnit === 'm' ? 'm' : 'mm';
  return { showIsonoteLabels, showDimensions, dimensionUnit };
}

async function exportActiveUxmlXml(options = {}) {
  const artifact = managedStageUiState.artifact;
  const rawUxml = artifact?.model?.rawUxml;
  if (!rawUxml) {
    throw new Error('Load and convert a UXML model first.');
  }
  const { serializeNativeUxmlXml } = await getUxmlRuntimeModules();
  return serializeNativeUxmlXml(rawUxml, options);
}

async function downloadActiveUxmlXml(options = {}) {
  const xml = await exportActiveUxmlXml(options);
  const base = managedStageUiState.basename || 'converted';
  downloadBlob(xml, `${base}.uxml`, 'application/xml');
  return xml;
}

function resolveSvgProjectionView(requestedView) {
  const raw = requestedView || document.getElementById('exportSvgViewSelect')?.value || 'auto';
  if (raw && raw !== 'auto') return raw;
  return managedStageUiState.artifact?.graphicProtocol?.defaultSvgView || 'iso_ne';
}

async function renderActiveGraphicSvg(requestedView, options = {}) {
  const artifact = managedStageUiState.artifact;
  const gp = artifact?.graphicProtocol;
  if (!artifact || !gp?.items?.length) throw new Error('Load and convert a model before exporting SVG.');
  const { renderGraphicIrToSvg } = await getGraphicProtocolModules();
  const view = resolveSvgProjectionView(requestedView);
  const sheetMode = options.sheetMode === 'drawing' ? 'drawing' : 'model-only';
  const overlay = readSvgOverlayOptions(options);
  const svg = renderGraphicIrToSvg(gp.items, {
    view,
    sheetMode,
    showIsonoteLabels: overlay.showIsonoteLabels,
    showDimensions: overlay.showDimensions,
    dimensionUnit: overlay.dimensionUnit,
    sourceName: managedStageUiState.sourceName || artifact.basename || 'Model',
    worldUp: gp.worldUp,
    width: sheetMode === 'drawing' ? 1188 : 960,
    height: sheetMode === 'drawing' ? 840 : 640
  });
  const suffix = sheetMode === 'drawing' ? '_sheet' : '';
  const filename = `${artifact.basename || 'model'}_${view}${suffix}.svg`;
  return { svg, view, sheetMode, ...overlay, filename, summary: gp.summary };
}

async function exportActiveGlbBuffer(options = {}) {
  const artifact = managedStageUiState.artifact;
  if (!artifact || (!artifact.previewScene && !artifact.protocolThreeScene)) {
    throw new Error('Load and convert a model before exporting GLB.');
  }
  const { DEFAULT_GLB_SCENE_SCALE, exportDefaultThreeSceneToGlbBuffer } = await getGlbExporterModules();
  const targetScene = (managedStageUiState.protocol3dActive && artifact.protocolThreeScene)
    ? artifact.protocolThreeScene
    : (artifact.previewScene || artifact.protocolThreeScene);
  const sceneScale = options.sceneScale ?? DEFAULT_GLB_SCENE_SCALE;
  const buffer = await exportDefaultThreeSceneToGlbBuffer(targetScene, { sceneScale });
  const filename = `${artifact.basename || 'model'}.glb`;
  return { buffer, byteLength: buffer.byteLength, filename, sceneScale };
}

async function downloadActiveGlb(options = {}) {
  const result = await exportActiveGlbBuffer(options);
  downloadBlob(result.buffer, result.filename, 'model/gltf-binary');
  log(`Downloaded ${result.filename} (${result.byteLength.toLocaleString()} bytes, scale=${result.sceneScale})`);
  return result;
}

async function downloadActiveGraphicSvg(requestedView, options = {}) {
  const result = await renderActiveGraphicSvg(requestedView, options);
  downloadBlob(result.svg, result.filename, 'image/svg+xml;charset=utf-8');
  log(`Downloaded ${result.filename} (${result.view}, ${result.sheetMode}, ${result.svg.length.toLocaleString()} chars)`);
  return result;
}

async function openActiveSvgPreviewDialog(requestedView, options = {}) {
  let dialog = document.getElementById('svgPreviewDialog');
  const activeSheetMode = options.sheetMode || dialog?.querySelector('#svgModalSheetModeSelect')?.value || 'model-only';
  const initOverlay = {
    showIsonoteLabels: typeof options.showIsonoteLabels === 'boolean'
      ? options.showIsonoteLabels
      : Boolean(dialog ? dialog.querySelector('#svgModalIsonoteCheck')?.checked : document.getElementById('exportSvgIsonoteCheck')?.checked),
    showDimensions: typeof options.showDimensions === 'boolean'
      ? options.showDimensions
      : Boolean(dialog ? dialog.querySelector('#svgModalDimensionsCheck')?.checked : document.getElementById('exportSvgDimensionsCheck')?.checked)
  };
  const result = await renderActiveGraphicSvg(requestedView, { ...options, sheetMode: activeSheetMode, ...initOverlay });
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'svgPreviewDialog';
    dialog.style.cssText = 'width:min(1220px,94vw);max-width:96vw;border:1px solid rgba(148,163,184,0.35);border-radius:12px;background:#0f172a;color:#e2e8f0;padding:14px;box-shadow:0 24px 60px rgba(0,0,0,0.65);';
    dialog.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <strong id="svgPreviewTitle" style="font-size:14px;">SVG Projection Preview</strong>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#fde68a;cursor:pointer;"><input id="svgModalIsonoteCheck" type="checkbox" /><span>ISONOTE</span></label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#7dd3fc;cursor:pointer;"><input id="svgModalDimensionsCheck" type="checkbox" /><span>Lengths</span></label>
          <select id="svgModalSheetModeSelect" aria-label="SVG sheet mode" style="padding:4px 8px;border-radius:6px;background:#1e293b;color:#e2e8f0;border:1px solid rgba(148,163,184,0.3);">
            <option value="model-only">Model Only</option>
            <option value="drawing">ISO Drawing Sheet</option>
          </select>
          <select id="svgModalViewSelect" aria-label="SVG preview projection" style="padding:4px 8px;border-radius:6px;background:#1e293b;color:#e2e8f0;border:1px solid rgba(148,163,184,0.3);">
            <option value="auto">Auto Iso</option>
            <option value="iso_z_up">Isometric (Z-Up)</option>
            <option value="iso_ne">Isometric (Y-Up)</option>
            <option value="plan_xy">Plan Top (XY)</option>
            <option value="plan_xz">Plan Top (XZ)</option>
            <option value="elev_xz">Front Elev (XZ)</option>
            <option value="elev_xy">Front Elev (XY)</option>
            <option value="elev_yz">Side Elev (YZ)</option>
          </select>
          <button id="svgModalDownloadBtn" type="button" style="padding:5px 10px;border-radius:6px;background:#0284c7;color:#fff;border:none;cursor:pointer;">Download SVG</button>
          <button id="svgModalDownloadSheetBtn" type="button" style="padding:5px 10px;border-radius:6px;background:#0f766e;color:#fff;border:none;cursor:pointer;">Download ISO Sheet (.svg)</button>
          <button id="svgModalCloseBtn" type="button" aria-label="Close SVG preview" style="padding:4px 10px;border-radius:6px;background:#334155;color:#fff;border:none;cursor:pointer;">×</button>
        </div>
      </div>
      <div id="svgPreviewStage" style="background:#020617;border:1px solid rgba(148,163,184,0.22);border-radius:8px;overflow:auto;min-height:420px;max-height:74vh;display:flex;align-items:center;justify-content:center;"></div>
    `;
    document.body.appendChild(dialog);
    const refreshFromModal = () => openActiveSvgPreviewDialog(
      dialog.querySelector('#svgModalViewSelect')?.value,
      {
        sheetMode: dialog.querySelector('#svgModalSheetModeSelect')?.value || 'model-only',
        showIsonoteLabels: Boolean(dialog.querySelector('#svgModalIsonoteCheck')?.checked),
        showDimensions: Boolean(dialog.querySelector('#svgModalDimensionsCheck')?.checked)
      }
    ).catch((err) => log(`SVG preview error: ${err?.message || err}`));
    dialog.querySelector('#svgModalCloseBtn')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#svgModalIsonoteCheck')?.addEventListener('change', (ev) => {
      const topChk = document.getElementById('exportSvgIsonoteCheck');
      if (topChk) topChk.checked = ev.target.checked;
      refreshFromModal();
    });
    dialog.querySelector('#svgModalDimensionsCheck')?.addEventListener('change', (ev) => {
      const topChk = document.getElementById('exportSvgDimensionsCheck');
      if (topChk) topChk.checked = ev.target.checked;
      refreshFromModal();
    });
    dialog.querySelector('#svgModalSheetModeSelect')?.addEventListener('change', refreshFromModal);
    dialog.querySelector('#svgModalViewSelect')?.addEventListener('change', (ev) => {
      const topSelect = document.getElementById('exportSvgViewSelect');
      if (topSelect) topSelect.value = ev.target.value;
      refreshFromModal();
    });
    dialog.querySelector('#svgModalDownloadBtn')?.addEventListener('click', () => {
      downloadActiveGraphicSvg(dialog.querySelector('#svgModalViewSelect')?.value, {
        sheetMode: 'model-only',
        showIsonoteLabels: Boolean(dialog.querySelector('#svgModalIsonoteCheck')?.checked),
        showDimensions: Boolean(dialog.querySelector('#svgModalDimensionsCheck')?.checked)
      }).catch((err) => log(`SVG download error: ${err?.message || err}`));
    });
    dialog.querySelector('#svgModalDownloadSheetBtn')?.addEventListener('click', () => {
      downloadActiveGraphicSvg(dialog.querySelector('#svgModalViewSelect')?.value, {
        sheetMode: 'drawing',
        showIsonoteLabels: Boolean(dialog.querySelector('#svgModalIsonoteCheck')?.checked),
        showDimensions: Boolean(dialog.querySelector('#svgModalDimensionsCheck')?.checked)
      }).catch((err) => log(`ISO Sheet SVG download error: ${err?.message || err}`));
    });
  }
  const isoChk = dialog.querySelector('#svgModalIsonoteCheck');
  if (isoChk) isoChk.checked = initOverlay.showIsonoteLabels;
  const dimChk = dialog.querySelector('#svgModalDimensionsCheck');
  if (dimChk) dimChk.checked = initOverlay.showDimensions;
  const sheetSelect = dialog.querySelector('#svgModalSheetModeSelect');
  if (sheetSelect) sheetSelect.value = activeSheetMode;
  const select = dialog.querySelector('#svgModalViewSelect');
  if (select) select.value = requestedView || document.getElementById('exportSvgViewSelect')?.value || 'auto';
  const title = dialog.querySelector('#svgPreviewTitle');
  if (title) title.textContent = `SVG Preview — ${managedStageUiState.sourceName || 'Model'} (${result.view}${activeSheetMode === 'drawing' ? ' • ISO Sheet' : ''})`;
  const stage = dialog.querySelector('#svgPreviewStage');
  if (stage) stage.innerHTML = result.svg;
  if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
  return result;
}

async function toggleProtocol3dViewport(forceState) {
  const artifact = managedStageUiState.artifact;
  const gp = artifact?.graphicProtocol;
  if (!artifact || !gp?.items?.length) throw new Error('Load and convert a model first.');
  const nextActive = typeof forceState === 'boolean' ? forceState : !managedStageUiState.protocol3dActive;
  const btn = document.getElementById('toggleProtocol3dBtn');

  if (!nextActive) {
    managedStageUiState.protocol3dActive = false;
    showManagedStagePreview(artifact.previewScene, artifact.sourceKind === 'UXML' ? 'uxml-rvm' : 'managed-stage-rvm');
    if (btn) btn.classList.remove('active');
    setStatus('RVM preview restored');
    return { active: false };
  }

  const { createGraphicProtocolPreviewScene } = await getGraphicProtocolModules();
  if (!artifact.protocolThreeScene) {
    artifact.protocolThreeScene = createGraphicProtocolPreviewScene(gp.items, {
      sceneName: `${artifact.basename || 'MODEL'}_GRAPHIC_PROTOCOL_3D`
    });
  }
  managedStageUiState.protocol3dActive = true;
  showManagedStagePreview(artifact.protocolThreeScene, 'graphic-protocol-3d');
  if (btn) btn.classList.add('active');
  setStatus('Protocol 3D active');
  return { active: true, totalItems: gp.items.length };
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

function bindExportV2Action(panel, selector, action) {
  panel.querySelector(selector)?.addEventListener('click', () => {
    panel.removeAttribute('open');
    action(true);
  });
}

function requireStagedJsonForPilot(status, actionName) {
  if (!managedStageUiState.artifact && !managedStageUiState.sourceText) {
    return setPilotStatus(status, `${actionName} blocked: no managed-stage/new-core input loaded`);
  }
  if (managedStageUiState.sourceKind !== 'stagedJson') {
    return setPilotStatus(
      status,
      `${actionName} blocked: Export V2 actions are scoped to StagedJSON (active source is ${managedStageUiState.sourceKind || 'unknown'}). Use Download RVM / ATT / Audit.`
    );
  }
  return null;
}

function updatePilotStatusForActiveSource() {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!status) return;
  if (!managedStageUiState.sourceKind) status.textContent = 'Pilot export idle.';
  else if (managedStageUiState.sourceKind === 'stagedJson') status.textContent = 'Export V2 ready for StagedJSON.';
  else status.textContent = `Export V2 scoped to StagedJSON only (active: ${managedStageUiState.sourceKind}). Use Download RVM / ATT / Audit.`;
}

async function runBrowserCylinderCode8PilotExport(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'New-Core Pilot Export blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'New-Core Pilot Export');
  if (blocked) return blocked;
  try {
    const [{ generateBrowserCylinderCode8PilotExport }, ui] = await Promise.all([
      import('./runtime-pilot/browser-cylinder-code8-pilot-export.js'),
      import('./runtime-pilot/browser-cylinder-code8-pilot-ui.js')
    ]);
    const result = await ui.executeBrowserCylinderCode8PilotAction(activePilotState(), { generateBrowserCylinderCode8PilotExport, downloadHost: window });
    setPilotStatus(status, result.statusMessage);
    log(result.statusMessage);
    return result;
  } catch (error) {
    return setPilotStatus(status, `New-Core Pilot Export blocked: ${error?.message || error}`);
  }
}

async function runBrowserPipeBendPilotExport(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'New-Core Pipe+Bend Pilot Export blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'New-Core Pipe+Bend Pilot Export');
  if (blocked) return blocked;
  try {
    const [{ generateBrowserPipeBendPilotExport }, ui] = await Promise.all([
      import('./runtime-pilot/browser-pipe-bend-pilot-export.js'),
      import('./runtime-pilot/browser-pipe-bend-pilot-ui.js')
    ]);
    const result = await ui.executeBrowserPipeBendPilotAction(activePilotState(), { generateBrowserPipeBendPilotExport, downloadHost: window });
    setPilotStatus(status, result.statusMessage);
    log(result.statusMessage);
    return result;
  } catch (error) {
    return setPilotStatus(status, `New-Core Pipe+Bend Pilot Export blocked: ${error?.message || error}`);
  }
}

async function runBrowserPipeBendFlangePilotExport(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'New-Core Pipe+Bend+Flange Pilot Package blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'New-Core Pipe+Bend+Flange Pilot Package');
  if (blocked) return blocked;
  try {
    const [{ generateBrowserPipeBendFlangePilotExport }, ui] = await Promise.all([
      import('./runtime-pilot/browser-pipe-bend-flange-pilot-export.js'),
      import('./runtime-pilot/browser-pipe-bend-flange-pilot-ui.js')
    ]);
    const result = await ui.executeBrowserPipeBendFlangePilotAction(activePilotState(), { generateBrowserPipeBendFlangePilotExport, downloadHost: window });
    setPilotStatus(status, result.statusMessage);
    log(result.statusMessage);
    return result;
  } catch (error) {
    return setPilotStatus(status, `New-Core Pipe+Bend+Flange Pilot Package blocked: ${error?.message || error}`);
  }
}

async function runBrowserValvePilotExport(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'New-Core Pipe+Bend+Flange+Valve Pilot Package blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'New-Core Pipe+Bend+Flange+Valve Pilot Package');
  if (blocked) return blocked;
  try {
    const [{ generateBrowserValvePilotExport }, ui] = await Promise.all([
      import('./runtime-pilot/browser-valve-pilot-export.js'),
      import('./runtime-pilot/browser-valve-pilot-ui.js')
    ]);
    const result = await ui.executeBrowserValvePilotAction(activePilotState(), { generateBrowserValvePilotExport, downloadHost: window });
    setPilotStatus(status, result.statusMessage);
    log(result.statusMessage);
    return result;
  } catch (error) {
    return setPilotStatus(status, `New-Core Pipe+Bend+Flange+Valve Pilot Package blocked: ${error?.message || error}`);
  }
}

async function runBrowserExportV2FullPilotPackage(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'Export V2 full package blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'Export V2 full package');
  if (blocked) return blocked;
  try {
    const [{ executeNewCorePilotRoute }, { generateBrowserManagedStageExportV2Package }] = await Promise.all([
      import('./runtime-switch/new-core-pilot-route-controller.js'),
      import('./runtime-pilot/browser-managed-stage-export-v2-package.js')
    ]);
    const route = await executeNewCorePilotRoute(
      activeExportV2State(),
      { generatePilotPackage: generateBrowserManagedStageExportV2Package },
      { enabled: true, userGestureConfirmed: true, basename: `${managedStageUiState.basename || 'managed-stage'}.export-v2` }
    );
    if (!route?.ok) return setPilotStatus(status, `Export V2 full package blocked: ${(route?.audit?.errors || ['new-core route blocked']).join('; ')}`);
    const bundle = route.packageResult;
    const audit = buildExportV2IndependentAudit(route);
    const downloads = downloadExportV2Package(bundle, audit, managedStageUiState.basename || 'managed-stage');
    const packageAudit = bundle?.audit || {};
    const statusMessage = `Export V2 full package generated independently: ${packageAudit.plannedRvmPrimitiveCount || 0} rich RVM primitives, ${packageAudit.hierarchyNodeCount || 0} hierarchy nodes, ${packageAudit.code4BendCount || 0} code-4 bends. Legacy RVM export untouched. Full RVM ready: ${packageAudit.fullModelReady === true}.`;
    if (status) status.textContent = statusMessage;
    log(statusMessage);
    return { schema: 'BrowserExportV2FullPilotPackageUiResult.v1', ok: true, downloadCount: downloads.length, downloads, statusMessage, audit };
  } catch (error) {
    return setPilotStatus(status, `Export V2 full package blocked: ${error?.message || error}`);
  }
}

async function runBrowserSupportMarkerPilotExport(userGestureConfirmed = false) {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!userGestureConfirmed) return setPilotStatus(status, 'New-Core Support Marker Pilot Package blocked: user gesture missing');
  const blocked = requireStagedJsonForPilot(status, 'New-Core Support Marker Pilot Package');
  if (blocked) return blocked;
  try {
    const [{ generateBrowserSupportMarkerPilotExport }, ui] = await Promise.all([
      import('./runtime-pilot/browser-support-marker-pilot-export.js'),
      import('./runtime-pilot/browser-support-marker-pilot-ui.js')
    ]);
    const result = await ui.executeBrowserSupportMarkerPilotAction(activePilotState(), { generateBrowserSupportMarkerPilotExport, downloadHost: window });
    setPilotStatus(status, result.statusMessage);
    log(result.statusMessage);
    return result;
  } catch (error) {
    return setPilotStatus(status, `New-Core Support Marker Pilot Package blocked: ${error?.message || error}`);
  }
}

async function getBrowserCylinderCode8PilotActionModel() { const ui = await import('./runtime-pilot/browser-cylinder-code8-pilot-ui.js'); return ui.createCylinderCode8PilotActionModel(); }
async function getBrowserPipeBendPilotActionModel() { const ui = await import('./runtime-pilot/browser-pipe-bend-pilot-ui.js'); return ui.createPipeBendPilotActionModel(); }
async function getBrowserPipeBendFlangePilotActionModel() { const ui = await import('./runtime-pilot/browser-pipe-bend-flange-pilot-ui.js'); return ui.createPipeBendFlangePilotActionModel(); }
async function getBrowserValvePilotActionModel() { const ui = await import('./runtime-pilot/browser-valve-pilot-ui.js'); return ui.createValvePilotActionModel(); }
function activePilotState() { return { sourceText: managedStageUiState.sourceText, sourceName: managedStageUiState.sourceName, basename: managedStageUiState.basename, artifact: managedStageUiState.artifact }; }
function activeExportV2State() { return { sourceText: managedStageUiState.sourceText, sourceName: managedStageUiState.sourceName, basename: managedStageUiState.basename }; }
function setPilotStatus(element, message) { if (element) element.textContent = message; return { schema: 'BrowserPilotUiResult.v1', ok: false, statusMessage: message, downloadCount: 0, downloads: [] }; }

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

function basenameWithoutExtension(name = '', fallback = 'converted') {
  const clean = String(name || '').trim().split(/[\\/]/).pop() || '';
  if (!clean) return fallback;
  const stripped = clean.replace(/\.(uxml\.json|uxml|stagedjson|jscon|json|xml)$/i, '');
  return stripped || fallback;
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

function log(message) {
  const el = document.getElementById('log');
  if (el) el.textContent += `[${new Date().toLocaleTimeString()}] ${message}\n`;
  else console.log(message);
}

function setStatus(message) {
  const el = document.getElementById('runtimeStatus');
  if (el) el.textContent = message;
}

function setConversionStatus(message) {
  const el = document.getElementById('conversionStatus');
  if (el) el.textContent = message;
}

function updateInputStatus(message, title = '') {
  const el = document.getElementById('inputStatus');
  if (!el) return;
  el.dataset.managedStatusOwner = 'controller';
  el.textContent = message;
  el.title = title || message;
}

function downloadBlob(content, filename, mime) {
  if (!content) return;
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function downloadExportV2Package(bundle, audit, basename) {
  const base = `${basename || 'managed-stage'}.export-v2`;
  const files = [
    { filename: `${base}.rvm`, mimeType: bundle?.rvmFile?.mimeType || 'application/octet-stream', content: bundle?.rvmFile?.bytes },
    { filename: `${base}.att`, mimeType: bundle?.attFile?.mimeType || 'text/plain', content: bundle?.attFile?.text },
    { filename: `${base}.audit.json`, mimeType: 'application/json', content: `${JSON.stringify(audit, null, 2)}\n` }
  ].filter((file) => file.content);
  for (const file of files) downloadBlob(file.content, file.filename, file.mimeType);
  return files.map(({ filename, mimeType }) => ({ filename, mimeType }));
}

function buildExportV2IndependentAudit(route) {
  const routeAudit = route?.audit || {};
  const packageAudit = route?.packageResult?.audit || {};
  return {
    schema: 'BrowserExportV2IndependentPackageAudit.v1',
    ok: route?.ok === true && routeAudit.oldProductionPathTouched === false && routeAudit.defaultProductionPathChanged === false,
    newCoreRouteUsed: true,
    legacyManagedStageArtifactRead: false,
    oldProductionPathTouched: routeAudit.oldProductionPathTouched === true,
    defaultProductionPathChanged: routeAudit.defaultProductionPathChanged === true,
    fullModelReady: packageAudit.fullModelReady === true,
    routeAudit,
    packageAudit
  };
}

function buildManagedStageVisibleDiagnostics(audit = {}, previewAudit = null) {
  return {
    schema: 'ManagedStageVisibleDiagnostics.v1',
    source: audit.source || '',
    primitiveHistogram: audit.primitiveHistogram || {},
    supportRvmExportAudit: audit.supportRvmExportAudit || null,
    previewAudit,
    warnings: audit.managedStageStrictGate?.nonBlockingAuditIssues || []
  };
}

function updateDrawerSummary(audit = {}) {
  const el = document.getElementById('drawerSummaryHint');
  if (!el) return;
  const counts = audit.inputCounts || {};
  el.textContent = `Managed-stage: ${counts.geometryComponents || 0} geometry components, ${counts.supportRecordsEmittedToRvm || 0} support markers, ${audit.rvmBytes || 0} RVM bytes.`;
}

function updateUxmlUiSummary(sourceName, basename, audit = {}, detected = {}) {
  const u = audit.uxml || {};
  const omittedCount = u.omittedItems?.length || 0;
  const notUnderstoodCount = u.notUnderstoodRestraintCount || 0;
  const axesWarn = u.axes && u.axes.stated === false ? 'AXES_NOT_STATED (+Z assumed)' : '';
  const extras = [];
  if (axesWarn) extras.push(axesWarn);
  if (audit.supportScale && Math.abs(audit.supportScale - 1) > 1e-3) extras.push(`supScale=${audit.supportScale}x`);
  if (audit.isonoteBoardCount > 0) extras.push(`ISONOTE=${audit.isonoteBoardCount}`);
  if (notUnderstoodCount) extras.push(`${notUnderstoodCount} restraint(s) not understood`);
  if (omittedCount) extras.push(`${omittedCount} omitted`);
  const extraText = extras.length ? `, ${extras.join(', ')}` : '';
  const statusEl = document.getElementById('conversionStatus');
  if (statusEl) {
    statusEl.textContent = `UXML ready (${detected.transport === 'xml' ? 'native XML' : 'JSON'}) — ${audit.componentCount || 0} components, ${audit.supportCount || 0} restraints, ${audit.primitiveCount || 0} primitives${extraText}.`;
  }
  const hint = document.getElementById('drawerSummaryHint');
  if (hint) {
    const warnSuffix = [axesWarn, notUnderstoodCount ? `${notUnderstoodCount} not understood` : ''].filter(Boolean).join('; ');
    hint.textContent = `UXML (${sourceName}): ${audit.componentCount || 0} components, ${u.physicalSupportCount ?? audit.supportCount ?? 0} supports${audit.isonoteBoardCount ? `, ${audit.isonoteBoardCount} ISONOTE boards` : ''}${warnSuffix ? ` [${warnSuffix}]` : ''}; ready to download ${basename}.rvm / .att / .audit.json.`;
  }
}

function updateManagedStageDiagnosticsPanel(audit = {}) {
  const el = document.getElementById('conversionStatus');
  if (el) el.textContent = `Managed-stage RVM ready — code8=${audit.primitiveHistogram?.[8] || 0}, supports=${audit.inputCounts?.supportRecordsEmittedToRvm || 0}.`;
}

function logManagedStageSummary(audit = {}) { log(`Managed-stage RVM: components=${audit.inputCounts?.geometryComponents || 0}, supports=${audit.inputCounts?.supportRecordsEmittedToRvm || 0}, PRIM=${audit.rvmPrimitivePayloadContract?.primitiveCount || 0}`); }
function logManagedStagePreviewCoordinateAudit(previewAudit = null) { if (!previewAudit) return; log(`Coordinate audit: components=${previewAudit.componentCount || 0}, supportMarkers=${previewAudit.supportMarkerCount || 0}`); }
function logManagedStageVisibleDiagnostics(visibleDiagnostics = {}) { log(`Visible diagnostics: supportPrimitiveCount=${visibleDiagnostics.supportRvmExportAudit?.supportPrimitiveCount || 0}`); }
function showManagedStageAuditWarnings(gate = null) { for (const issue of gate?.nonBlockingAuditIssues || []) log(`AUDIT warning: ${issue}`); }
