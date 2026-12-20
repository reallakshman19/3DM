import {
  add,
  dot,
  projectDirTo2D,
  projectPointTo2D,
  resolveViewProjection,
  roundNum,
  scale,
  sub
} from './math.js';

export const SVG_GRAPHIC_ADAPTER_SCHEMA = 'SvgGraphicAdapter.v1';

export const SVG_COLOR_PALETTE = Object.freeze({
  pipe: '#38bdf8',
  bend: '#22d3ee',
  fitting: '#60a5fa',
  flange: '#cbd5e1',
  flange_face: '#94a3b8',
  gasket: '#475569',
  valve: '#f43f5e',
  bolt: '#e2e8f0',
  rigid: '#818cf8',
  rest: '#eab308',
  holddown: '#ec4899',
  guide: '#14b8a6',
  axial: '#f97316',
  spring: '#c084fc',
  warning: '#ef4444'
});

/**
 * Renders one or more SupportGraphicIR / ComponentGraphicIR objects into a self-contained SVG string.
 * Implements automatic foreshortening (bullseye / end-on symbols) and 2D screen-space lane resolution.
 */
export function renderGraphicIrToSvg(irOrList, options = {}) {
  const items = Array.isArray(irOrList) ? irOrList.filter(Boolean) : irOrList ? [irOrList] : [];
  const view = resolveViewProjection(options.view || 'iso_ne');
  const paddingPx = Number(options.paddingPx ?? 24) || 24;
  const strokeFloor = Number(options.minStrokePx ?? 2) || 2;
  const palette = { ...SVG_COLOR_PALETTE, ...(options.palette || {}) };
  const elements = [];
  const bounds = createBounds();

  for (const ir of items) {
    if (ir.kind === 'SUPPORT') {
      renderSupportItemSvg(ir, view, palette, strokeFloor, elements, bounds);
    } else if (ir.kind === 'COMPONENT') {
      renderComponentItemSvg(ir, view, palette, strokeFloor, options, elements, bounds);
    }
  }

  // Compute model-space scale hint so optional dimension & ISONOTE text stays legible across small & large models.
  const modelSpan = Number.isFinite(bounds.minX)
    ? Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 200)
    : 600;
  const isLightTheme = options.theme === 'light';

  if (options.showDimensions === true) {
    renderLengthDimensionsSvg(items, view, modelSpan, isLightTheme, options, elements, bounds);
  }
  if (options.showIsonoteLabels === true) {
    renderIsonoteLabelsSvg(items, view, modelSpan, isLightTheme, elements, bounds);
  }

  const box = finalizeViewBox(bounds, paddingPx, options.minSizeMm ?? 120);
  const sheetMode = options.sheetMode === 'drawing' ? 'drawing' : 'model-only';
  if (sheetMode === 'drawing') {
    return renderDrawingSheetSvg(items, box, elements, view, options);
  }
  const width = options.width || 420;
  const height = options.height || 320;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}" data-schema="${SVG_GRAPHIC_ADAPTER_SCHEMA}" data-view="${escapeXml(view.name)}" data-sheet-mode="model-only">`,
    `  <g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    ...elements.map((line) => `    ${line}`),
    `  </g>`,
    `</svg>`
  ].join('\n');
}

function renderDrawingSheetSvg(items, modelBox, modelElements, view, options = {}) {
  const sheetW = Math.max(840, Number(options.sheetWidth || options.width || 1188));
  const sheetH = Math.max(600, Number(options.sheetHeight || options.height || 840));
  const margin = 18;
  const headerH = 38;
  const sideW = 316;
  const innerW = sheetW - margin * 2;
  const innerH = sheetH - margin * 2;
  const modelX = margin + 6;
  const modelY = margin + headerH + 6;
  const modelW = innerW - sideW - 18;
  const modelH = innerH - headerH - 12;
  const sideX = modelX + modelW + 10;

  const isLight = options.theme === 'light';
  const bg = isLight ? '#ffffff' : '#0b1220';
  const panelBg = isLight ? '#f8fafc' : '#0f172a';
  const modelBg = isLight ? '#f1f5f9' : '#020617';
  const border = isLight ? '#334155' : '#475569';
  const gridBorder = isLight ? '#cbd5e1' : '#1e293b';
  const ink = isLight ? '#0f172a' : '#e2e8f0';
  const muted = isLight ? '#475569' : '#94a3b8';
  const accent = isLight ? '#0369a1' : '#38bdf8';
  const warn = isLight ? '#b45309' : '#fbbf24';

  const worldUp = Array.isArray(options.worldUp) ? options.worldUp : [0, 1, 0];
  const isZUp = Math.abs(worldUp[2] || 0) > 0.5;
  const northDir = Array.isArray(options.northDir) ? options.northDir : (isZUp ? [0, 1, 0] : [0, 0, -1]);
  const north2d = projectDirTo2D(northDir, view);
  const sourceName = String(options.sourceName || options.title || 'MODEL');
  const sheetDate = String(options.sheetDate || new Date().toISOString().slice(0, 10));

  const bomRows = buildBomRows(items);
  const supportRows = buildSupportScheduleRows(items);
  const counts = countSheetSummary(items);

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}" viewBox="0 0 ${sheetW} ${sheetH}" data-schema="${SVG_GRAPHIC_ADAPTER_SCHEMA}" data-view="${escapeXml(view.name)}" data-sheet-mode="drawing">`,
    `  <rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="${bg}"/>`,
    `  <rect x="${margin}" y="${margin}" width="${innerW}" height="${innerH}" fill="none" stroke="${border}" stroke-width="2" data-role="SHEET_BORDER"/>`,
    `  <rect x="${margin}" y="${margin}" width="${innerW}" height="${headerH}" fill="${panelBg}" stroke="${border}" stroke-width="1"/>`,
    `  <text x="${margin + 14}" y="${margin + 24}" fill="${ink}" font-family="ui-sans-serif,sans-serif" font-size="14" font-weight="700" data-role="SHEET_HEADER">ISO DRAWING SHEET — ${escapeXml(sourceName)}</text>`,
    `  <text x="${sheetW - margin - 14}" y="${margin + 24}" text-anchor="end" fill="${accent}" font-family="ui-monospace,monospace" font-size="11.5" font-weight="600">${escapeXml(view.name.toUpperCase())} | ${isZUp ? 'Z-UP' : 'Y-UP'} | ${escapeXml(sheetDate)}</text>`,
    `  <rect x="${modelX}" y="${modelY}" width="${modelW}" height="${modelH}" fill="${modelBg}" stroke="${gridBorder}" stroke-width="1"/>`,
    `  <svg x="${modelX}" y="${modelY}" width="${modelW}" height="${modelH}" viewBox="${modelBox.minX} ${modelBox.minY} ${modelBox.width} ${modelBox.height}" preserveAspectRatio="xMidYMid meet" data-role="SHEET_MODEL_VIEWPORT">`,
    `    <g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    ...modelElements.map((line) => `      ${line}`),
    `    </g>`,
    `  </svg>`
  ];

  // North Arrow (top-right inside model viewport)
  const nCx = modelX + modelW - 44;
  const nCy = modelY + 46;
  const nLen = 22;
  lines.push(`  <g data-role="NORTH_INDICATOR" transform="translate(${nCx},${nCy})">`);
  lines.push(`    <circle cx="0" cy="0" r="28" fill="${panelBg}" fill-opacity="0.88" stroke="${border}" stroke-width="1.2"/>`);
  if (north2d.isForeshortened) {
    lines.push(`    <circle cx="0" cy="0" r="7" fill="none" stroke="${accent}" stroke-width="1.8"/>`);
    lines.push(`    <circle cx="0" cy="0" r="2.2" fill="${accent}"/>`);
    lines.push(`    <text x="0" y="19" text-anchor="middle" fill="${ink}" font-family="ui-monospace,monospace" font-size="10" font-weight="700">N (⊥)</text>`);
  } else {
    const nx = north2d.dx * nLen;
    const ny = north2d.dy * nLen;
    const px = -north2d.dy * 6;
    const py = north2d.dx * 6;
    lines.push(`    <line x1="${fmt(-nx * 0.65)}" y1="${fmt(-ny * 0.65)}" x2="${fmt(nx)}" y2="${fmt(ny)}" stroke="${accent}" stroke-width="2.2"/>`);
    lines.push(`    <polygon points="${fmt(nx)},${fmt(ny)} ${fmt(nx * 0.35 + px)},${fmt(ny * 0.35 + py)} ${fmt(nx * 0.35 - px)},${fmt(ny * 0.35 - py)}" fill="${accent}"/>`);
    lines.push(`    <text x="${fmt(nx * 1.28)}" y="${fmt(ny * 1.28 + 3)}" text-anchor="middle" fill="${ink}" font-family="ui-sans-serif,sans-serif" font-size="10.5" font-weight="700">N</text>`);
  }
  lines.push('  </g>');

  // Right-hand side column: BOM Table, Support & Gap Schedule, Title Block
  const bomTop = modelY;
  const maxBomRows = 10;
  const shownBom = bomRows.slice(0, maxBomRows);
  const bomH = 44 + Math.max(1, shownBom.length + (bomRows.length > maxBomRows ? 1 : 0)) * 18 + 8;
  lines.push(`  <g data-role="BOM_TABLE">`);
  lines.push(`    <rect x="${sideX}" y="${bomTop}" width="${sideW}" height="${bomH}" fill="${panelBg}" stroke="${border}" stroke-width="1"/>`);
  lines.push(`    <rect x="${sideX}" y="${bomTop}" width="${sideW}" height="22" fill="${gridBorder}"/>`);
  lines.push(`    <text x="${sideX + 8}" y="${bomTop + 15}" fill="${accent}" font-family="ui-sans-serif,sans-serif" font-size="11" font-weight="700">BILL OF MATERIALS (BOM)</text>`);
  lines.push(`    <text x="${sideX + 8}" y="${bomTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="10" font-weight="700">CLASS</text>`);
  lines.push(`    <text x="${sideX + 128}" y="${bomTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="10" font-weight="700">OD (mm)</text>`);
  lines.push(`    <text x="${sideX + 206}" y="${bomTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="10" font-weight="700">QTY</text>`);
  lines.push(`    <text x="${sideX + sideW - 8}" y="${bomTop + 36}" text-anchor="end" fill="${muted}" font-family="ui-monospace,monospace" font-size="10" font-weight="700">LEN (m)</text>`);
  let rowY = bomTop + 54;
  if (!shownBom.length) {
    lines.push(`    <text x="${sideX + 8}" y="${rowY}" fill="${muted}" font-family="ui-monospace,monospace" font-size="10">No piping components</text>`);
  } else {
    for (const row of shownBom) {
      lines.push(`    <text x="${sideX + 8}" y="${rowY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10">${escapeXml(row.componentClass)}</text>`);
      lines.push(`    <text x="${sideX + 128}" y="${rowY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10">${escapeXml(row.odLabel)}</text>`);
      lines.push(`    <text x="${sideX + 206}" y="${rowY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10">${row.count}</text>`);
      lines.push(`    <text x="${sideX + sideW - 8}" y="${rowY}" text-anchor="end" fill="${ink}" font-family="ui-monospace,monospace" font-size="10">${row.totalLengthM.toFixed(2)}</text>`);
      rowY += 18;
    }
    if (bomRows.length > maxBomRows) {
      lines.push(`    <text x="${sideX + 8}" y="${rowY}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5">(+${bomRows.length - maxBomRows} more BOM groups)</text>`);
    }
  }
  lines.push('  </g>');

  const titleH = 128;
  const titleY = modelY + modelH - titleH;
  const supTop = bomTop + bomH + 10;
  const supH = Math.max(90, titleY - supTop - 10);
  const maxSupRows = Math.max(1, Math.floor((supH - 48) / 17));
  const shownSup = supportRows.slice(0, maxSupRows);
  lines.push(`  <g data-role="SUPPORT_SCHEDULE_TABLE">`);
  lines.push(`    <rect x="${sideX}" y="${supTop}" width="${sideW}" height="${supH}" fill="${panelBg}" stroke="${border}" stroke-width="1"/>`);
  lines.push(`    <rect x="${sideX}" y="${supTop}" width="${sideW}" height="22" fill="${gridBorder}"/>`);
  lines.push(`    <text x="${sideX + 8}" y="${supTop + 15}" fill="${accent}" font-family="ui-sans-serif,sans-serif" font-size="11" font-weight="700">SUPPORT &amp; GAP SCHEDULE (${supportRows.length})</text>`);
  lines.push(`    <text x="${sideX + 8}" y="${supTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">NODE</text>`);
  lines.push(`    <text x="${sideX + 52}" y="${supTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">TAG / FAMILY</text>`);
  lines.push(`    <text x="${sideX + 214}" y="${supTop + 36}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">GAP</text>`);
  lines.push(`    <text x="${sideX + sideW - 8}" y="${supTop + 36}" text-anchor="end" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700">STATE</text>`);
  let supY = supTop + 53;
  if (!shownSup.length) {
    lines.push(`    <text x="${sideX + 8}" y="${supY}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9.5">No supports</text>`);
  } else {
    for (const s of shownSup) {
      const label = truncateText(`${s.tag || s.id} (${s.family})`, 26);
      lines.push(`    <text x="${sideX + 8}" y="${supY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="9.2">${escapeXml(truncateText(s.nodeId || '-', 6))}</text>`);
      lines.push(`    <text x="${sideX + 52}" y="${supY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="9.2">${escapeXml(label)}</text>`);
      lines.push(`    <text x="${sideX + 214}" y="${supY}" fill="${ink}" font-family="ui-monospace,monospace" font-size="9.2">${escapeXml(s.gapLabel)}</text>`);
      lines.push(`    <text x="${sideX + sideW - 8}" y="${supY}" text-anchor="end" fill="${s.popupRequired ? warn : muted}" font-family="ui-monospace,monospace" font-size="9">${escapeXml(s.stateLabel)}</text>`);
      supY += 17;
    }
    if (supportRows.length > maxSupRows) {
      lines.push(`    <text x="${sideX + 8}" y="${Math.min(supTop + supH - 6, supY)}" fill="${muted}" font-family="ui-monospace,monospace" font-size="9">(+${supportRows.length - maxSupRows} more supports)</text>`);
    }
  }
  lines.push('  </g>');

  // Title Block (bottom-right)
  lines.push(`  <g data-role="TITLE_BLOCK">`);
  lines.push(`    <rect x="${sideX}" y="${titleY}" width="${sideW}" height="${titleH}" fill="${panelBg}" stroke="${border}" stroke-width="1.5"/>`);
  lines.push(`    <line x1="${sideX}" y1="${titleY + 34}" x2="${sideX + sideW}" y2="${titleY + 34}" stroke="${border}" stroke-width="1"/>`);
  lines.push(`    <line x1="${sideX}" y1="${titleY + 72}" x2="${sideX + sideW}" y2="${titleY + 72}" stroke="${border}" stroke-width="1"/>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 14}" fill="${muted}" font-family="ui-sans-serif,sans-serif" font-size="9" font-weight="700">SOURCE / DRAWING</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 28}" fill="${ink}" font-family="ui-monospace,monospace" font-size="11" font-weight="700">${escapeXml(truncateText(sourceName, 36))}</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 49}" fill="${muted}" font-family="ui-sans-serif,sans-serif" font-size="9" font-weight="700">VIEW</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 64}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10.5">${escapeXml(view.name)}</text>`);
  lines.push(`    <text x="${sideX + 170}" y="${titleY + 49}" fill="${muted}" font-family="ui-sans-serif,sans-serif" font-size="9" font-weight="700">DATE</text>`);
  lines.push(`    <text x="${sideX + 170}" y="${titleY + 64}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10.5">${escapeXml(sheetDate)}</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 89}" fill="${ink}" font-family="ui-monospace,monospace" font-size="10">Pipes: ${counts.pipes} | Fittings: ${counts.fittings} | Supports: ${counts.supports}</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 105}" fill="${counts.popups > 0 ? warn : muted}" font-family="ui-monospace,monospace" font-size="9.5">Popup Required: ${counts.popups} | Total IR: ${items.length}</text>`);
  lines.push(`    <text x="${sideX + 10}" y="${titleY + 120}" fill="${muted}" font-family="ui-monospace,monospace" font-size="8.5">GraphicMappingProtocol.v1 / ${SVG_GRAPHIC_ADAPTER_SCHEMA}</text>`);
  lines.push('  </g>');

  lines.push('</svg>');
  return lines.join('\n');
}

