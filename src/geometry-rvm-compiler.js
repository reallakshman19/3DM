// Category-independent compiler for authoritative geometry. The legacy pipeline is
// deliberately separate; missing resolved geometry never becomes a guessed cylinder.
import {hashText,SCHEMA,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
import {analyzeSourceGeometry,summarizeSourceCoverage} from './geometry-source-coverage.js';
import {parseNativeUxmlXml} from './uxml-native-xml.js';
import {normalizeRvmMaterialId} from './rvm-material-layer-contract.js';
import {facetPayload} from './rvm-facet-group.js';
import {writeRvm,localBboxForPrimitive} from './rvm-writer.js';
import {buildRvmPrimitiveTransform} from './rvm-axis-basis-policy.js';
import {writeAtt} from './att-writer.js';
import {inspectMaterialBoundary,operationSettings} from './geometry-material-operations.js';
import {tessellateAsset,validateTessellation} from './geometry-solid-kernel.js';

export function geometryDocument(text){
 const source=String(text).trim().replace(/^\uFEFF/,'');
 if(source.startsWith('<'))return parseNativeUxmlXml(source);
 const doc=JSON.parse(source);
 if(!Array.isArray(doc.components))throw Error('Geometry input requires components array');
 return doc;
}
const scalarAttributes=(source)=>Object.fromEntries(Object.entries(source||{}).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['GEOMETRY_REF','BODY_ID','SOURCE_UID','CLASSIFICATION','BODY_ROLE','GEOMETRY_PROVENANCE'].includes(k.toUpperCase())));
const nameFor=(uid,id)=>'G_'+hashText(JSON.stringify([uid,id])).slice(0,32);
function optionsFrom(options){
 if(!options||!Array.isArray(options.originMm)||options.originMm.length!==3||options.originMm.some(v=>typeof v!=='number'||!Number.isFinite(v)))throw Error('Explicit export origin in mm required');
 if(!Array.isArray(options.roles)||!options.roles.length||options.roles.some(r=>!['physical','reference','annotation'].includes(r)))throw Error('Select body roles');
 if(!['hybrid','facets-only','analytic-only','all-facets'].includes(options.profile))throw Error('Select export representation profile');
 if(options.placementToleranceMm!=null&&!(Number.isFinite(options.placementToleranceMm)&&options.placementToleranceMm>0))throw Error('Placement precision tolerance must be positive mm');
 if(options.materialId==null)throw Error('Explicit material ID required (0 = viewer default)');
 if(options.profile==='all-facets'||options.tessellation)validateTessellation(options.tessellation);
 if(options.materialValidation)operationSettings(options.materialValidation);
 return {...options,materialId:normalizeRvmMaterialId(options.materialId)};
}
function primitiveFor(entry,opts,name,meshCache){
 const {body}=entry,{asset,transform}=body,kind=asset.kind,mesh=kind==='mesh';
 if(mesh&&opts.profile==='analytic-only')throw Error('Facet body excluded by selected analytic profile');
 if(!mesh&&opts.profile==='facets-only')throw Error('Analytic body has no resolved facets; not silently tessellated');
 // Code 4 existing writer requires a qualified candidate. Do not infer it from
 // arbitrary geometry; source kernel should provide the resolved mesh instead.
 const tessellate=(!mesh&&opts.profile==='all-facets')||(kind==='elbow'&&opts.profile==='hybrid'&&!!opts.tessellation);
 if(kind==='elbow'&&!tessellate)throw Error('Native elbow code 4 not qualified; configure hybrid tessellation or all-facets');
 const primitive={...asset.parameters,kind:mesh||tessellate?'facet':kind,name,center:transform.originMm.map((x,i)=>x-opts.originMm[i]),basis:transform.basis,direction:transform.basis.z,material:opts.materialId};
 if(mesh||tessellate){
  if(!meshCache.has(asset)){const resolved=mesh?asset.parameters:tessellateAsset(asset,opts.tessellation);facetPayload({mesh:resolved});meshCache.set(asset,resolved);}
  primitive.mesh=meshCache.get(asset);
 }
 const checkFloats=v=>{if(typeof v==='number'&&!Number.isFinite(Math.fround(v)))throw Error('Value exceeds float32 representation');if(Array.isArray(v))v.forEach(checkFloats);};
 checkFloats(primitive.center.map(x=>x*.001));for(const val of Object.values(asset.parameters))checkFloats(val);
 return primitive;
}
// Maximum float32 matrix rounding displacement for any point in the local
// primitive AABB (including corners). This is a placement bound, not a
// claim that the tessellation or dimensions are exact.
export function placementRoundoffMm(primitive){
 const m=buildRvmPrimitiveTransform(primitive),bbox=localBboxForPrimitive(primitive),d=m.map(x=>(Math.fround(x)-x)*1000);
 const magnitude=[0,1,2].map(i=>Math.max(Math.abs(bbox[i]),Math.abs(bbox[i+3])));
 return Math.hypot(...[0,1,2].map(i=>Math.abs(d[i+9])+magnitude.reduce((sum,v,j)=>sum+Math.abs(d[3*j+i])*v,0)));
}
export function buildGeometryRvmModel(doc,options){
 const opts=optionsFrom(options),{bodies,issues,occurrences}=analyzeSourceGeometry(doc),ledger=[...issues],children=[],meshCache=new WeakMap();
 for(const entry of bodies){
  const {uid,body,classification,attributes}=entry,name=nameFor(uid,body.id);
  if(!opts.roles.includes(body.role)){ledger.push({uid,bodyId:body.id,status:'excluded-role'});continue;}
  try{
   if(body.role==='physical'&&body.asset.kind==='mesh'){
    if(opts.materialValidation)inspectMaterialBoundary(body,opts.materialValidation);
    else if(body.asset.parameters.topology!=='closed')ledger.push({uid,bodyId:body.id,status:'source-warning',message:'Physical mesh has '+body.asset.parameters.topology+' topology; written as a surface, not certified closed material'});
   }
   const primitive=primitiveFor(entry,opts,name,meshCache);
   if(opts.placementToleranceMm!=null){const bound=placementRoundoffMm(primitive);if(bound>opts.placementToleranceMm)ledger.push({uid,bodyId:body.id,status:'source-warning',message:'Float32 placement roundoff bound exceeds configured tolerance; consider export rebase; body retained',placementRoundoffBoundMm:bound,toleranceMm:opts.placementToleranceMm});}
   children.push({name,reviewName:name,material:opts.materialId,layer:'GEOMETRY',primitives:[primitive],children:[],attributes:{
    ...scalarAttributes(attributes),SOURCE_UID:uid,BODY_ID:body.id,CLASSIFICATION:classification||'',BODY_ROLE:body.role,GEOMETRY_REF:body.geometryRef,GEOMETRY_PROVENANCE:body.provenance}});
   ledger.push({uid,bodyId:body.id,status:'written',geometryRef:body.geometryRef,reviewName:name,kind:primitive.kind});
  }catch(error){ledger.push({uid,bodyId:body.id,status:'unresolved',message:error.message});}
 }
 const counts={};for(const row of ledger)counts[row.status]=(counts[row.status]||0)+1;
 const root={name:'GEOMETRY',reviewName:'GEOMETRY',material:opts.materialId,layer:'GEOMETRY',primitives:[],children,attributes:{GEOMETRY_SCHEMA:SCHEMA,FRAME,REBASE_MM:opts.originMm.join(','),PROFILE:opts.profile}};
 const audit={schema:'geometry-rvm-audit/1',options:opts,counts,bodyCount:bodies.length,complete:!ledger.some(r=>!['written','excluded-role'].includes(r.status)),sourceCoverage:summarizeSourceCoverage(occurrences,bodies,ledger),ledger};
 return {root,audit};
}
export function compileGeometryRvm(doc,options){
 const model=buildGeometryRvmModel(doc,options);
 // A valid empty RVM is not represented as successful physical conversion.
 if(!model.root.children.length)return {rvm:null,att:null,audit:model.audit};
 const rvm=writeRvm(model),att=writeAtt(model);
 return {rvm,att,audit:{...model.audit,rvmBytes:rvm.byteLength}};
}
