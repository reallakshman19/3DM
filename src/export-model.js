import { SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA } from './support-marker-primitive-policy.js';
import { MATERIALS, normalizeSupportScale, buildElementIndex } from './rvm-export-common.js';
import { createAnnotationNodes } from './rvm-export-annotations.js';
import { createComponentNode } from './rvm-export-components.js';
import { createSupportNodes } from './rvm-export-supports.js';

const UXML_RVM_MATERIAL_COLORS = Object.freeze({
  6: '#67d4ef',
  7: '#21d4c4',
  11: '#f8c34a',
  12: '#f0f4f8',
  17: '#18d5c0',
  19: '#f2a93b',
  22: '#f05ab9',
  27: '#8fb2d8',
  29: '#111827',
  31: '#d273ff'
});

/**
 * Builds a renderer-neutral export tree from parsed InputXML.
 * Parameters: parsed model from parseInputXml and explicit converter options.
 * Output: named hierarchy with RVM primitive records and ATT-ready attributes.
 * Fallback: missing dimensions use conservative visible defaults instead of silently omitting components.
 */
export function buildRvmExportModel(model, options) {
  const opts = options || {};
  const isUxml = model?.sourceKind === 'UXML';
  const supportScale = normalizeSupportScale(opts.supportScale);
  const normalizedOpts = { ...opts, supportScale };
  const elementByNode = buildElementIndex(model);
  const components = model.elements.map((element) => createComponentNode(element, elementByNode, model));
  const supports = createSupportNodes(model, normalizedOpts);
  const annotations = createAnnotationNodes(model, normalizedOpts, elementByNode);
  const root = {
    name: 'INPUTXML_RVM_ROOT',
    material: MATERIALS.pipe,
    attributes: {
      TYPE: 'MODEL_ROOT',
      SOURCE: model.sourceKind || 'InputXML',
      EXPORT_FORMAT: 'RVM_ATT',
      TARGET_VIEWER: 'Navisworks',
      SUPPORT_MODE: opts.supportMode || 'compare'
    },
    primitives: [],
    children: [
      {
        name: 'PLANT_GEOMETRY',
        material: MATERIALS.pipe,
        attributes: { TYPE: 'GROUP', ROLE: 'PLANT_GEOMETRY' },
        primitives: [],
        children: components
      },
      {
        name: 'SUPPORTS_RESTRAINTS',
        material: MATERIALS.warning,
        attributes: { TYPE: 'GROUP', ROLE: 'SUPPORTS_RESTRAINTS' },
        primitives: [],
        children: supports
      },
      {
        name: 'ANNOTATIONS',
        material: MATERIALS.warning,
        attributes: { TYPE: 'GROUP', ROLE: 'ANNOTATIONS' },
        primitives: [],
        children: annotations
      }
    ]
  };

  return {
    root,
    ...(isUxml ? { rvmMaterialColors: UXML_RVM_MATERIAL_COLORS } : {}),
    audit: {
      componentCount: components.length,
      supportCount: supports.length,
      annotationCount: annotations.length,
      isonoteBoardCount: annotations.filter((node) => node?.attributes?.TYPE === 'ISONOTE_NAME_PLATE').length,
      primitiveCount: countPrimitives(root),
      targetViewer: 'Navisworks',
      supportScale,
      overlayIsonote: isUxml
        ? (opts.overlayIsonote === true || (opts.overlayIsonote === undefined && Boolean(String(opts.isonoteText || '').trim())))
        : Boolean(opts.isonoteBoards !== false),
      supportMode: isUxml ? 'uxml-actual' : (opts.supportMode || 'compare'),
      supportMarkerPolicy: model.sourceKind === 'stagedJson' ? SUPPORT_MARKER_PRIMITIVE_POLICY_SCHEMA : '',
      ...(isUxml && model.uxmlAudit ? { uxml: model.uxmlAudit } : {})
    }
  };
}

function countPrimitives(node) {
  const own = Array.isArray(node.primitives) ? node.primitives.length : 0;
  return own + (node.children || []).reduce((sum, child) => sum + countPrimitives(child), 0);
}