function buildBomRows(items) {
  const buckets = new Map();
  for (const ir of items || []) {
    if (ir.kind !== 'COMPONENT') continue;
    const cls = String(ir.componentClass || 'COMPONENT');
    const od = Number(ir.odMm);
    const odLabel = Number.isFinite(od) && od > 0 ? od.toFixed(1) : '-';
    const key = `${cls}|${odLabel}`;
    if (!buckets.has(key)) buckets.set(key, { componentClass: cls, odLabel, count: 0, totalLengthM: 0 });
    const entry = buckets.get(key);
    entry.count += 1;
    if (Array.isArray(ir.ep1Mm) && Array.isArray(ir.ep2Mm)) {
      const dx = (Number(ir.ep2Mm[0]) || 0) - (Number(ir.ep1Mm[0]) || 0);
      const dy = (Number(ir.ep2Mm[1]) || 0) - (Number(ir.ep1Mm[1]) || 0);
      const dz = (Number(ir.ep2Mm[2]) || 0) - (Number(ir.ep1Mm[2]) || 0);
      entry.totalLengthM += Math.hypot(dx, dy, dz) / 1000;
    }
  }
  return [...buckets.values()].sort((a, b) => a.componentClass.localeCompare(b.componentClass) || b.count - a.count);
}

function buildSupportScheduleRows(items) {
  return (items || [])
    .filter((ir) => ir.kind === 'SUPPORT')
    .map((ir) => ({
      id: String(ir.id || ''),
      nodeId: String(ir.nodeId || ''),
      tag: String(ir.tag || ''),
      family: String(ir.family || 'SUPPORT'),
      gapLabel: Number(ir.gap?.gapMm) > 0 ? `${roundNum(Number(ir.gap.gapMm), 1)}mm` : '0',
      popupRequired: Boolean(ir.popupRequired),
      stateLabel: ir.popupRequired ? 'POPUP' : (ir.userOverridden ? 'OVRD' : 'OK')
    }));
}

