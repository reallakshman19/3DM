/**
 * Builds RVM-writer-safe 3D stroke-vector text (code-8 cylinder strokes) and
 * collision-free ISONOTE plaque geometry visible in any external RVM viewer as well
 * as Three.js preview scenes.
 */

const GLYPH_POLYLINES = Object.freeze({
  ' ': [],
  A: [[[0, 0], [0, 0.72], [0.2, 1], [0.8, 1], [1, 0.72], [1, 0]], [[0, 0.45], [1, 0.45]]],
  B: [[[0, 0], [0, 1], [0.78, 1], [0.95, 0.85], [0.95, 0.62], [0.78, 0.5], [0, 0.5]], [[0.78, 0.5], [0.98, 0.35], [0.98, 0.14], [0.78, 0], [0, 0]]],
  C: [[[1, 0.82], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0], [0.78, 0], [1, 0.18]]],
  D: [[[0, 0], [0, 1], [0.7, 1], [1, 0.76], [1, 0.24], [0.7, 0], [0, 0]]],
  E: [[[0.95, 1], [0, 1], [0, 0], [0.95, 0]], [[0, 0.5], [0.75, 0.5]]],
  F: [[[0.95, 1], [0, 1], [0, 0]], [[0, 0.5], [0.75, 0.5]]],
  G: [[[1, 0.82], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0], [0.82, 0], [1, 0.18], [1, 0.48], [0.55, 0.48]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.2, 1], [0.8, 1]], [[0.5, 1], [0.5, 0]], [[0.2, 0], [0.8, 0]]],
  J: [[[0.25, 1], [0.95, 1]], [[0.8, 1], [0.8, 0.2], [0.58, 0], [0.22, 0], [0, 0.22]]],
  K: [[[0, 0], [0, 1]], [[1, 1], [0, 0.42], [1, 0]]],
  L: [[[0, 1], [0, 0], [0.95, 0]]],
  M: [[[0, 0], [0, 1], [0.5, 0.35], [1, 1], [1, 0]]],
  N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
  O: [[[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0]]],
  P: [[[0, 0], [0, 1], [0.78, 1], [1, 0.82], [1, 0.62], [0.78, 0.46], [0, 0.46]]],
  Q: [[[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0]], [[0.55, 0.28], [1, 0]]],
  R: [[[0, 0], [0, 1], [0.78, 1], [1, 0.82], [1, 0.62], [0.78, 0.48], [0, 0.48]], [[0.55, 0.48], [1, 0]]],
  S: [[[1, 0.85], [0.78, 1], [0.22, 1], [0, 0.84], [0, 0.64], [0.22, 0.5], [0.78, 0.5], [1, 0.36], [1, 0.16], [0.78, 0], [0.22, 0], [0, 0.15]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  U: [[[0, 1], [0, 0.22], [0.22, 0], [0.78, 0], [1, 0.22], [1, 1]]],
  V: [[[0, 1], [0.5, 0], [1, 1]]],
  W: [[[0, 1], [0.22, 0], [0.5, 0.55], [0.78, 0], [1, 1]]],
  X: [[[0, 1], [1, 0]], [[0, 0], [1, 1]]],
  Y: [[[0, 1], [0.5, 0.48], [1, 1]], [[0.5, 0.48], [0.5, 0]]],
  Z: [[[0, 1], [1, 1], [0, 0], [1, 0]]],
  0: [[[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0]], [[0.15, 0.15], [0.85, 0.85]]],
  1: [[[0.25, 0.78], [0.55, 1], [0.55, 0]], [[0.2, 0], [0.9, 0]]],
  2: [[[0, 0.8], [0.22, 1], [0.78, 1], [1, 0.82], [1, 0.62], [0, 0], [1, 0]]],
  3: [[[0, 0.84], [0.22, 1], [0.78, 1], [1, 0.82], [1, 0.64], [0.78, 0.52], [0.35, 0.52]], [[0.78, 0.52], [1, 0.36], [1, 0.16], [0.78, 0], [0.22, 0], [0, 0.16]]],
  4: [[[0.8, 0], [0.8, 1], [0, 0.34], [1, 0.34]]],
  5: [[[0.95, 1], [0.05, 1], [0.05, 0.56], [0.78, 0.56], [1, 0.4], [1, 0.16], [0.78, 0], [0.2, 0], [0, 0.16]]],
  6: [[[0.88, 0.88], [0.68, 1], [0.24, 1], [0, 0.76], [0, 0.18], [0.22, 0], [0.78, 0], [1, 0.18], [1, 0.38], [0.78, 0.52], [0, 0.52]]],
  7: [[[0, 1], [1, 1], [0.35, 0]]],
  8: [[[0.22, 0.52], [0.78, 0.52], [0.96, 0.66], [0.96, 0.86], [0.76, 1], [0.24, 1], [0.04, 0.86], [0.04, 0.66], [0.22, 0.52], [0, 0.38], [0, 0.16], [0.22, 0], [0.78, 0], [1, 0.16], [1, 0.38], [0.78, 0.52]]],
  9: [[[1, 0.48], [0.22, 0.48], [0, 0.64], [0, 0.84], [0.22, 1], [0.78, 1], [1, 0.82], [1, 0.22], [0.76, 0], [0.25, 0], [0.06, 0.14]]],
  '-': [[[0.15, 0.5], [0.85, 0.5]]],
  '+': [[[0.15, 0.5], [0.85, 0.5]], [[0.5, 0.15], [0.5, 0.85]]],
  '_': [[[0.05, 0], [0.95, 0]]],
  '=': [[[0.12, 0.64], [0.88, 0.64]], [[0.12, 0.36], [0.88, 0.36]]],
  '/': [[[0.15, 0], [0.85, 1]]],
  '\\': [[[0.15, 1], [0.85, 0]]],
  '(': [[[0.75, 1], [0.38, 0.72], [0.38, 0.28], [0.75, 0]]],
  ')': [[[0.25, 1], [0.62, 0.72], [0.62, 0.28], [0.25, 0]]],
  '[': [[[0.75, 1], [0.35, 1], [0.35, 0], [0.75, 0]]],
  ']': [[[0.25, 1], [0.65, 1], [0.65, 0], [0.25, 0]]],
  ':': [[[0.5, 0.68], [0.5, 0.82]], [[0.5, 0.18], [0.5, 0.32]]],
  ';': [[[0.5, 0.68], [0.5, 0.82]], [[0.55, 0.32], [0.4, 0.08]]],
  '.': [[[0.5, 0.06], [0.5, 0.22]]],
  ',': [[[0.56, 0.24], [0.38, 0]]],
  "'": [[[0.5, 0.72], [0.5, 0.98]]],
  '"': [[[0.35, 0.72], [0.35, 0.98]], [[0.65, 0.72], [0.65, 0.98]]],
  '!': [[[0.5, 1], [0.5, 0.36]], [[0.5, 0.06], [0.5, 0.2]]],
  '?': [[[0.15, 0.82], [0.35, 1], [0.72, 1], [0.9, 0.82], [0.9, 0.62], [0.5, 0.44], [0.5, 0.32]], [[0.5, 0.06], [0.5, 0.2]]],
  '*': [[[0.5, 0.25], [0.5, 0.85]], [[0.2, 0.38], [0.8, 0.72]], [[0.2, 0.72], [0.8, 0.38]]],
  '#': [[[0.32, 0.08], [0.32, 0.92]], [[0.68, 0.08], [0.68, 0.92]], [[0.1, 0.66], [0.9, 0.66]], [[0.1, 0.34], [0.9, 0.34]]],
  '%': [[[0.15, 0], [0.85, 1]], [[0.16, 0.8], [0.32, 0.8]], [[0.68, 0.2], [0.84, 0.2]]],
  '&': [[[0.9, 0], [0.1, 0.68], [0.1, 0.88], [0.32, 1], [0.64, 1], [0.8, 0.84], [0.68, 0.66], [0.08, 0.34], [0.08, 0.14], [0.28, 0], [0.68, 0], [0.96, 0.38]]]
});

