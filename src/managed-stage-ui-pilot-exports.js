import { managedStageUiState, log, downloadBlob } from './managed-stage-ui-state.js';
import { installGraphicProtocolSvgPanel } from './managed-stage-ui-exports.js';

/** Export V2 pilot packages. StagedJSON only. */

export function installBrowserCylinderCode8PilotPanel() {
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

export function updatePilotStatusForActiveSource() {
  const status = document.getElementById('newCorePilotExportStatus');
  if (!status) return;
  if (!managedStageUiState.sourceKind) status.textContent = 'Pilot export idle.';
  else if (managedStageUiState.sourceKind === 'stagedJson') status.textContent = 'Export V2 ready for StagedJSON.';
  else status.textContent = `Export V2 scoped to StagedJSON only (active: ${managedStageUiState.sourceKind}). Use Download RVM / ATT / Audit.`;
}

export async function runBrowserCylinderCode8PilotExport(userGestureConfirmed = false) {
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

export async function runBrowserPipeBendPilotExport(userGestureConfirmed = false) {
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

export async function runBrowserPipeBendFlangePilotExport(userGestureConfirmed = false) {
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

export async function runBrowserValvePilotExport(userGestureConfirmed = false) {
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

export async function runBrowserExportV2FullPilotPackage(userGestureConfirmed = false) {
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

export async function runBrowserSupportMarkerPilotExport(userGestureConfirmed = false) {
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

export async function getBrowserCylinderCode8PilotActionModel() { const ui = await import('./runtime-pilot/browser-cylinder-code8-pilot-ui.js'); return ui.createCylinderCode8PilotActionModel(); }

export async function getBrowserPipeBendPilotActionModel() { const ui = await import('./runtime-pilot/browser-pipe-bend-pilot-ui.js'); return ui.createPipeBendPilotActionModel(); }

export async function getBrowserPipeBendFlangePilotActionModel() { const ui = await import('./runtime-pilot/browser-pipe-bend-flange-pilot-ui.js'); return ui.createPipeBendFlangePilotActionModel(); }

export async function getBrowserValvePilotActionModel() { const ui = await import('./runtime-pilot/browser-valve-pilot-ui.js'); return ui.createValvePilotActionModel(); }

function activePilotState() { return { sourceText: managedStageUiState.sourceText, sourceName: managedStageUiState.sourceName, basename: managedStageUiState.basename, artifact: managedStageUiState.artifact }; }

function activeExportV2State() { return { sourceText: managedStageUiState.sourceText, sourceName: managedStageUiState.sourceName, basename: managedStageUiState.basename }; }

function setPilotStatus(element, message) { if (element) element.textContent = message; return { schema: 'BrowserPilotUiResult.v1', ok: false, statusMessage: message, downloadCount: 0, downloads: [] }; }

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