function countSheetSummary(items) {
  let pipes = 0;
  let fittings = 0;
  let supports = 0;
  let popups = 0;
  for (const ir of items || []) {
    if (ir.kind === 'COMPONENT') {
      if (ir.componentClass === 'PIPE') pipes += 1;
      else fittings += 1;
    } else if (ir.kind === 'SUPPORT') {
      supports += 1;
      if (ir.popupRequired) popups += 1;
    }
  }
  return { pipes, fittings, supports, popups };
}

function formatDimensionLength(lengthMm, unit = 'mm') {
  if (unit === 'm') return `${(lengthMm / 1000).toFixed(2)} m`;
  return `${Math.round(lengthMm)} mm`;
}

function renderLengthDimensionsSvg(items, view, modelSpan, isLight, options, elements, bounds) {
  const unit = options.dimensionUnit === 'm' ? 'm' : 'mm';
  const dimAll = options.dimensionAllComponents === true;
  const minDimMm = Number(options.minDimensionLengthMm ?? 50);
  const dimColor = isLight ? '#0369a1' : '#7dd3fc';
  const pillBg = isLight ? '#ffffff' : '#0b1220';
  const fontSize = Math.max(12, Math.min(modelSpan * 0.022, modelSpan * 0.03));
  const sw = Math.max(1.5, fontSize * 0.09);
  const tickLen = fontSize * 0.52;
  const dimElements = [];

  for (const ir of items) {
    if (ir.kind !== 'COMPONENT' || !Array.isArray(ir.ep1Mm) || !Array.isArray(ir.ep2Mm)) continue;
    const isPipe = ir.componentClass === 'PIPE';
    const len3d = Math.hypot(
      (Number(ir.ep2Mm[0]) || 0) - (Number(ir.ep1Mm[0]) || 0),
      (Number(ir.ep2Mm[1]) || 0) - (Number(ir.ep1Mm[1]) || 0),
      (Number(ir.ep2Mm[2]) || 0) - (Number(ir.ep1Mm[2]) || 0)
    );
    if (len3d < (isPipe ? 1 : minDimMm)) continue;
    if (!isPipe && !dimAll && ir.componentClass !== 'VALVE' && ir.componentClass !== 'REDUCER') continue;

    const p1 = projectPointTo2D(ir.ep1Mm, view);
    const p2 = projectPointTo2D(ir.ep2Mm, view);
    const seg2d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const od = Math.max(Number(ir.odMm) || 100, 20);
    const offsetDist = Math.max(od * 1.15, fontSize * 1.45);
    const labelText = formatDimensionLength(len3d, unit);
    const pillW = Math.max(fontSize * 3.2, labelText.length * fontSize * 0.62 + fontSize * 0.7);
    const pillH = fontSize * 1.38;

    if (seg2d < fontSize * 0.6) {
      // Foreshortened / end-on component: emit compact true-length badge without degenerate witness lines
      const bx = p1.x + offsetDist * 0.7;
      const by = p1.y - offsetDist * 0.7;
      includePoint(bounds, bx - pillW / 2, by - pillH / 2);
      includePoint(bounds, bx + pillW / 2, by + pillH / 2);
      dimElements.push(`<g data-role="LENGTH_DIMENSION" data-id="${escapeXml(ir.id)}" data-length-mm="${roundNum(len3d, 1)}" data-foreshortened="true">`);
      dimElements.push(`<rect x="${fmt(bx - pillW / 2)}" y="${fmt(by - pillH / 2)}" width="${fmt(pillW)}" height="${fmt(pillH)}" rx="${fmt(fontSize * 0.25)}" fill="${pillBg}" fill-opacity="0.9" stroke="${dimColor}" stroke-width="${fmt(sw)}"/>`);
      dimElements.push(`<text x="${fmt(bx)}" y="${fmt(by + fontSize * 0.34)}" text-anchor="middle" fill="${dimColor}" font-family="ui-monospace,monospace" font-size="${fmt(fontSize)}" font-weight="600">${escapeXml(labelText)}</text>`);
      dimElements.push('</g>');
      continue;
    }

    const ux = (p2.x - p1.x) / seg2d;
    const uy = (p2.y - p1.y) / seg2d;
    // Choose upward-biased screen normal for consistent readability
    let nx = -uy;
    let ny = ux;
    if (ny > 0.25 || (Math.abs(ny) <= 0.25 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }

    const d1 = { x: p1.x + nx * offsetDist, y: p1.y + ny * offsetDist };
    const d2 = { x: p2.x + nx * offsetDist, y: p2.y + ny * offsetDist };
    const wExt1 = { x: p1.x + nx * (offsetDist + tickLen * 0.7), y: p1.y + ny * (offsetDist + tickLen * 0.7) };
    const wExt2 = { x: p2.x + nx * (offsetDist + tickLen * 0.7), y: p2.y + ny * (offsetDist + tickLen * 0.7) };
    const mx = (d1.x + d2.x) / 2;
    const my = (d1.y + d2.y) / 2;

    includePoint(bounds, wExt1.x, wExt1.y);
    includePoint(bounds, wExt2.x, wExt2.y);
    includePoint(bounds, mx - pillW / 2, my - pillH / 2);
    includePoint(bounds, mx + pillW / 2, my + pillH / 2);

    const tx = (ux + nx) * tickLen * 0.45;
    const ty = (uy + ny) * tickLen * 0.45;
    dimElements.push(`<g data-role="LENGTH_DIMENSION" data-id="${escapeXml(ir.id)}" data-length-mm="${roundNum(len3d, 1)}">`);
    dimElements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(wExt1.x)}" y2="${fmt(wExt1.y)}" stroke="${dimColor}" stroke-width="${fmt(sw * 0.75)}" stroke-opacity="0.7"/>`);
    dimElements.push(`<line x1="${fmt(p2.x)}" y1="${fmt(p2.y)}" x2="${fmt(wExt2.x)}" y2="${fmt(wExt2.y)}" stroke="${dimColor}" stroke-width="${fmt(sw * 0.75)}" stroke-opacity="0.7"/>`);
    dimElements.push(`<line x1="${fmt(d1.x)}" y1="${fmt(d1.y)}" x2="${fmt(d2.x)}" y2="${fmt(d2.y)}" stroke="${dimColor}" stroke-width="${fmt(sw)}"/>`);
    dimElements.push(`<line x1="${fmt(d1.x - tx)}" y1="${fmt(d1.y - ty)}" x2="${fmt(d1.x + tx)}" y2="${fmt(d1.y + ty)}" stroke="${dimColor}" stroke-width="${fmt(sw * 1.3)}"/>`);
    dimElements.push(`<line x1="${fmt(d2.x - tx)}" y1="${fmt(d2.y - ty)}" x2="${fmt(d2.x + tx)}" y2="${fmt(d2.y + ty)}" stroke="${dimColor}" stroke-width="${fmt(sw * 1.3)}"/>`);
    dimElements.push(`<rect x="${fmt(mx - pillW / 2)}" y="${fmt(my - pillH / 2)}" width="${fmt(pillW)}" height="${fmt(pillH)}" rx="${fmt(fontSize * 0.25)}" fill="${pillBg}" fill-opacity="0.92" stroke="${dimColor}" stroke-width="${fmt(sw * 0.75)}"/>`);
    dimElements.push(`<text x="${fmt(mx)}" y="${fmt(my + fontSize * 0.34)}" text-anchor="middle" fill="${dimColor}" font-family="ui-monospace,monospace" font-size="${fmt(fontSize)}" font-weight="600">${escapeXml(labelText)}</text>`);
    dimElements.push('</g>');
  }

  if (dimElements.length) {
    elements.push(`<g data-layer="LENGTH_DIMENSIONS">${dimElements.join('')}</g>`);
  }
}

