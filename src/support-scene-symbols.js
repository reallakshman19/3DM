import * as THREE from 'three';
import { COLORS, cylinderBetween, mat } from './geometry.js';
import { collectSupportRecords, supportAttributes } from './rvm-export-supports.js';
import { buildSupportNodePrimitives, createSupportNodeContext } from './support-node-primitives.js';
import { resolveSupportRestraintVisualSpec } from './support-restraint-visual-catalog.js';

const SUPPORT_SCENE_SCALE = 0.01;

/**
 * Support symbols of the InputXML GLB scene. Records and primitives are the ones the RVM export uses,
 * so both files show the same supports; only the Three.js objects are made here.
 */
export function createSupportSceneSymbols(model, options = {}) {
  const context = createSupportNodeContext(model, options);
  return collectSupportRecords(model, options).flatMap((record) => {
    const spec = resolveSupportRestraintVisualSpec({ family: record.family || record.axis });
    const sourceClass = record.sourceClass.toLowerCase();
    const name = `${record.sourceClass}_${record.node}_${record.family}`;
    const node = {
      name,
      material: supportMaterialCodeForFamily(spec.family),
      attributes: supportAttributes(record, name, context.supportScale)
    };
    const primitives = buildSupportNodePrimitives(node, context);
    if (!primitives?.length) return [];

    const symbol = new THREE.Group();
    symbol.name = name;
    symbol.userData = {
      TYPE: 'SUPPORT_RESTRAINT',
      sourceClass,
      source: record.source,
      sourceMode: record.sourceMode,
      node: record.node,
      family: record.family,
      axis: record.axis,
      sign: record.sign,
      loadText: record.loadText,
      gapMm: record.gapMm,
      sourceNoteName: record.sourceNoteName || '',
      mappingContract: 'common-support-mapper-standalone',
      ...(record.popupRequired || record.notUnderstood ? {
        popupRequired: true,
        notUnderstood: Boolean(record.notUnderstood),
        warningText: record.warningText || 'Axis sign or restraint row requires attention'
      } : {}),
      ...supportCatalogueUserData(spec)
    };
    for (const primitive of primitives) symbol.add(createSupportCataloguePrimitiveObject(primitive, spec));
    return [symbol];
  });
}

function supportCatalogueUserData(spec) {
  return {
    SUPPORT_CATALOGUE_VISUAL: true,
    SUPPORT_CATALOGUE_FAMILY: spec.family,
    SUPPORT_CATALOGUE_RECIPE_ID: spec.recipeId,
    SUPPORT_CATALOGUE_SCHEMA: spec.catalogSchemaVersion,
    SUPPORT_CATALOGUE_PROPORTIONAL_FALLBACK: spec.proportionalFallback,
    SUPPORT_CATALOGUE_VENDOR_DIMENSIONAL_DB_BACKED: spec.vendorDimensionalDbBacked,
    SUPPORT_CATALOGUE_EXPORT_PRODUCTION_WIRING: true,
    supportCatalogueVisual: true,
    supportCatalogueFamily: spec.family,
    supportCatalogueRecipeId: spec.recipeId,
    supportCatalogueSchema: spec.catalogSchemaVersion,
    supportCatalogueProportionalFallback: spec.proportionalFallback,
    supportCatalogueVendorDimensionalDbBacked: spec.vendorDimensionalDbBacked,
    supportCatalogueExportProductionWiring: true,
    supportCatalogueSceneParity: 'CATALOGUE_GEOMETRY_ADAPTER',
    supportCatalogueSceneMetadataOnly: false,
    supportCatalogueSceneGeometryAdapter: true
  };
}

