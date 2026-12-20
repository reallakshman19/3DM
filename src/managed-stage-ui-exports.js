import { managedStageUiState, log, downloadBlob } from './managed-stage-ui-state.js';
import {
  getUxmlRuntimeModules,
  getGraphicProtocolModules,
  getGlbExporterModules
} from './managed-stage-ui-runtime-modules.js';

/** SVG, ISO sheet, GLB and UXML downloads, and the SVG preview dialog. */

export function installGraphicProtocolSvgPanel(host, grid) {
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

export async function exportActiveUxmlXml(options = {}) {
  const artifact = managedStageUiState.artifact;
  const rawUxml = artifact?.model?.rawUxml;
  if (!rawUxml) {
    throw new Error('Load and convert a UXML model first.');
  }
  const { serializeNativeUxmlXml } = await getUxmlRuntimeModules();
  return serializeNativeUxmlXml(rawUxml, options);
}

export async function downloadActiveUxmlXml(options = {}) {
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

export async function renderActiveGraphicSvg(requestedView, options = {}) {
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

export async function exportActiveGlbBuffer(options = {}) {
  const artifact = managedStageUiState.artifact;
  if (!artifact?.previewScene) {
    throw new Error('Load and convert a model before exporting GLB.');
  }
  const { DEFAULT_GLB_SCENE_SCALE, exportDefaultThreeSceneToGlbBuffer } = await getGlbExporterModules();
  // The viewer hides, moves and turns labels with the camera, so the file is built from a scene it never touched.
  const { createRvmPreviewScene, createGraphicProtocolPreviewScene } = await getGraphicProtocolModules();
  const showsProtocol = managedStageUiState.protocol3dActive && artifact.protocolThreeScene;
  const shownScene = showsProtocol ? artifact.protocolThreeScene : artifact.previewScene;
  const targetScene = showsProtocol
    ? createGraphicProtocolPreviewScene(artifact.graphicProtocol.items, { sceneName: shownScene.name })
    : createRvmPreviewScene(artifact.exportModel, { recenter: false, sceneName: shownScene.name });
  targetScene.userData = { ...shownScene.userData };
  const sceneScale = options.sceneScale ?? DEFAULT_GLB_SCENE_SCALE;
  const buffer = await exportDefaultThreeSceneToGlbBuffer(targetScene, { sceneScale });
  const filename = `${artifact.basename || 'model'}.glb`;
  return { buffer, byteLength: buffer.byteLength, filename, sceneScale };
}

export async function downloadActiveGlb(options = {}) {
  const result = await exportActiveGlbBuffer(options);
  downloadBlob(result.buffer, result.filename, 'model/gltf-binary');
  log(`Downloaded ${result.filename} (${result.byteLength.toLocaleString()} bytes, scale=${result.sceneScale})`);
  return result;
}

export async function downloadActiveGraphicSvg(requestedView, options = {}) {
  const result = await renderActiveGraphicSvg(requestedView, options);
  downloadBlob(result.svg, result.filename, 'image/svg+xml;charset=utf-8');
  log(`Downloaded ${result.filename} (${result.view}, ${result.sheetMode}, ${result.svg.length.toLocaleString()} chars)`);
  return result;
}

export async function openActiveSvgPreviewDialog(requestedView, options = {}) {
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