function buildSupportIsonoteDisplayText(ir) {
  const explicit = String(ir.isonoteText || '').trim();
  if (explicit) return explicit;
  const head = ir.tag || ir.sourceNoteName || (ir.nodeId ? `N${ir.nodeId}` : ir.id);
  const gap = Number(ir.gap?.gapMm) > 0 ? ` GAP=${roundNum(Number(ir.gap.gapMm), 1)}mm` : '';
  const warn = ir.popupRequired ? ' [!]' : '';
  return `${head}: ${ir.family || 'SUPPORT'}${gap}${warn}`;
}

function renderIsonoteLabelsSvg(items, view, modelSpan, isLight, elements, bounds) {
  const supports = (items || []).filter((ir) => ir.kind === 'SUPPORT');
  if (!supports.length) return;
  const fontSize = Math.max(12, Math.min(modelSpan * 0.022, modelSpan * 0.032));
  const pillH = fontSize * 1.55;
  const leaderSw = Math.max(1.4, fontSize * 0.085);
  const baseOffset = Math.max(modelSpan * 0.055, fontSize * 2.4);
  const placedBoxes = [];
  const labelElements = [];

  for (let i = 0; i < supports.length; i += 1) {
    const ir = supports[i];
    const anchor = projectPointTo2D(ir.centerMm, view);
    const labelText = truncateText(buildSupportIsonoteDisplayText(ir), 42);
    const pillW = Math.max(fontSize * 4.5, labelText.length * fontSize * 0.6 + fontSize * 0.9);
    const borderColor = ir.popupRequired ? (isLight ? '#b45309' : '#fbbf24') : (isLight ? '#92400e' : '#f59e0b');
    const bgColor = isLight ? '#fffbeb' : '#1f1605';
    const textColor = isLight ? '#78350f' : '#fef3c7';

    // Alternate left/right placement slightly and vertically stagger colliding boxes
    const xSign = i % 2 === 0 ? 1 : -1;
    let cx = anchor.x + xSign * (baseOffset * 0.55 + pillW * 0.45);
    let cy = anchor.y - baseOffset;
    const collides = (x, y) => placedBoxes.some((b) => (
      x - pillW / 2 < b.x2 + fontSize * 0.25
      && x + pillW / 2 > b.x1 - fontSize * 0.25
      && y - pillH / 2 < b.y2 + fontSize * 0.25
      && y + pillH / 2 > b.y1 - fontSize * 0.25
    ));
    let attempts = 0;
    while (collides(cx, cy) && attempts < 10) {
      cy -= pillH * 1.28;
      attempts += 1;
    }

    const x1 = cx - pillW / 2;
    const y1 = cy - pillH / 2;
    placedBoxes.push({ x1, y1, x2: x1 + pillW, y2: y1 + pillH });

    includePoint(bounds, x1, y1);
    includePoint(bounds, x1 + pillW, y1 + pillH);
    const connectX = anchor.x <= cx ? x1 : x1 + pillW;
    labelElements.push(`<g data-role="ISONOTE_LABEL" data-support-id="${escapeXml(ir.id)}" data-node-id="${escapeXml(ir.nodeId || '')}">`);
    labelElements.push(`<line x1="${fmt(anchor.x)}" y1="${fmt(anchor.y)}" x2="${fmt(connectX)}" y2="${fmt(cy)}" stroke="${borderColor}" stroke-width="${fmt(leaderSw)}" stroke-dasharray="${fmt(fontSize * 0.35)} ${fmt(fontSize * 0.2)}"/>`);
    labelElements.push(`<circle cx="${fmt(anchor.x)}" cy="${fmt(anchor.y)}" r="${fmt(leaderSw * 1.7)}" fill="${borderColor}"/>`);
    labelElements.push(`<rect x="${fmt(x1)}" y="${fmt(y1)}" width="${fmt(pillW)}" height="${fmt(pillH)}" rx="${fmt(fontSize * 0.3)}" fill="${bgColor}" fill-opacity="0.94" stroke="${borderColor}" stroke-width="${fmt(leaderSw)}"/>`);
    labelElements.push(`<text x="${fmt(cx)}" y="${fmt(cy + fontSize * 0.34)}" text-anchor="middle" fill="${textColor}" font-family="ui-monospace,monospace" font-size="${fmt(fontSize)}" font-weight="600">${escapeXml(labelText)}</text>`);
    labelElements.push('</g>');
  }

  elements.push(`<g data-layer="ISONOTE_LABELS">${labelElements.join('')}</g>`);
}

