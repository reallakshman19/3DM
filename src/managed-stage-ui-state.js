/** State of the loaded source, and the small helpers every part of the workflow panel uses. */

export const CONTROLLER_SCHEMA = 'ManagedStageJsonUiController.v5';

export const MANAGED_STAGE_SCHEMA = 'inputxml-managed-stage/v1';

export const MANAGED_STAGE_PROFILE = 'AVEVA_JSON_FOR_3D_RVM_VIEWER';

export const managedStageUiState = {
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

export function basenameWithoutExtension(name = '', fallback = 'converted') {
  const clean = String(name || '').trim().split(/[\\/]/).pop() || '';
  if (!clean) return fallback;
  const stripped = clean.replace(/\.(uxml\.json|uxml|stagedjson|jscon|json|xml)$/i, '');
  return stripped || fallback;
}

export function log(message) {
  const el = document.getElementById('log');
  if (el) el.textContent += `[${new Date().toLocaleTimeString()}] ${message}\n`;
  else console.log(message);
}

export function setStatus(message) {
  const el = document.getElementById('runtimeStatus');
  if (el) el.textContent = message;
}

export function setConversionStatus(message) {
  const el = document.getElementById('conversionStatus');
  if (el) el.textContent = message;
}

export function updateInputStatus(message, title = '') {
  const el = document.getElementById('inputStatus');
  if (!el) return;
  el.dataset.managedStatusOwner = 'controller';
  el.textContent = message;
  el.title = title || message;
}

export function downloadBlob(content, filename, mime) {
  if (!content) return;
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