export function formatIsonotePlaqueLines(rawText, supportTag = '') {
  const cleaned = String(rawText || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const isonoteSyntax = cleaned.match(/^:\/([^\s:]+)\s*:ISONOTE\s*'([^']*)'$/i);
  if (isonoteSyntax) {
    const tag = isonoteSyntax[1].trim();
    const body = isonoteSyntax[2].trim();
    const bodyLines = wrapPlaqueText(body, 20, 2);
    return [tag.toUpperCase(), ...bodyLines].filter(Boolean);
  }
  if (!cleaned && supportTag) {
    return [String(supportTag).trim().toUpperCase()];
  }
  const explicitRows = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (explicitRows.length > 1) {
    return explicitRows.flatMap((row) => wrapPlaqueText(row, 22, 2)).slice(0, 3);
  }
  return wrapPlaqueText(cleaned || String(supportTag || 'ISONOTE'), 20, 3);
}

export function buildIsonoteSignageGeometry({
  anchorPoint,
  tangent,
  od,
  supportScale = 1,
  rawText = '',
  supportTag = '',
  nodeKey = 'NODE',
  modelUp = [0, 1, 0],
  isUxml = false,
  boxMaterial = 11,
  textMaterial = 29,
  includeStem = true
}) {
  const sScale = Math.min(4, Math.max(0.4, Number(supportScale) || 1));
  const boardReach = Math.max(0.95, Math.min(sScale * 1.1, 1.85));
  const boardScale = Math.max(0.85, Math.min(Math.sqrt(sScale), 1.6));
  const effOd = Math.max(Number(od) || 100, 80);
  const up = normalize(modelUp);
  const isZUp = up[2] > 0.5;
  const tan = normalize(tangent || [1, 0, 0]);
  const lines = formatIsonotePlaqueLines(rawText, supportTag);
  const maxCols = Math.max(4, ...lines.map((line) => line.length));

  const charH = Math.max(effOd * 0.28, 44) * boardScale;
  const charW = charH * 0.62;
  const charAdv = charH * 0.86;
  const lineGap = charH * 0.44;
  const lineAdv = charH + lineGap;
  const strokeR = Math.max(charH * 0.095, 4.2);
  const padX = charH * 0.5;
  const padY = charH * 0.4;

  const textBlockW = maxCols * charAdv - (charAdv - charW);
  const textBlockH = lines.length * charH + Math.max(0, lines.length - 1) * lineGap;
  const boxWide = Math.max(textBlockW + padX * 2, Math.max(effOd * 2.1, 260) * boardScale);
  const boxTall = Math.max(textBlockH + padY * 2, Math.max(effOd * 0.85, 100) * boardScale);
  const boxThin = Math.max(strokeR * 1.05, 6) * Math.min(boardScale, 1.25);

  const uAxis = [1, 0, 0];
  const vAxis = isZUp ? [0, 0, 1] : [0, 1, 0];
  const nAxis = normalize(cross(uAxis, vAxis)); // [0, -1, 0] in Z-up, [0, 0, 1] in Y-up

  const radialClear = effOd * 0.5 + Math.max(effOd * 1.35, 210) * boardReach;
  const isVerticalPipe = Math.abs(dot(tan, up)) >= 0.85;
  let boardPos;
  if (isVerticalPipe) {
    // Keep vertical-run plaques cleanly left of pipe & support/spring symbols with inner edge clear.
    const horizOut = [-1, 0, 0];
    boardPos = add(
      add(anchorPoint, scale(horizOut, radialClear + boxWide * 0.5)),
      scale(up, Math.max(effOd * 0.5, 85) * boardReach)
    );
  } else {
    const perpUp = perpendicularUp(tan, up);
    const rawLat = cross(tan, perpUp);
    let lat = vecLength(rawLat) > 1e-6 ? normalize(rawLat) : orthogonal(tan, up);
    // Bias horizontal-run offset toward front/camera side (-Y in Z-up, +Z in Y-up).
    const frontBias = isZUp ? lat[1] > 0.25 : lat[2] < -0.25;
    if (frontBias) lat = scale(lat, -1);
    boardPos = add(
      add(anchorPoint, scale(lat, Math.max(effOd * 1.05, 150) * boardReach)),
      scale(perpUp, radialClear + boxTall * 0.5)
    );
  }

  const safeKey = safeAnnotationKey(nodeKey);
  const plaquePrimitives = [{
    kind: 'box',
    name: `ISONOTE_BOARD_BOX_${safeKey}`,
    center: boardPos,
    direction: nAxis,
    basis: { x: uAxis, y: vAxis, z: nAxis },
    lengths: [boxWide, boxTall, boxThin],
    material: boxMaterial,
    ...(isUxml ? {} : { exportedRvmGeometry: true })
  }];

  if (includeStem) {
    const attach = nearestPlaqueEdgePoint(anchorPoint, boardPos, uAxis, vAxis, boxWide, boxTall);
    const stemVec = sub(attach, anchorPoint);
    const stemLen = vecLength(stemVec);
    if (stemLen > 1e-3) {
      plaquePrimitives.push({
        kind: 'cylinder',
        name: `ISONOTE_CALLOUT_STEM_${safeKey}`,
        center: scale(add(anchorPoint, attach), 0.5),
        direction: normalize(stemVec),
        radius: Math.max(effOd * 0.032, 4.5) * Math.min(Math.max(sScale * 0.75, 0.75), 1.6),
        length: stemLen,
        material: boxMaterial,
        ...(isUxml ? {} : { exportedRvmGeometry: true })
      });
    }
  }

  const strokePrimitives = buildVectorTextPrimitives({
    lines,
    center: boardPos,
    uAxis,
    vAxis,
    charH,
    charW,
    charAdv,
    lineAdv,
    textBlockH,
    strokeR,
    safeKey,
    material: textMaterial,
    isUxml
  });

  return {
    boardPos,
    lines,
    plaquePrimitives,
    strokePrimitives,
    boxWide,
    boxTall,
    boxThin
  };
}