function truncateText(text, maxLen) {
  const s = String(text ?? '');
  return s.length > maxLen ? `${s.slice(0, Math.max(1, maxLen - 1))}…` : s;
}

function renderSupportItemSvg(ir, view, palette, strokeFloor, elements, bounds) {
  const color = palette[ir.colorRole] || palette.warning;
  const anchor2d = projectPointTo2D(ir.centerMm, view);
  const od = Math.max(Number(ir.odMm) || 100, 20);
  const title = `${ir.family || 'SUPPORT'}${ir.popupRequired ? ' (popupRequired)' : ''}`;
  elements.push(`<g data-kind="SUPPORT" data-family="${escapeXml(ir.family)}" data-popup-required="${String(Boolean(ir.popupRequired))}" data-resolution-state="${escapeXml(ir.resolutionState)}"><title>${escapeXml(title)}</title>`);

  for (const p of ir.primitives || []) {
    const pColor = palette[p.colorRole] || color;
    if (p.kind === 'arrow') {
      drawSupportArrowSvg(p, anchor2d, od, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'coil') {
      drawSpringCoilSvg(p, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'warning_badge') {
      drawWarningBadgeSvg(p, view, pColor, strokeFloor, elements, bounds);
    } else if (p.kind === 'axis_cue') {
      const a = projectPointTo2D(p.startMm, view);
      const b = projectPointTo2D(p.endMm, view);
      includePoint(bounds, a.x, a.y);
      includePoint(bounds, b.x, b.y);
      elements.push(`<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="${pColor}" stroke-width="${fmt(Math.max(strokeFloor, od * 0.04))}" stroke-dasharray="${fmt(od * 0.12)} ${fmt(od * 0.08)}" data-role="${escapeXml(p.role)}"/>`);
    }
  }
  elements.push('</g>');
}

function drawSupportArrowSvg(arrow, anchor2d, od, view, color, strokeFloor, elements, bounds) {
  const dir2d = projectDirTo2D(arrow.dir, view);
  let tip2d = projectPointTo2D(arrow.tipMm, view);
  let base2d = projectPointTo2D(arrow.baseMm, view);

  // If an axial arrow's 3D radial lane collapses along camera forward, offset in 2D screen space.
  if (arrow.isAxialParallel && !dir2d.isForeshortened) {
    const perpX = -dir2d.dy;
    const perpY = dir2d.dx;
    const lateralProj = Math.abs((tip2d.x - anchor2d.x) * perpX + (tip2d.y - anchor2d.y) * perpY);
    if (lateralProj < od * 0.35) {
      const screenLane = od * (2 / 3);
      tip2d = { ...tip2d, x: tip2d.x + perpX * screenLane, y: tip2d.y + perpY * screenLane };
      base2d = { ...base2d, x: base2d.x + perpX * screenLane, y: base2d.y + perpY * screenLane };
    }
  }

  if (dir2d.isForeshortened) {
    const r = Math.max(arrow.headRadiusMm || od * 0.14, od * 0.18);
    includePoint(bounds, tip2d.x - r, tip2d.y - r);
    includePoint(bounds, tip2d.x + r, tip2d.y + r);
    const sw = Math.max(strokeFloor, r * 0.18);
    elements.push(`<g data-role="${escapeXml(arrow.role)}" data-foreshortened="true">`);
    elements.push(`<circle cx="${fmt(tip2d.x)}" cy="${fmt(tip2d.y)}" r="${fmt(r)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none"/>`);
    if (dir2d.depth >= 0) {
      elements.push(`<circle cx="${fmt(tip2d.x)}" cy="${fmt(tip2d.y)}" r="${fmt(r * 0.32)}" fill="${color}"/>`);
    } else {
      const d = r * 0.55;
      elements.push(`<path d="M ${fmt(tip2d.x - d)} ${fmt(tip2d.y - d)} L ${fmt(tip2d.x + d)} ${fmt(tip2d.y + d)} M ${fmt(tip2d.x - d)} ${fmt(tip2d.y + d)} L ${fmt(tip2d.x + d)} ${fmt(tip2d.y - d)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    }
    elements.push('</g>');
    return;
  }

  draw2DArrow(base2d, tip2d, color, Math.max(strokeFloor, arrow.stemRadiusMm * 2), Math.max(arrow.headLengthMm, od * 0.28), Math.max(arrow.headRadiusMm, od * 0.14), arrow.role, elements, bounds);
}

function drawSpringCoilSvg(coil, view, color, strokeFloor, elements, bounds) {
  const c2d = projectPointTo2D(coil.centerMm, view);
  const axisProj = projectDirTo2D(coil.axisDir, view);
  const crossProj = projectDirTo2D(coil.crossDir || [1, 0, 0], view);
  const axX = axisProj.isForeshortened ? 0 : axisProj.dx;
  const axY = axisProj.isForeshortened ? -1 : axisProj.dy;
  let crX = crossProj.isForeshortened ? 1 : crossProj.dx;
  let crY = crossProj.isForeshortened ? 0 : crossProj.dy;
  if (Math.abs(axX * crX + axY * crY) > 0.9) {
    crX = -axY;
    crY = axX;
  }
  const len = coil.lengthMm || 80;
  const rad = coil.coilRadiusMm || 24;
  const turns = Math.max(3, coil.coilCount || 5);
  const pts = [];
  for (let i = 0; i <= turns * 2; i += 1) {
    const t = i / (turns * 2) - 0.5;
    const amp = i === 0 || i === turns * 2 ? 0 : (i % 2 === 1 ? 1 : -1) * rad;
    const x = c2d.x + axX * len * t + crX * amp;
    const y = c2d.y + axY * len * t + crY * amp;
    pts.push(`${i === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(y)}`);
    includePoint(bounds, x, y);
  }
  const sw = Math.max(strokeFloor, coil.wireRadiusMm || 4);
  if (coil.bracketStartMm && coil.bracketEndMm) {
    const bs = projectPointTo2D(coil.bracketStartMm, view);
    const be = projectPointTo2D(coil.bracketEndMm, view);
    includePoint(bounds, bs.x, bs.y);
    includePoint(bounds, be.x, be.y);
    elements.push(`<line x1="${fmt(bs.x)}" y1="${fmt(bs.y)}" x2="${fmt(be.x)}" y2="${fmt(be.y)}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="SPRING_BRACKET"/>`);
  }
  elements.push(`<path d="${pts.join(' ')}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none" data-role="${escapeXml(coil.role)}"/>`);
}

function drawWarningBadgeSvg(badge, view, color, strokeFloor, elements, bounds) {
  const c = projectPointTo2D(badge.centerMm, view);
  const r = Math.max(badge.sizeMm || 40, 24) * 0.55;
  const p1 = `${fmt(c.x)},${fmt(c.y - r)}`;
  const p2 = `${fmt(c.x - r * 0.88)},${fmt(c.y + r * 0.72)}`;
  const p3 = `${fmt(c.x + r * 0.88)},${fmt(c.y + r * 0.72)}`;
  includePoint(bounds, c.x - r, c.y - r);
  includePoint(bounds, c.x + r, c.y + r);
  elements.push(`<polygon points="${p1} ${p2} ${p3}" fill="${color}" stroke="#111827" stroke-width="${fmt(strokeFloor)}" data-role="${escapeXml(badge.role)}"/>`);
  elements.push(`<text x="${fmt(c.x)}" y="${fmt(c.y + r * 0.48)}" text-anchor="middle" fill="#ffffff" stroke="none" font-family="sans-serif" font-weight="700" font-size="${fmt(r * 0.95)}">!</text>`);
}

function renderComponentItemSvg(ir, view, palette, strokeFloor, options, elements, bounds) {
  const cls = ir.componentClass;
  const color = palette[cls === 'VALVE' ? 'valve' : cls === 'FLANGE' ? 'flange' : cls === 'ELBOW' ? 'bend' : cls === 'PIPE' ? 'pipe' : 'fitting'];
  const p1 = projectPointTo2D(ir.ep1Mm, view);
  const p2 = projectPointTo2D(ir.ep2Mm, view);
  const dir2d = projectDirTo2D(ir.dir, view);
  const od = Math.max(Number(ir.odMm) || 100, 20);
  const r = od / 2;
  const sw = Math.max(strokeFloor, od * 0.055);
  elements.push(`<g data-kind="COMPONENT" data-class="${escapeXml(cls)}" data-subtype="${escapeXml(ir.subtype || '')}" data-id="${escapeXml(ir.id)}"><title>${escapeXml(`${cls}: ${ir.id}`)}</title>`);

  if (cls === 'ELBOW') {
    const arc = (ir.primitives || []).find((p) => p.kind === 'arc_elbow');
    const cp = projectPointTo2D(arc?.cpMm || ir.schematicHints?.cpMm || ir.ep1Mm, view);
    includePoint(bounds, p1.x, p1.y);
    includePoint(bounds, cp.x, cp.y);
    includePoint(bounds, p2.x, p2.y);
    elements.push(`<path d="M ${fmt(p1.x)} ${fmt(p1.y)} Q ${fmt(cp.x)} ${fmt(cp.y)} ${fmt(p2.x)} ${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, od * 0.12))}" fill="none" data-role="ELBOW_CURVE"/>`);
    elements.push('</g>');
    return;
  }

  // End-on foreshortening for vertical pipes/valves/flanges viewed down the bore
  if (dir2d.isForeshortened && (cls === 'VALVE' || cls === 'FLANGE')) {
    renderEndOnValveOrFlangeSvg(ir, p1, r, view, color, sw, elements, bounds);
    elements.push('</g>');
    return;
  }

  if (cls === 'FLANGE') {
    renderFlangeSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds);
  } else if (cls === 'VALVE') {
    renderValveSchematicSvg(ir, view, p1, p2, dir2d, r, color, palette.flange, sw, elements, bounds);
  } else if (cls === 'REDUCER') {
    renderReducerSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds);
  } else if (cls === 'TEE' || cls === 'OLET') {
    renderTeeOrOletSvg(ir, view, p1, p2, r, color, sw, elements, bounds);
  } else {
    includePoint(bounds, p1.x, p1.y);
    includePoint(bounds, p2.x, p2.y);
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, r * 0.3))}" data-role="${escapeXml(cls)}"/>`);
  }

  elements.push('</g>');
}

