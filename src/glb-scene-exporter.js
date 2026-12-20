import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export const DEFAULT_GLB_SCENE_SCALE = 0.001;

/**
 * Installs a minimal FileReader shim in headless Node environments where
 * Three.js GLTFExporter binary serialization requires FileReader.readAsArrayBuffer.
 */
export function ensureMinimalFileReaderForGlb(targetGlobal = globalThis) {
  if (typeof targetGlobal.FileReader === 'function') return false;
  targetGlobal.FileReader = class MinimalGlbFileReader {
    constructor() {
      this.result = null;
      this.error = null;
      this.onerror = null;
      this.onloadend = null;
    }

    async readAsArrayBuffer(blob) {
      try {
        this.result = await blob.arrayBuffer();
        this.onloadend?.({ target: this });
      } catch (error) {
        this.error = error;
        this.onerror?.(error);
      }
    }
  };
  return true;
}

/**
 * Clones a Three.js scene tree into an isolated export scene applying a unit scale
 * (default 0.001 to convert millimetre preview scenes into glTF 2.0 metres) without
 * mutating the live preview scene.
 */
export function buildScaledGlbExportScene(ThreeLib, sourceScene, sceneScale = DEFAULT_GLB_SCENE_SCALE) {
  if (!sourceScene) throw new Error('A Three.js scene is required for GLB export.');
  const scale = Number(sceneScale);
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`Invalid GLB export sceneScale: ${sceneScale}`);
  }
  const isZUp = sourceScene.userData?.upAxis === '+Z';
  if (scale === 1 && !isZUp && !sourceScene.userData?.previewPipeline) {
    return sourceScene;
  }

  const exportScene = new ThreeLib.Scene();
  exportScene.name = sourceScene.name ? `${sourceScene.name}_GLB` : 'EXPORTED_GLB_SCENE';
  exportScene.userData = {
    unitScale: scale,
    unitName: scale === 0.001 ? 'metre' : scale === 0.01 ? 'decimetre_legacy' : 'custom'
  };

  const wrapper = new ThreeLib.Group();
  wrapper.name = 'GLB_UNIT_SCALE_ROOT';
  if (sourceScene.position) {
    wrapper.position.copy(sourceScene.position).multiplyScalar(scale);
  }
  if (sourceScene.quaternion) {
    wrapper.quaternion.copy(sourceScene.quaternion);
  }
  const sourceScale = sourceScene.scale || { x: 1, y: 1, z: 1 };
  wrapper.scale.set(
    Number(sourceScale.x ?? 1) * scale,
    Number(sourceScale.y ?? 1) * scale,
    Number(sourceScale.z ?? 1) * scale
  );

  if (isZUp) {
    // glTF 2.0 is Y up: stand a Z-up model on it, (x, y, z) becoming (x, z, -y).
    const stand = new ThreeLib.Quaternion().setFromAxisAngle(new ThreeLib.Vector3(1, 0, 0), -Math.PI / 2);
    wrapper.position.applyQuaternion(stand);
    wrapper.quaternion.premultiply(stand);
  }

  for (const child of sourceScene.children || []) {
    if (child && typeof child.clone === 'function') {
      wrapper.add(child.clone(true));
    }
  }
  wrapper.updateMatrixWorld(true);
  exportScene.add(wrapper);
  return exportScene;
}

/**
 * Serializes a Three.js scene to a binary glTF (.glb) ArrayBuffer.
 */
export function exportThreeSceneToGlbBuffer(ExporterClass, sourceScene, options = {}) {
  const Exporter = ExporterClass || GLTFExporter;
  const ThreeLib = options.THREE || THREE;
  const sceneScale = options.sceneScale ?? DEFAULT_GLB_SCENE_SCALE;
  ensureMinimalFileReaderForGlb();

  const targetScene = buildScaledGlbExportScene(ThreeLib, sourceScene, sceneScale);
  const exporter = new Exporter();

  return new Promise((resolve, reject) => {
    exporter.parse(
      targetScene,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          resolve(new TextEncoder().encode(JSON.stringify(result)).buffer);
        }
      },
      (error) => reject(error),
      {
        binary: true,
        includeCustomExtensions: false,
        trs: Boolean(options.trs),
        onlyVisible: options.onlyVisible !== false
      }
    );
  });
}

export function exportDefaultThreeSceneToGlbBuffer(sourceScene, options = {}) {
  return exportThreeSceneToGlbBuffer(GLTFExporter, sourceScene, options);
}
