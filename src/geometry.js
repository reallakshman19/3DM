import * as THREE from 'three';

export const COLORS = { pipe: 0xf0f4f8, rigid: 0x8fb2d8, valve: 0x21d4c4, bend: 0x67d4ef, rest: 0xf8c34a, guide: 0x18d5c0, lineStop: 0xf2a93b, holddown: 0xf05ab9, spring: 0xd273ff, warning: 0xff8c73, isonote: 0x211b2e, node: 0x66c8ff, text: 0xffffff };

export function mat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide, ...opts }); }
export function vectorFrom(p, scale = 0.01) { return new THREE.Vector3(p.x * scale, p.y * scale, p.z * scale); }

export function cylinderBetween(a, b, radius, material, radialSegments = 16, name = 'cylinder') {
  const delta = b.clone().sub(a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, Math.max(delta.length(), 0.0001), radialSegments, 1, false), material);
  mesh.name = name;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
  return mesh;
}

export function createTextPlane(text, options = {}) {
  const { width = 512, height = 192, fontSize = 34, bg = 'rgba(20,18,32,0.90)', fg = '#ffffff', border = '#ffc56e', lineHeight = 1.18, padding = 18, scale = 1, name = 'text-plane' } = options;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    const fallback = new THREE.Mesh(
      new THREE.PlaneGeometry((width / 120) * scale, (height / 120) * scale),
      new THREE.MeshBasicMaterial({ color: COLORS.text, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
    );
    fallback.name = name;
    fallback.userData = { textPlaneFallback: true, text: String(text || '') };
    return fallback;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  roundRect(ctx, 5, 5, width - 10, height - 10, 18, bg, border, 4);
  ctx.font = `700 ${fontSize}px Arial, sans-serif`;
  ctx.fillStyle = fg;
  ctx.textBaseline = 'top';
  const lines = wrapText(ctx, String(text || ''), width - padding * 2, 5);
  const y0 = Math.max(padding, (height - lines.length * fontSize * lineHeight) / 2);
  lines.forEach((line, i) => ctx.fillText(line, padding, y0 + i * fontSize * lineHeight));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((width / 120) * scale, (height / 120) * scale), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
  mesh.name = name;
  return mesh;
}

export function createNodeLabel(label, position, scale = 0.55) {
  const plane = createTextPlane(label, { width: 170, height: 78, fontSize: 34, bg: 'rgba(8,21,33,0.94)', border: '#7cc7ff', fg: '#eaffff', scale, name: `NODE_LABEL_${label}` });
  plane.position.copy(position);
  return plane;
}

export function orthogonal(dir) {
  const d = dir.clone().normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const projectedUp = worldUp.clone().sub(d.clone().multiplyScalar(worldUp.dot(d)));
  if (projectedUp.lengthSq() > 1e-8) return projectedUp.normalize();
  const worldX = new THREE.Vector3(1, 0, 0);
  const projectedX = worldX.clone().sub(d.clone().multiplyScalar(worldX.dot(d)));
  if (projectedX.lengthSq() > 1e-8) return projectedX.normalize();
  return new THREE.Vector3(0, 0, 1);
}

function roundRect(ctx, x, y, w, h, r, fill, stroke, lineWidth) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.lineWidth = lineWidth; ctx.strokeStyle = stroke; ctx.stroke(); }
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width <= maxWidth || !line) line = trial;
    else {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (words.length && lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s+\S+$/, '')} ...`;
  return lines;
}
