import {
  extractSupportOverrideLookupKeys,
  resolveAxisLetterFromRecord
} from './graphic-mapping/support-overrides.js';

function defaultEscapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function truthyFlag(value) {
  if (value === true) return true;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true' || value.trim().toUpperCase() === 'YES';
  return false;
}

/**
 * Shared HTML generator for interactive support restraint resolution & sign/family override
 * inside the right-hand Properties panel (#propertiesBody).
 */
export function buildSupportResolutionSectionHtml(data = {}, options = {}) {
  const esc = typeof options.escapeHtml === 'function' ? options.escapeHtml : defaultEscapeHtml;
  const rawSupport = data.rawSupport && typeof data.rawSupport === 'object' ? data.rawSupport : {};
  const merged = { ...rawSupport, ...data };

  const popupRequired = truthyFlag(merged.popupRequired)
    || truthyFlag(merged.POPUP_REQUIRED)
    || merged.resolutionState === 'UNRESOLVED_SIGN'
    || merged.resolutionState === 'UNKNOWN'
    || String(merged.family || merged.FAMILY || '').toUpperCase().includes('UNRESOLVED')
    || String(merged.family || merged.FAMILY || '').toUpperCase().includes('SINGLE_AXIS_WARNING');

  const userOverridden = truthyFlag(merged.userOverridden) || truthyFlag(merged.USER_OVERRIDDEN);
  const overrideKeys = extractSupportOverrideLookupKeys(merged);
  const primaryKey = overrideKeys[0] || `node:${merged.node || merged.NODE || merged.nodeId || '0'}`;
  const markerId = String(merged.supportMarkerId || merged.SUPPORT_MARKER_ID || merged.physicalSupportId || merged.PHYSICAL_SUPPORT_ID || merged.ID || merged.id || primaryKey);
  const nodeId = String(merged.node || merged.NODE || merged.nodeId || merged.DISPLAY_NODE_LABEL || '');
  const axisLetter = resolveAxisLetterFromRecord(merged);
  const reasonText = merged.warningText || merged.WARNING_TEXT || merged.warningMessage || merged.WARNING_MESSAGE || (popupRequired ? 'Unsigned axis or incomplete support specification; select sign or family to resolve.' : 'Optional manual support symbol override.');

  const isOpen = Boolean(options.open ?? (popupRequired || userOverridden));
  const title = popupRequired ? 'Action Required: Resolve Support' : (userOverridden ? 'Support Override Active' : 'Support Symbol Override');

  const signActions = axisLetter
    ? [
        { label: `+${axisLetter} Axis`, sign: '+', axis: axisLetter, family: '' },
        { label: `-${axisLetter} Axis`, sign: '-', axis: axisLetter, family: '' }
      ]
    : [
        { label: '+X', sign: '+', axis: 'X', family: 'AXIS_RESTRAINT' },
        { label: '-X', sign: '-', axis: 'X', family: 'AXIS_RESTRAINT' },
        { label: '+Y', sign: '+', axis: 'Y', family: 'AXIS_RESTRAINT' },
        { label: '-Y', sign: '-', axis: 'Y', family: 'AXIS_RESTRAINT' },
        { label: '+Z', sign: '+', axis: 'Z', family: 'AXIS_RESTRAINT' },
        { label: '-Z', sign: '-', axis: 'Z', family: 'AXIS_RESTRAINT' }
      ];

  const familyActions = [
    { label: 'REST', family: 'REST' },
    { label: 'GUIDE', family: 'GUIDE' },
    { label: 'LINE_STOP', family: 'LINE_STOP' },
    { label: 'HOLDDOWN', family: 'HOLDDOWN' }
  ];

  const btnStyle = 'padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;';
  const primaryBtnStyle = 'padding:4px 8px;border-radius:6px;border:1px solid rgba(56,189,248,0.6);background:#0369a1;color:#fff;font-size:11px;font-weight:600;cursor:pointer;';
  const warnBtnStyle = 'padding:4px 8px;border-radius:6px;border:1px solid rgba(251,191,36,0.55);background:rgba(180,83,9,0.45);color:#fde68a;font-size:11px;font-weight:600;cursor:pointer;';

  const renderBtn = (cfg, style) => `<button type="button" data-support-override-btn="1" data-override-key="${esc(primaryKey)}" data-marker-id="${esc(markerId)}" data-node-id="${esc(nodeId)}" data-resolved-sign="${esc(cfg.sign || '')}" data-resolved-axis="${esc(cfg.axis || '')}" data-resolved-family="${esc(cfg.family || '')}" style="${style}">${esc(cfg.label)}</button>`;

  const resetHtml = userOverridden
    ? `<button type="button" data-support-override-btn="1" data-support-override-reset="1" data-override-key="${esc(primaryKey)}" data-marker-id="${esc(markerId)}" data-node-id="${esc(nodeId)}" style="${warnBtnStyle}">Reset Override</button>`
    : '';

  const bannerColor = popupRequired ? 'color:#fbbf24;' : 'color:#94a3b8;';

  return `
    <details class="prop-section" data-support-resolver-panel="1" ${isOpen ? 'open' : ''}>
      <summary>${esc(title)}</summary>
      <div class="prop-grid" style="display:grid;gap:8px;padding-top:6px;">
        <div style="grid-column:1 / -1;font-size:11.5px;line-height:1.4;${bannerColor}">${esc(reasonText)}</div>
        <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:6px;" aria-label="Axis sign quick actions">
          ${signActions.map((cfg) => renderBtn(cfg, popupRequired ? primaryBtnStyle : btnStyle)).join('')}
        </div>
        <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:6px;" aria-label="Support family override actions">
          ${familyActions.map((cfg) => renderBtn(cfg, btnStyle)).join('')}
          ${resetHtml}
        </div>
      </div>
    </details>
  `;
}
