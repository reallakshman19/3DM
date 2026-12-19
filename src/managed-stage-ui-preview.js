import { upAxisOfVector } from './view-up.js';
import { CONTROLLER_SCHEMA, managedStageUiState, setStatus } from './managed-stage-ui-state.js';
import { getGraphicProtocolModules } from './managed-stage-ui-runtime-modules.js';

/** Puts the converted model in the viewer, as exported RVM or as the Protocol 3D view. */

export function syncPreviewModeButtons(protocol3dActive) {
  const isProtocol = Boolean(protocol3dActive);
  document.getElementById('toggleProtocol3dBtn')?.classList.toggle('active', isProtocol);
  document.getElementById('previewGlbBtn')?.classList.toggle('active', isProtocol);
  document.getElementById('previewRvmBtn')?.classList.toggle('active', Boolean(managedStageUiState.artifact) && !isProtocol);
}

export function showManagedStagePreview(previewScene, mode = 'managed-stage-rvm') {
  managedStageUiState.modelRoot = previewScene;
  const upAxis = upAxisOfVector(managedStageUiState.artifact?.graphicProtocol?.worldUp);
  previewScene.userData = { ...(previewScene.userData || {}), upAxis };
  const hint = document.getElementById('hint');
  if (hint) hint.style.display = 'none';
  const api = window.__viewerApi;
  if (api?.setModelRoot) {
    api.setModelRoot(previewScene, { source: CONTROLLER_SCHEMA, mode });
  } else if (window.__3D_MARKUP_VIEWER_RUNTIME__?.scene) {
    const scene = window.__3D_MARKUP_VIEWER_RUNTIME__.scene;
    if (managedStageUiState.modelRoot?.parent === scene) scene.remove(managedStageUiState.modelRoot);
    scene.add(previewScene);
  }
  syncPreviewModeButtons(mode === 'graphic-protocol-3d');
}

export async function toggleProtocol3dViewport(forceState) {
  const artifact = managedStageUiState.artifact;
  const gp = artifact?.graphicProtocol;
  if (!artifact || !gp?.items?.length) throw new Error('Load and convert a model first.');
  const nextActive = typeof forceState === 'boolean' ? forceState : !managedStageUiState.protocol3dActive;
  const btn = document.getElementById('toggleProtocol3dBtn');

  if (!nextActive) {
    managedStageUiState.protocol3dActive = false;
    showManagedStagePreview(artifact.previewScene, artifact.sourceKind === 'UXML' ? 'uxml-rvm' : 'managed-stage-rvm');
    if (btn) btn.classList.remove('active');
    setStatus('RVM preview restored');
    return { active: false };
  }

  const { createGraphicProtocolPreviewScene } = await getGraphicProtocolModules();
  if (!artifact.protocolThreeScene) {
    artifact.protocolThreeScene = createGraphicProtocolPreviewScene(gp.items, {
      sceneName: `${artifact.basename || 'MODEL'}_GRAPHIC_PROTOCOL_3D`
    });
  }
  managedStageUiState.protocol3dActive = true;
  showManagedStagePreview(artifact.protocolThreeScene, 'graphic-protocol-3d');
  if (btn) btn.classList.add('active');
  setStatus('Protocol 3D active');
  return { active: true, totalItems: gp.items.length };
}
