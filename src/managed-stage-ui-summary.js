import { log } from './managed-stage-ui-state.js';

/** What the panel and the log say about a finished conversion. */

export function buildManagedStageVisibleDiagnostics(audit = {}, previewAudit = null) {
  return {
    schema: 'ManagedStageVisibleDiagnostics.v1',
    source: audit.source || '',
    primitiveHistogram: audit.primitiveHistogram || {},
    supportRvmExportAudit: audit.supportRvmExportAudit || null,
    previewAudit,
    warnings: audit.managedStageStrictGate?.nonBlockingAuditIssues || []
  };
}

export function updateDrawerSummary(audit = {}) {
  const el = document.getElementById('drawerSummaryHint');
  if (!el) return;
  const counts = audit.inputCounts || {};
  el.textContent = `Managed-stage: ${counts.geometryComponents || 0} geometry components, ${counts.supportRecordsEmittedToRvm || 0} support markers, ${audit.rvmBytes || 0} RVM bytes.`;
}

export function updateUxmlUiSummary(sourceName, basename, audit = {}, detected = {}) {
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

export function updateManagedStageDiagnosticsPanel(audit = {}) {
  const el = document.getElementById('conversionStatus');
  if (el) el.textContent = `Managed-stage RVM ready — code8=${audit.primitiveHistogram?.[8] || 0}, supports=${audit.inputCounts?.supportRecordsEmittedToRvm || 0}.`;
}

export function logManagedStageSummary(audit = {}) { log(`Managed-stage RVM: components=${audit.inputCounts?.geometryComponents || 0}, supports=${audit.inputCounts?.supportRecordsEmittedToRvm || 0}, PRIM=${audit.rvmPrimitivePayloadContract?.primitiveCount || 0}`); }

export function logManagedStagePreviewCoordinateAudit(previewAudit = null) { if (!previewAudit) return; log(`Coordinate audit: components=${previewAudit.componentCount || 0}, supportMarkers=${previewAudit.supportMarkerCount || 0}`); }

export function logManagedStageVisibleDiagnostics(visibleDiagnostics = {}) { log(`Visible diagnostics: supportPrimitiveCount=${visibleDiagnostics.supportRvmExportAudit?.supportPrimitiveCount || 0}`); }

export function showManagedStageAuditWarnings(gate = null) { for (const issue of gate?.nonBlockingAuditIssues || []) log(`AUDIT warning: ${issue}`); }