function renderEndOnValveOrFlangeSvg(ir, center2d, pipeR, view, color, sw, elements, bounds) {
  const outerR = Math.max(ir.schematicHints?.flangeRadiusMm || pipeR * 1.65, pipeR * 1.35);
  includePoint(bounds, center2d.x - outerR, center2d.y - outerR);
  includePoint(bounds, center2d.x + outerR, center2d.y + outerR);
  elements.push(`<circle cx="${fmt(center2d.x)}" cy="${fmt(center2d.y)}" r="${fmt(outerR)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none" data-end-on="true"/>`);
  elements.push(`<circle cx="${fmt(center2d.x)}" cy="${fmt(center2d.y)}" r="${fmt(pipeR * 0.72)}" stroke="${color}" stroke-width="${fmt(sw * 0.75)}" fill="none"/>`);
  if (ir.componentClass === 'VALVE') {
    const op = projectDirTo2D(ir.operatorDir || [1, 0, 0], view);
    const ox = op.isForeshortened ? 0 : op.dx;
    const oy = op.isForeshortened ? -1 : op.dy;
    const stemEndX = center2d.x + ox * outerR * 1.65;
    const stemEndY = center2d.y + oy * outerR * 1.65;
    includePoint(bounds, stemEndX, stemEndY);
    elements.push(`<line x1="${fmt(center2d.x)}" y1="${fmt(center2d.y)}" x2="${fmt(stemEndX)}" y2="${fmt(stemEndY)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    elements.push(`<circle cx="${fmt(stemEndX)}" cy="${fmt(stemEndY)}" r="${fmt(pipeR * 0.35)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="none"/>`);
  }
}

function renderFlangeSchematicSvg(ir, p1, p2, dir2d, r, color, sw, elements, bounds) {
  const halfBar = Math.max(ir.schematicHints?.flangeRadiusMm || r * 1.65, r * 1.3);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const sub = ir.subtype;
  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);

  const drawBar = (pt, role) => {
    const x1 = pt.x - nx * halfBar;
    const y1 = pt.y - ny * halfBar;
    const x2 = pt.x + nx * halfBar;
    const y2 = pt.y + ny * halfBar;
    includePoint(bounds, x1, y1);
    includePoint(bounds, x2, y2);
    elements.push(`<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="${color}" stroke-width="${fmt(sw * 1.35)}" data-role="${role}"/>`);
  };

  if (sub === 'FLANGE_PAIR') {
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const gap = Math.max(sw * 1.8, r * 0.24);
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    drawBar({ x: midX - dir2d.dx * gap, y: midY - dir2d.dy * gap }, 'FLANGE_BAR_A');
    drawBar({ x: midX + dir2d.dx * gap, y: midY + dir2d.dy * gap }, 'FLANGE_BAR_B');
    return;
  }

  if (sub === 'FLANGE_BLIND') {
    elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    drawBar(p2, 'FLANGE_BLIND_BAR');
    return;
  }

  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
  const matingPt = ir.schematicHints?.matingFace === 'EP1' ? p1 : p2;
  drawBar(matingPt, 'FLANGE_FACE_BAR');
}

