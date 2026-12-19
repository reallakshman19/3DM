import { buildSupportNodePrimitives, createSupportNodeContext } from './support-node-primitives.js';
import { resolveSupportRestraintVisualSpec } from './support-restraint-visual-catalog.js';

/**
 * Stamps every SUPPORT_RESTRAINT node of the export tree with its catalogue recipe and counts them.
 * export-model.js already draws them with the catalogue; a node that arrives with other primitives
 * (a tree built elsewhere) is redrawn here.
 */
export function applySupportRestraintCatalogueExportParity(exportModel, model, options = {}) {
  const root = exportModel?.root;
  if (!root || !model) return exportModel;
  if (model.sourceKind === 'stagedJson') {
    exportModel.audit = {
      ...(exportModel.audit || {}),
      supportCatalogueExportParitySkipped: true,
      supportCatalogueExportParitySkipReason: 'stagedJson SUPPORT_MARKER nodes are canonical and must not be rewritten as legacy SUPPORT_RESTRAINT catalogue geometry.'
    };
    return exportModel;
  }

  const context = createSupportNodeContext(model, options);
  const supportGroup = findNode(root, (node) => node.attributes?.ROLE === 'SUPPORTS_RESTRAINTS');
  const supportNodes = (supportGroup?.children || []).filter((node) => node.attributes?.TYPE === 'SUPPORT_RESTRAINT');
  let rewrittenNodes = 0;
  let rewrittenPrimitives = 0;
  const families = new Set();

  for (const supportNode of supportNodes) {
    const attrs = supportNode.attributes || {};
    const drawn = supportNode.primitives?.length > 0 && supportNode.primitives.every((primitive) => primitive.supportCatalogue);
    const primitives = drawn ? supportNode.primitives : buildSupportNodePrimitives(supportNode, context);
    if (!primitives?.length) continue;

    const spec = resolveSupportRestraintVisualSpec({
      family: attrs.FAMILY,
      axis: attrs.AXIS,
      typeCode: attrs.FAMILY
    });
    supportNode.primitives = primitives;
    supportNode.attributes = {
      ...attrs,
      SUPPORT_SCALE: String(context.supportScale),
      SUPPORT_CATALOGUE_VISUAL: 'TRUE',
      SUPPORT_CATALOGUE_FAMILY: spec.family,
      SUPPORT_CATALOGUE_RECIPE_ID: spec.recipeId,
      SUPPORT_CATALOGUE_SCHEMA: spec.catalogSchemaVersion,
      SUPPORT_CATALOGUE_PROPORTIONAL_FALLBACK: String(Boolean(spec.proportionalFallback)).toUpperCase(),
      SUPPORT_CATALOGUE_VENDOR_DIMENSIONAL_DB_BACKED: String(Boolean(spec.vendorDimensionalDbBacked)).toUpperCase(),
      SUPPORT_CATALOGUE_EXPORT_PRODUCTION_WIRING: 'TRUE'
    };
    rewrittenNodes += 1;
    rewrittenPrimitives += supportNode.primitives.length;
    families.add(spec.family);
  }

  exportModel.audit = {
    ...(exportModel.audit || {}),
    primitiveCount: countPrimitives(root),
    supportCatalogueExportParity: rewrittenNodes > 0,
    supportCatalogueRewrittenNodeCount: rewrittenNodes,
    supportCataloguePrimitiveCount: rewrittenPrimitives,
    supportCatalogueFamilies: Array.from(families).sort(),
    supportCatalogueProportionalFallback: true,
    supportCatalogueVendorDimensionalDbBacked: false,
    supportCatalogueProductionWiring: true,
    supportCatalogueSupportMode: options.supportMode || exportModel.audit?.supportMode || 'compare'
  };

  return exportModel;
}

function countPrimitives(node) {
  if (!node) return 0;
  let total = Array.isArray(node.primitives) ? node.primitives.length : 0;
  for (const child of node.children || []) total += countPrimitives(child);
  return total;
}

function findNode(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}
