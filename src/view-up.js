/**
 * Upright drawing of Z-up and Y-up models.
 *
 * The camera takes the model's vertical axis; the model itself is never turned. Scene coordinates stay
 * the coordinates of the source, so the XYZ readout, the tags and the clip planes need no conversion.
 */
export function upAxisOfVector(up) {
  const z = Array.isArray(up) ? up[2] : up?.z;
  return Math.abs(Number(z) || 0) > 0.5 ? '+Z' : '+Y';
}

/** View directions are written for a Y-up view; this turns one to the vertical axis the camera has now. */
export function viewDirectionFor(camera, direction) {
  const out = direction.clone();
  return upAxisOfVector(camera?.up) === '+Z' ? out.set(direction.x, -direction.z, direction.y) : out;
}

const CONTROL_SETTINGS = [
  'enabled', 'enableDamping', 'dampingFactor', 'rotateSpeed', 'zoomSpeed', 'panSpeed', 'screenSpacePanning',
  'enableZoom', 'enablePan', 'enableRotate', 'minDistance', 'maxDistance', 'zoomToCursor', 'mouseButtons'
];

/** OrbitControls reads camera.up only when it is built, so a new vertical axis needs new controls. */
export function rebuildControlsForUp(OrbitControls, controls, upAxis) {
  const camera = controls.object;
  if (upAxisOfVector(camera.up) === upAxis) return controls;
  const { domElement } = controls;
  const target = controls.target.clone();
  controls.dispose();
  if (upAxis === '+Z') camera.up.set(0, 0, 1);
  else camera.up.set(0, 1, 0);
  const next = new OrbitControls(camera, domElement);
  for (const key of CONTROL_SETTINGS) next[key] = controls[key];
  next.target.copy(target);
  return next;
}