function renderValveSchematicSvg(ir, view, p1, p2, dir2d, r, color, flangeColor, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  const halfBody = Math.max(r * 1.35, 18);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const cpFrac = clampFrac(hints.cpFraction ?? 0.5);
  const midX = p1.x + (p2.x - p1.x) * cpFrac;
  const midY = p1.y + (p2.y - p1.y) * cpFrac;
  const bodySpan = Math.max(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.65, halfBody * 1.5);
  const b1 = { x: midX - dir2d.dx * (bodySpan / 2), y: midY - dir2d.dy * (bodySpan / 2) };
  const b2 = { x: midX + dir2d.dx * (bodySpan / 2), y: midY + dir2d.dy * (bodySpan / 2) };

  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);

  if (ir.endPrep === 'FLANGED') {
    for (const pt of [p1, p2]) {
      const fx1 = pt.x - nx * halfBody * 1.05;
      const fy1 = pt.y - ny * halfBody * 1.05;
      const fx2 = pt.x + nx * halfBody * 1.05;
      const fy2 = pt.y + ny * halfBody * 1.05;
      includePoint(bounds, fx1, fy1);
      includePoint(bounds, fx2, fy2);
      elements.push(`<line x1="${fmt(fx1)}" y1="${fmt(fy1)}" x2="${fmt(fx2)}" y2="${fmt(fy2)}" stroke="${flangeColor}" stroke-width="${fmt(sw * 1.2)}" data-role="VALVE_END_FLANGE"/>`);
    }
  }

  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(sw)}"/>`);

  if (hints.valveSubtype === 'VALVE_CHECK') {
    const flow = projectDirTo2D(hints.flowDir || ir.dir, view);
    const fx = flow.isForeshortened ? dir2d.dx : flow.dx;
    const fy = flow.isForeshortened ? dir2d.dy : flow.dy;
    const tip = { x: midX + fx * (bodySpan * 0.45), y: midY + fy * (bodySpan * 0.45) };
    const tail = { x: midX - fx * (bodySpan * 0.45), y: midY - fy * (bodySpan * 0.45) };
    const w1 = `${fmt(tail.x + nx * halfBody)},${fmt(tail.y + ny * halfBody)}`;
    const w2 = `${fmt(tail.x - nx * halfBody)},${fmt(tail.y - ny * halfBody)}`;
    const stop1 = { x: tip.x + nx * halfBody, y: tip.y + ny * halfBody };
    const stop2 = { x: tip.x - nx * halfBody, y: tip.y - ny * halfBody };
    includePoint(bounds, stop1.x, stop1.y);
    includePoint(bounds, stop2.x, stop2.y);
    elements.push(`<polygon points="${w1} ${w2} ${fmt(tip.x)},${fmt(tip.y)}" fill="${color}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="VALVE_CHECK_SYMBOL"/>`);
    elements.push(`<line x1="${fmt(stop1.x)}" y1="${fmt(stop1.y)}" x2="${fmt(stop2.x)}" y2="${fmt(stop2.y)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
    return;
  }

  if (hints.valveSubtype === 'VALVE_BUTTERFLY') {
    const top = { x: midX + nx * halfBody, y: midY + ny * halfBody };
    const bot = { x: midX - nx * halfBody, y: midY - ny * halfBody };
    includePoint(bounds, top.x, top.y);
    includePoint(bounds, bot.x, bot.y);
    elements.push(`<line x1="${fmt(top.x)}" y1="${fmt(top.y)}" x2="${fmt(bot.x)}" y2="${fmt(bot.y)}" stroke="${color}" stroke-width="${fmt(sw * 1.3)}" data-role="BUTTERFLY_DISC"/>`);
    elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.42)}" fill="${color}"/>`);
  } else {
    // Canonical bowtie glyph: two opposing triangles meeting at center
    const l1 = `${fmt(b1.x + nx * halfBody)},${fmt(b1.y + ny * halfBody)}`;
    const l2 = `${fmt(b1.x - nx * halfBody)},${fmt(b1.y - ny * halfBody)}`;
    const r1 = `${fmt(b2.x + nx * halfBody)},${fmt(b2.y + ny * halfBody)}`;
    const r2 = `${fmt(b2.x - nx * halfBody)},${fmt(b2.y - ny * halfBody)}`;
    includePoint(bounds, b1.x + nx * halfBody, b1.y + ny * halfBody);
    includePoint(bounds, b2.x - nx * halfBody, b2.y - ny * halfBody);
    elements.push(`<polygon points="${l1} ${l2} ${fmt(midX)},${fmt(midY)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.22" data-role="BOWTIE_A"/>`);
    elements.push(`<polygon points="${r1} ${r2} ${fmt(midX)},${fmt(midY)}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.22" data-role="BOWTIE_B"/>`);
    if (hints.valveSubtype === 'VALVE_GLOBE') {
      elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.4)}" fill="${color}"/>`);
    } else if (hints.valveSubtype === 'VALVE_BALL' || hints.valveSubtype === 'VALVE_PLUG') {
      elements.push(`<circle cx="${fmt(midX)}" cy="${fmt(midY)}" r="${fmt(halfBody * 0.42)}" fill="#0f172a" stroke="${color}" stroke-width="${fmt(sw)}"/>`);
    }
  }

  // Stem & Operator in projected operatorDir (or screen normal fallback)
  const op2d = projectDirTo2D(hints.operatorDir || ir.operatorDir || [0, 1, 0], view);
  const sx = op2d.isForeshortened ? nx : op2d.dx;
  const sy = op2d.isForeshortened ? ny : op2d.dy;
  const stemLen = halfBody * 1.45;
  const tipX = midX + sx * stemLen;
  const tipY = midY + sy * stemLen;
  includePoint(bounds, tipX, tipY);
  elements.push(`<line x1="${fmt(midX)}" y1="${fmt(midY)}" x2="${fmt(tipX)}" y2="${fmt(tipY)}" stroke="${color}" stroke-width="${fmt(sw)}" data-role="VALVE_STEM_SVG"/>`);

  const opPerpX = -sy;
  const opPerpY = sx;
  if (hints.operatorStyle === 'actuator') {
    const actR = halfBody * 0.85;
    elements.push(`<path d="M ${fmt(tipX - opPerpX * actR)} ${fmt(tipY - opPerpY * actR)} A ${fmt(actR)} ${fmt(actR)} 0 0 1 ${fmt(tipX + opPerpX * actR)} ${fmt(tipY + opPerpY * actR)} Z" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.3"/>`);
  } else if (hints.operatorStyle === 'lever') {
    const lx = tipX + dir2d.dx * halfBody * 1.1;
    const ly = tipY + dir2d.dy * halfBody * 1.1;
    includePoint(bounds, lx, ly);
    elements.push(`<line x1="${fmt(tipX)}" y1="${fmt(tipY)}" x2="${fmt(lx)}" y2="${fmt(ly)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
  } else {
    const hw = halfBody * 0.9;
    elements.push(`<line x1="${fmt(tipX - opPerpX * hw)}" y1="${fmt(tipY - opPerpY * hw)}" x2="${fmt(tipX + opPerpX * hw)}" y2="${fmt(tipY + opPerpY * hw)}" stroke="${color}" stroke-width="${fmt(sw * 1.2)}"/>`);
  }
}

function renderReducerSchematicSvg(ir, p1, p2, dir2d, fallbackR, color, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  const r1 = Math.max(hints.radiusStartMm || fallbackR, 6);
  const r2 = Math.max(hints.radiusEndMm || fallbackR * 0.7, 6);
  const nx = -dir2d.dy;
  const ny = dir2d.dx;
  const pts = [
    [p1.x + nx * r1, p1.y + ny * r1],
    [p2.x + nx * r2, p2.y + ny * r2],
    [p2.x - nx * r2, p2.y - ny * r2],
    [p1.x - nx * r1, p1.y - ny * r1]
  ];
  pts.forEach(([x, y]) => includePoint(bounds, x, y));
  elements.push(`<polygon points="${pts.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ')}" stroke="${color}" stroke-width="${fmt(sw)}" fill="${color}" fill-opacity="0.16" data-role="REDUCER_TRAPEZOID"/>`);
}

function renderTeeOrOletSvg(ir, view, p1, p2, r, color, sw, elements, bounds) {
  const hints = ir.schematicHints || {};
  includePoint(bounds, p1.x, p1.y);
  includePoint(bounds, p2.x, p2.y);
  elements.push(`<line x1="${fmt(p1.x)}" y1="${fmt(p1.y)}" x2="${fmt(p2.x)}" y2="${fmt(p2.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, r * 0.35))}" data-role="${escapeXml(ir.componentClass)}_RUN"/>`);
  if (hints.cpMm && hints.bpMm) {
    const cp = projectPointTo2D(hints.cpMm, view);
    const bp = projectPointTo2D(hints.bpMm, view);
    includePoint(bounds, cp.x, cp.y);
    includePoint(bounds, bp.x, bp.y);
    elements.push(`<line x1="${fmt(cp.x)}" y1="${fmt(cp.y)}" x2="${fmt(bp.x)}" y2="${fmt(bp.y)}" stroke="${color}" stroke-width="${fmt(Math.max(sw, (hints.branchRadiusMm || r) * 0.35))}" data-role="TEE_BRANCH"/>`);
    elements.push(`<circle cx="${fmt(cp.x)}" cy="${fmt(cp.y)}" r="${fmt(Math.max(sw * 1.4, r * 0.3))}" fill="${color}"/>`);
  }
}

function draw2DArrow(base, tip, color, stemW, headLen, headRadius, role, elements, bounds) {
  const dx = tip.x - base.x;
  const dy = tip.y - base.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const actualHeadLen = Math.min(headLen, len * 0.45);
  const shaftEndX = tip.x - ux * actualHeadLen;
  const shaftEndY = tip.y - uy * actualHeadLen;
  const px = -uy * headRadius;
  const py = ux * headRadius;
  includePoint(bounds, base.x, base.y);
  includePoint(bounds, tip.x, tip.y);
  includePoint(bounds, shaftEndX + px, shaftEndY + py);
  includePoint(bounds, shaftEndX - px, shaftEndY - py);
  elements.push(`<g data-role="${escapeXml(role)}">`);
  elements.push(`<line x1="${fmt(base.x)}" y1="${fmt(base.y)}" x2="${fmt(shaftEndX)}" y2="${fmt(shaftEndY)}" stroke="${color}" stroke-width="${fmt(stemW)}"/>`);
  elements.push(`<polygon points="${fmt(tip.x)},${fmt(tip.y)} ${fmt(shaftEndX + px)},${fmt(shaftEndY + py)} ${fmt(shaftEndX - px)},${fmt(shaftEndY - py)}" fill="${color}"/>`);
  elements.push('</g>');
}

function createBounds() {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function includePoint(bounds, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < bounds.minX) bounds.minX = x;
  if (y < bounds.minY) bounds.minY = y;
  if (x > bounds.maxX) bounds.maxX = x;
  if (y > bounds.maxY) bounds.maxY = y;
}

function finalizeViewBox(bounds, padding, minSize) {
  if (!Number.isFinite(bounds.minX)) {
    return { minX: -minSize / 2, minY: -minSize / 2, width: minSize, height: minSize };
  }
  const w = Math.max(bounds.maxX - bounds.minX, minSize * 0.5);
  const h = Math.max(bounds.maxY - bounds.minY, minSize * 0.5);
  const pad = Math.max(padding, Math.max(w, h) * 0.14);
  return {
    minX: fmt(bounds.minX - pad),
    minY: fmt(bounds.minY - pad),
    width: fmt(w + pad * 2),
    height: fmt(h + pad * 2)
  };
}

function clampFrac(v) {
  return Math.min(0.85, Math.max(0.15, Number(v) || 0.5));
}

function fmt(v) {
  return String(roundNum(v, 2));
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
