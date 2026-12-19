/**
 * UXML mock sample controller.
 *
 * Wires the Mock UXML icon button (#loadUxmlSampleBtn) to load and test
 * the bundled samples/WT01_C2.uxml file through the shared UXML import/export pipeline.
 */

const SAMPLE_CONTROLLER_SCHEMA = 'UxmlMockSampleController.v1';
const SAMPLE_SOURCE_NAME = 'WT01_C2.uxml';

installUxmlMockSampleButton();

export function installUxmlMockSampleButton() {
  if (window.__3D_MARKUP_UXML_MOCK_SAMPLE__?.schema === SAMPLE_CONTROLLER_SCHEMA) {
    return window.__3D_MARKUP_UXML_MOCK_SAMPLE__;
  }

  const button = ensureUxmlSampleButton();
  if (button && button.dataset.uxmlMockSampleBound !== '1') {
    button.dataset.uxmlMockSampleBound = '1';
    button.addEventListener('click', (event) => {
      event.preventDefault?.();
      event.stopImmediatePropagation?.();
      loadMockUxmlSample().catch((error) => {
        log(`ERROR loading ${SAMPLE_SOURCE_NAME}: ${error?.message || error}`);
        setStatus(`Mock UXML load failed: ${error?.message || error}`);
      });
    }, true);
  }

  const api = {
    schema: SAMPLE_CONTROLLER_SCHEMA,
    sampleSourceName: SAMPLE_SOURCE_NAME,
    loadSample: loadMockUxmlSample
  };
  window.__3D_MARKUP_UXML_MOCK_SAMPLE__ = api;
  window.dispatchEvent(new CustomEvent('viewer:uxml-mock-sample-ready', {
    detail: { schema: SAMPLE_CONTROLLER_SCHEMA, sampleSourceName: SAMPLE_SOURCE_NAME }
  }));
  hydrateIcons();
  return api;
}

function ensureUxmlSampleButton() {
  const existing = document.getElementById('loadUxmlSampleBtn');
  if (existing) {
    existing.type = 'button';
    existing.className = 'ghost icon-text uxml-mock-sample-btn';
    existing.title = 'Mock UXML: load and test bundled WT01_C2.uxml sample';
    existing.setAttribute('aria-label', 'Mock UXML sample WT01_C2.uxml');
    const label = existing.querySelector('span');
    if (label) label.textContent = 'Mock UXML';
    if (!existing.querySelector('i') && !existing.querySelector('svg')) {
      const icon = document.createElement('i');
      icon.setAttribute('data-lucide', 'file-code-2');
      existing.prepend(icon);
    }
    return existing;
  }

  const host = document.querySelector('#inputDrawer .input-file-row') || document.querySelector('.input-primary-actions');
  if (!host) return null;

  const button = document.createElement('button');
  button.id = 'loadUxmlSampleBtn';
  button.type = 'button';
  button.className = 'ghost icon-text uxml-mock-sample-btn';
  button.title = 'Mock UXML: load and test bundled WT01_C2.uxml sample';
  button.setAttribute('aria-label', 'Mock UXML sample WT01_C2.uxml');
  button.innerHTML = '<i data-lucide="file-code-2"></i><span>Mock UXML</span>';
  host.appendChild(button);
  return button;
}

async function loadMockUxmlSample() {
  const uiApi = await ensureModelUiApi();
  if (typeof uiApi?.loadText !== 'function') {
    throw new Error('Model UI controller is not ready');
  }

  setStatus(`Loading mock UXML (${SAMPLE_SOURCE_NAME})...`);
  const sourceText = await fetchUxmlSampleText();
  log(`Loaded bundled ${SAMPLE_SOURCE_NAME} (${sourceText.length.toLocaleString()} chars) via Mock UXML icon`);
  return uiApi.loadText(sourceText, SAMPLE_SOURCE_NAME);
}

async function fetchUxmlSampleText() {
  const candidates = [`./samples/${SAMPLE_SOURCE_NAME}`, `./${SAMPLE_SOURCE_NAME}`];
  const failures = [];
  for (const url of candidates) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.text();
      failures.push(`${url}: HTTP ${response.status}`);
    } catch (error) {
      failures.push(`${url}: ${error?.message || error}`);
    }
  }
  throw new Error(`Unable to fetch ${SAMPLE_SOURCE_NAME}. ${failures.join(' | ')}`);
}

async function ensureModelUiApi() {
  if (typeof window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__?.loadText === 'function') {
    return window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__;
  }
  const mod = await import('./managed-stage-json-ui-controller.js?v=bust-cache-7-uxml');
  if (typeof mod.installManagedStageJsonUi === 'function') return mod.installManagedStageJsonUi();
  return window.__3D_MARKUP_MANAGED_STAGE_JSON_UI__;
}

function setStatus(message) {
  const status = document.getElementById('runtimeStatus') || document.getElementById('conversionStatus');
  if (status) status.textContent = message;
}

function log(message) {
  const target = document.getElementById('log');
  if (!target) return;
  const ts = new Date().toLocaleTimeString();
  target.textContent += `[${ts}] ${message}\n`;
  target.scrollTop = target.scrollHeight;
}

function hydrateIcons() {
  try {
    if (window.lucide?.createIcons) window.lucide.createIcons();
    window.__3D_MARKUP_STATIC_SVG_ICONS__?.refresh?.('uxml-mock-sample');
  } catch (_) {
    /* icons optional */
  }
}