function buildVectorTextPrimitives({
  lines,
  center,
  uAxis,
  vAxis,
  charH,
  charW,
  charAdv,
  lineAdv,
  textBlockH,
  strokeR,
  safeKey,
  material,
  isUxml
}) {
  const primitives = [];
  let idx = 0;

  for (let row = 0; row < lines.length; row += 1) {
    const line = lines[row];
    if (!line.length) continue;
    const lineW = line.length * charAdv - (charAdv - charW);
    const xStart = -lineW / 2;
    const yBottom = textBlockH / 2 - charH - row * lineAdv;

    for (let col = 0; col < line.length; col += 1) {
      const ch = line[col];
      const polylines = GLYPH_POLYLINES[ch] ?? GLYPH_POLYLINES[ch.toUpperCase()] ?? GLYPH_POLYLINES['-'];
      const charX0 = xStart + col * charAdv;

      for (const poly of polylines) {
        for (let s = 0; s < poly.length - 1; s += 1) {
          const [x0, y0] = poly[s];
          const [x1, y1] = poly[s + 1];
          const p0 = add(center, add(scale(uAxis, charX0 + x0 * charW), scale(vAxis, yBottom + y0 * charH)));
          const p1 = add(center, add(scale(uAxis, charX0 + x1 * charW), scale(vAxis, yBottom + y1 * charH)));
          const delta = sub(p1, p0);
          const segLen = vecLength(delta);
          if (!(segLen > 1e-4)) continue;
          const dir = scale(delta, 1 / segLen);
          const pad = Math.min(strokeR * 0.38, segLen * 0.45);
          const fullStart = sub(p0, scale(dir, pad));
          const fullEnd = add(p1, scale(dir, pad));
          const fullLen = segLen + pad * 2;
          idx += 1;
          primitives.push({
            kind: 'cylinder',
            name: `ISONOTE_TEXT_${safeKey}_${idx}`,
            center: scale(add(fullStart, fullEnd), 0.5),
            direction: dir,
            radius: strokeR,
            length: fullLen,
            material,
            ...(isUxml ? {} : { exportedRvmGeometry: true })
          });
        }
      }
    }
  }

  return primitives;
}

