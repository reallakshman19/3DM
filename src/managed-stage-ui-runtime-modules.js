/** Converters and exporters, loaded on first use. */

let managedStageRuntimeModulesPromise = null;

let uxmlRuntimeModulesPromise = null;

let graphicProtocolModulesPromise = null;

let glbExporterModulesPromise = null;

export function getManagedStageRuntimeModules() {
  if (!managedStageRuntimeModulesPromise) {
    managedStageRuntimeModulesPromise = Promise.all([
      import('./managed-stage-rvm-converter.js'),
      import('./managed-stage-preview-scene-explicit-bend.js'),
      import('./support-marker-primitive-policy.js'),
      import('./rvm-preview.js')
    ]).then(([converter, preview, markerPolicy, rvmPreview]) => ({
      convertManagedStageJsonToRvmAtt: converter.convertManagedStageJsonToRvmAtt,
      createManagedStagePreviewScene: preview.createManagedStagePreviewScene,
      buildSupportMarkerGlbObject: markerPolicy.buildSupportMarkerGlbObject,
      createRvmPreviewScene: rvmPreview.createRvmPreviewScene
    }));
  }
  return managedStageRuntimeModulesPromise;
}

export function getUxmlRuntimeModules() {
  if (!uxmlRuntimeModulesPromise) {
    uxmlRuntimeModulesPromise = Promise.all([
      import('./source-parser.js'),
      import('./rvm-converter.js'),
      import('./rvm-preview.js'),
      import('./uxml-native-xml.js')
    ]).then(([sourceParser, rvmConverter, rvmPreview, uxmlNativeXml]) => ({
      detectSourceType: sourceParser.detectSourceType,
      convertInputXmlToRvmAtt: rvmConverter.convertInputXmlToRvmAtt,
      createRvmPreviewScene: rvmPreview.createRvmPreviewScene,
      serializeNativeUxmlXml: uxmlNativeXml.serializeNativeUxmlXml,
      prepareUxmlDocumentForAxesWrite: uxmlNativeXml.prepareUxmlDocumentForAxesWrite
    }));
  }
  return uxmlRuntimeModulesPromise;
}

export function getGraphicProtocolModules() {
  if (!graphicProtocolModulesPromise) {
    graphicProtocolModulesPromise = Promise.all([
      import('./graphic-mapping/svg-adapter.js'),
      import('./rvm-preview.js')
    ]).then(([svgAdapter, rvmPreview]) => ({
      renderGraphicIrToSvg: svgAdapter.renderGraphicIrToSvg,
      createRvmPreviewScene: rvmPreview.createRvmPreviewScene,
      createGraphicProtocolPreviewScene: rvmPreview.createGraphicProtocolPreviewScene
    }));
  }
  return graphicProtocolModulesPromise;
}

export function getGlbExporterModules() {
  if (!glbExporterModulesPromise) {
    glbExporterModulesPromise = import('./glb-scene-exporter.js').then((mod) => ({
      DEFAULT_GLB_SCENE_SCALE: mod.DEFAULT_GLB_SCENE_SCALE,
      exportDefaultThreeSceneToGlbBuffer: mod.exportDefaultThreeSceneToGlbBuffer
    }));
  }
  return glbExporterModulesPromise;
}
