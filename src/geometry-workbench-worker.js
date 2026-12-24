import {compileGeometryRvm} from './geometry-rvm-compiler.js';
import {geometryDocument} from './geometry-document.js';
import {scanRvmPrimitivePayloads} from './rvm-primitive-payload-decoder.js';
import {computeConfiguredBoolean} from './geometry-boolean-dispatch.js';
import {inspectMaterialBoundary} from './geometry-material-operations.js';
import {importGlbGeometry} from './geometry-glb-import.js';
import {bindWrittenGeometry} from './geometry-written-identity.js';
const world=(m,p)=>[0,1,2].map(k=>1000*(m[k]*p[0]+m[3+k]*p[1]+m[6+k]*p[2]+m[9+k]));
function summarizedPreview(decoded,limit){
 if(!Number.isSafeInteger(limit)||limit<100||limit>250000)throw Error('Preview limit must be 100–250000 triangles');
 const triangles=decoded.reduce((s,p)=>s+(p.facets?.length||0),0),step=Math.max(1,Math.ceil(triangles/limit));
 let counter=0,selected=0;const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 function add(p){for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}}
 const preview=decoded.map(p=>{
  let facets=null;
  if(p.facets){
   facets=[];for(const polygon of p.facets){for(const contour of polygon)for(const v of contour.vertices)add(world(p.matrix,v));if((counter++%step)===0){facets.push(polygon);selected++;}}
  }else for(const x of [p.bbox[0],p.bbox[3]])for(const y of [p.bbox[1],p.bbox[4]])for(const z of [p.bbox[2],p.bbox[5]])add(world(p.matrix,[x,y,z]));
  return {code:p.code,matrix:p.matrix,bbox:p.bbox,payload:p.payload,facets,owner:p.owner};
 });
 return {preview,summary:{writtenEnvelopeMm:decoded.length?{min,max}:null,facetPolygons:triangles,previewFacetPolygons:selected,previewSampled:step>1,envelopeBasis:'actual facet vertices; conservative transformed local bounds for analytics'}};
}
self.onmessage=async({data})=>{
 try {
  if(data.operation==='boolean'){self.postMessage({progress:'Computing and validating material intersection…'});self.postMessage({boolean:await computeConfiguredBoolean(data.left,data.right,data.operator,data.settings)});return;}
  if(data.operation==='inspect-material'){self.postMessage({material:inspectMaterialBoundary(data.body,data.config)});return;}
  if(data.operation==='import-glb'){self.postMessage({progress:'Resolving GLB node transforms and meshes…'});const source=importGlbGeometry(data.file?await data.file.arrayBuffer():data.buffer,data.importSettings);self.postMessage({source});return;}
  if(data.operation==='import-source'){self.postMessage({progress:'Reading source structure and geometry…'});self.postMessage({source:geometryDocument(data.file?await data.file.text():data.text)});return;}
  const source=typeof data.source==='string'?geometryDocument(data.source):data.source;
  self.postMessage({progress:'Validating and writing geometry…'});const result=compileGeometryRvm(source,data.options);
  self.postMessage({progress:'Reading written RVM bytes…'});
  const decoded=result.rvm?bindWrittenGeometry(result.rvm,scanRvmPrimitivePayloads(result.rvm),result.audit.ledger):[];
  if(decoded.length!==(result.audit.counts.written||0))throw Error('Readback primitive count disagrees with completeness ledger');
  const {preview,summary}=summarizedPreview(decoded,data.options.previewLimit);
  self.postMessage({...result,decoded:preview,previewSummary:summary},result.rvm?[result.rvm]:[]);
 }catch(e){self.postMessage({error:e.message});}
};