function wrapPlaqueText(text, maxCols = 20, maxLines = 3) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxCols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxCols) {
          lines.push(word.slice(i, i + maxCols));
        }
      }
    } else if (current.length + 1 + word.length <= maxCols) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxCols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxCols) {
          lines.push(word.slice(i, i + maxCols));
        }
        current = '';
      }
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = kept[maxLines - 1];
  kept[maxLines - 1] = last.length > maxCols - 2 ? `${last.slice(0, maxCols - 2)}..` : `${last}..`;
  return kept;
}

function nearestPlaqueEdgePoint(anchorPoint, boardCenter, uAxis, vAxis, wide, tall) {
  const rel = sub(anchorPoint, boardCenter);
  const u = clamp(dot(rel, uAxis), -wide / 2, wide / 2);
  const v = clamp(dot(rel, vAxis), -tall / 2, tall / 2);
  return add(boardCenter, add(scale(uAxis, u), scale(vAxis, v)));
}

function safeAnnotationKey(value) {
  return String(value || 'NODE').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'NODE';
}

function perpendicularUp(dir, modelUp) {
  const d = normalize(dir);
  const up = normalize(modelUp || [0, 1, 0]);
  const proj = sub(up, scale(d, dot(up, d)));
  if (vecLength(proj) > 0.25) return normalize(proj);
  return orthogonal(d, up);
}

function orthogonal(dir, up) {
  const d = normalize(dir);
  const ref = Math.abs(dot(d, [0, 1, 0])) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cand = cross(d, ref);
  return vecLength(cand) > 1e-6 ? normalize(cand) : normalize(up || [0, 1, 0]);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale(v, f) { return [v[0] * f, v[1] * f, v[2] * f]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}
function vecLength(v) { return Math.hypot(v[0], v[1], v[2]); }
function normalize(v) {
  const len = vecLength(v);
  return len > 1e-12 ? [v[0] / len, v[1] / len, v[2] / len] : [1, 0, 0];
}