function createSupportCataloguePrimitiveObject(primitive, spec) {
  const material = supportMaterialForPrimitive(primitive, spec);
  const name = primitive.name || `SUPPORT_${primitive.role || primitive.kind}`;
  let object = null;
  if (primitive.kind === 'cylinder') {
    const center = sceneVectorFromArray(primitive.center);
    const dir = sceneDirectionFromArray(primitive.direction);
    const half = Math.max(primitive.length * SUPPORT_SCENE_SCALE, 0.0001) / 2;
    object = cylinderBetween(center.clone().sub(dir.clone().multiplyScalar(half)), center.clone().add(dir.clone().multiplyScalar(half)), Math.max(primitive.radius * SUPPORT_SCENE_SCALE, 0.001), material, 12, name);
  } else if (primitive.kind === 'pyramid') {
    const dir = sceneDirectionFromArray(primitive.direction);
    const height = Math.max(primitive.height * SUPPORT_SCENE_SCALE, 0.0001);
    const radius = Math.max(Math.max(...(primitive.bottom || [primitive.height * 0.5, primitive.height * 0.5])) * SUPPORT_SCENE_SCALE * 0.5, 0.001);
    object = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 4), material);
    object.name = name;
    object.position.copy(sceneVectorFromArray(primitive.center));
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  } else if (primitive.kind === 'snout') {
    const height = Math.max(primitive.height * SUPPORT_SCENE_SCALE, 0.0001);
    object = new THREE.Mesh(new THREE.CylinderGeometry(primitive.radiusTop * SUPPORT_SCENE_SCALE, primitive.radiusBottom * SUPPORT_SCENE_SCALE, height, 18), material);
    object.name = name;
    object.position.copy(sceneVectorFromArray(primitive.center));
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sceneDirectionFromArray(primitive.direction));
  } else if (primitive.kind === 'box') {
    const lengths = primitive.lengths || [100, 100, 100];
    object = new THREE.Mesh(new THREE.BoxGeometry(Math.max(lengths[0] * SUPPORT_SCENE_SCALE, 0.001), Math.max(lengths[1] * SUPPORT_SCENE_SCALE, 0.001), Math.max(lengths[2] * SUPPORT_SCENE_SCALE, 0.001)), material);
    object.name = name;
    object.position.copy(sceneVectorFromArray(primitive.center));
  } else if (primitive.kind === 'sphere') {
    object = new THREE.Mesh(new THREE.SphereGeometry(Math.max((primitive.diameter || 50) * SUPPORT_SCENE_SCALE * 0.5, 0.001), 12, 8), material);
    object.name = name;
    object.position.copy(sceneVectorFromArray(primitive.center));
  }
  if (object) {
    object.userData = {
      TYPE: 'SUPPORT_RESTRAINT_PART',
      meshRole: primitive.role,
      primitiveKind: primitive.kind,
      supportCataloguePrimitiveAdapter: true,
      supportCatalogueSceneParity: 'CATALOGUE_GEOMETRY_ADAPTER',
      supportCatalogueFamily: spec.family,
      supportCatalogueRecipeId: spec.recipeId,
      supportCatalogueSchema: spec.catalogSchemaVersion,
      supportCatalogueProportionalFallback: spec.proportionalFallback,
      supportCatalogueVendorDimensionalDbBacked: spec.vendorDimensionalDbBacked,
      supportVisualKey: primitive.supportVisualKey,
      supportVisualRecipeId: primitive.supportVisualRecipeId,
      supportVisualFamily: primitive.supportVisualFamily,
      adapterOrdinal: primitive.adapterOrdinal
    };
  }
  return object;
}

function sceneVectorFromArray(value = [0, 0, 0]) {
  return new THREE.Vector3((Number(value[0]) || 0) * SUPPORT_SCENE_SCALE, (Number(value[1]) || 0) * SUPPORT_SCENE_SCALE, (Number(value[2]) || 0) * SUPPORT_SCENE_SCALE);
}

function sceneDirectionFromArray(value = [1, 0, 0]) {
  const v = new THREE.Vector3(Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0);
  return v.lengthSq() > 1e-12 ? v.normalize() : new THREE.Vector3(1, 0, 0);
}

function supportMaterialCodeForFamily(family) {
  if (family === 'GUIDE') return COLORS.guide;
  if (family === 'LINE_STOP' || family === 'LIMIT_STOP' || family === 'AXIS_RESTRAINT') return COLORS.lineStop;
  if (family === 'HOLDDOWN') return COLORS.holddown;
  if (family === 'SPRING') return COLORS.spring;
  if (family === 'UNKNOWN_RESTRAINT') return COLORS.warning;
  return COLORS.rest;
}

function supportMaterialForPrimitive(primitive, spec) {
  const color = Number.isFinite(primitive.material) && primitive.material > 0 ? primitive.material : supportMaterialCodeForFamily(spec.family);
  return mat(color, { emissive: Math.max(0, color & 0x1f1f1f), emissiveIntensity: 0.16 });
}
