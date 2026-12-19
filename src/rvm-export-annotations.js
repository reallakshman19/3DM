import { modelUpVector } from './model-up-axis.js';
import { buildUxmlIsonoteMap } from './uxml-parser.js';
import { buildIsonoteSignageGeometry } from './rvm-vector-text.js';
import {
  MATERIALS,
  normalizeSupportScale,
  positiveOptional,
  nodePosition,
  localTangent,
  localOd,
  pointFromNode,
  safeName,
  normalize
} from './rvm-export-common.js';

/** Node markers and ISONOTE boards. */

export function createAnnotationNodes(model, options, elementByNode) {
  const nodes = [];
  const isUxml = model?.sourceKind === 'UXML';
  if (options.nodeLabels !== false) {
    for (const node of model.nodes.values()) {
      const point = pointFromNode(node);
      const od = localOd(elementByNode, node.id);
      const labelText = isUxml && node.displayNodeLabel ? String(node.displayNodeLabel) : `N${node.id}`;
      nodes.push({
        name: safeName(`NODE_LABEL_${node.id}`),
        material: MATERIALS.warning,
        attributes: {
          TYPE: 'NODE',
          NODE: node.id,
          LABEL: labelText,
          SOURCE: isUxml ? 'UXML' : 'InputXML',
          ...(isUxml && node.sourceAnchorId ? { SOURCE_ANCHOR_ID: node.sourceAnchorId } : {}),
          X: node.x,
          Y: node.y,
          Z: node.z
        },
        primitives: [{
          kind: 'sphere',
          name: safeName(`NODE_MARKER_${node.id}`),
          center: point,
          diameter: Math.max(od * 0.22, 20),
          material: MATERIALS.warning
        }],
        children: []
      });
    }
  }

  const customText = String(options.isonoteText || '').trim();
  const shouldEmitIsonotes = isUxml
    ? ((options.overlayIsonote === true || (options.overlayIsonote === undefined && Boolean(customText))) && options.isonoteBoards !== false)
    : options.isonoteBoards !== false;

  if (shouldEmitIsonotes) {
    const sScale = normalizeSupportScale(options.supportScale);
    const modelUp = modelUpVector(model);
    const restraintByNode = buildRestraintHostIndex(model);
    const sourceEntries = isUxml
      ? [...buildUxmlIsonoteMap(model, customText).entries()]
      : [...(model.isonoteMap?.entries?.() || [])].map(([nodeId, note]) => [
        nodeId,
        { nodeId, text: String(note || ''), supportTag: '', displayNodeLabel: `N${nodeId}`, source: 'ISONOTE SIDELOAD' }
      ]);

    for (const [nodeId, entry] of sourceEntries) {
      const node = nodePosition(model, nodeId);
      if (!node) continue;
      const point = pointFromNode(node);
      const host = restraintByNode.get(String(nodeId ?? '').trim())
        || restraintByNode.get(String(Number(nodeId)))
        || null;
      const tangent = normalize(host?.hostTangent || localTangent(elementByNode, nodeId));
      const od = positiveOptional(host?.hostOdMm) ?? localOd(elementByNode, nodeId);
      const noteText = entry.text || '';
      const signage = buildIsonoteSignageGeometry({
        anchorPoint: point,
        tangent,
        od,
        supportScale: isUxml ? sScale : 1,
        rawText: noteText,
        supportTag: entry.supportTag || '',
        nodeKey: nodeId,
        modelUp,
        isUxml,
        boxMaterial: MATERIALS.warning,
        textMaterial: 29,
        includeStem: isUxml || options.overlayIsonote === true
      });
      const textChild = signage.strokePrimitives.length
        ? [{
            name: safeName(`ISONOTE_TEXT_NODE_${nodeId}`),
            material: 29,
            attributes: {
              TYPE: 'ISONOTE_TEXT',
              NODE: /^\d+$/.test(String(nodeId ?? '').trim()) ? String(Number(nodeId)) : String(nodeId ?? ''),
              BOARD_TEXT: noteText,
              SOURCE: isUxml ? 'UXML_ISONOTE_TEXT' : 'ISONOTE_TEXT'
            },
            primitives: signage.strokePrimitives,
            children: []
          }]
        : [];

      const normalizedNodeAttr = /^\d+$/.test(String(nodeId ?? '').trim()) ? String(Number(nodeId)) : String(nodeId ?? '');
      nodes.push({
        name: safeName(`ISONOTE_BOARD_NODE_${nodeId}`),
        material: MATERIALS.warning,
        position: signage.boardPos,
        attributes: {
          TYPE: 'ISONOTE_NAME_PLATE',
          NODE: normalizedNodeAttr,
          SOURCE: isUxml ? (entry.source || 'UXML_ISONOTE_OVERLAY') : 'ISONOTE SIDELOAD',
          SOURCE_NOTE_NAME: entry.supportTag || noteText,
          BOARD_TEXT: noteText,
          ...(isUxml ? {
            DISPLAY_NODE_LABEL: entry.displayNodeLabel || String(nodeId),
            SUPPORT_TAG: entry.supportTag || 'N/A',
            PHYSICAL_SUPPORT_ID: entry.physicalSupportId || 'N/A',
            SUPPORT_SCALE: String(sScale)
          } : {})
        },
        primitives: signage.plaquePrimitives,
        children: textChild
      });
    }
  }

  return nodes;
}

function buildRestraintHostIndex(model) {
  const index = new Map();
  for (const r of model?.restraints || []) {
    const key = String(r?.node ?? '').trim();
    if (!key || index.has(key)) continue;
    index.set(key, r);
  }
  return index;
}
