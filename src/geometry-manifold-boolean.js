// Lazy, local WASM for the worker only. Explicitly selected kernel; no
// catalogue dependencies and no network calls outside the deployed site.
import {makeBody,validateBody,FRAME,IDENTITY_BASIS,meshTopology} from '../vendor/geometry-contract/geometry-contract.mjs';
import {tessellateAsset} from './geometry-solid-kernel.js';
import {orientPhysicalMesh} from './rvm-physical-winding.js';
import {operationSettings,inspectMaterialBoundary} from './geometry-material-operations.js';
let initialization;
async function runtime(){
 if(!initialization)initialization=import('../vendor/manifold-3d/manifold.js').then(async ({default:init})=>{const m=await init();m.setup();return m;}).catch(e=>{initialization=null;throw e;});
 return initialization;
}
function inputMesh(body,origin,config,Module){
 validateBody(body);
 const {asset,transform}=body,{basis}=transform;
 const source=tessellateAsset(asset,config.tessellation);
 if(source.topology!=='closed')throw Error('WASM material operation requires a closed source boundary');
 const oriented=orientPhysicalMesh(source);
 // A nested cavity is retained by index, and the Manifold constructor
 // independently checks the oriented boundary.
 const mesh=oriented.mesh,vertices=new Float32Array(mesh.positionsMm.length);
 let maxRoundoffMm=0;
 for(let i=0;i<vertices.length;i+=3){
  const [x,y,z]=mesh.positionsMm.slice(i,i+3);
  const p=origin.map((v,k)=>transform.originMm[k]-v+basis.x[k]*x+basis.y[k]*y+basis.z[k]*z);
  vertices.set(p,i);
  maxRoundoffMm=Math.max(maxRoundoffMm,Math.hypot(...p.map((v,k)=>v-vertices[i+k])));
 }
 if(maxRoundoffMm>config.toleranceMm)throw Error('WASM Float32 input roundoff exceeds configured tolerance; choose a closer local datum or adjust tolerance');
 const raw=new Module.Mesh({numProp:3,vertProperties:vertices,triVerts:Uint32Array.from(mesh.indices)});
 const solid=new Module.Manifold(raw);
 if(solid.status()!=='NoError'){const status=solid.status();solid.delete();throw Error('WASM rejected source boundary: '+status);}
 return {solid,maxRoundoffMm,faces:mesh.indices.length/3};
}
function outputMesh(result){
 const raw=result.getMesh(),vertices=[],indices=Array.from(raw.triVerts),parents=Array.from({length:raw.vertProperties.length/raw.numProp},(_,i)=>i);
 const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 for(let i=0;i<(raw.mergeFromVert?.length||0);i++)parents[root(raw.mergeFromVert[i])]=root(raw.mergeToVert[i]);
 const map=new Map();
 for(let i=0;i<indices.length;i++){
  const r=root(indices[i]);
  if(!map.has(r)){map.set(r,vertices.length/3);vertices.push(...raw.vertProperties.slice(r*raw.numProp,r*raw.numProp+3));}
  indices[i]=map.get(r);
 }
 const topology=meshTopology({indices}).topology;
 if(topology!=='closed')throw Error('WASM output has unresolved indexed boundary');
 return {positionsMm:vertices,indices,topology};
}
export async function computeManifoldBoolean(left,right,operation,{id,role,config,sourceIds}){
 if(left.role!=='physical'||right.role!=='physical')throw Error('Select two physical boundaries');
 operationSettings(config);
 const method={union:'add',intersection:'intersect',difference:'subtract'}[operation];
 if(!method)throw Error('Unsupported material Boolean operation');
 // Validate the authored boundaries before entering the alternate kernel;
 // never turn a JS source-validity refusal into a silent WASM success.
 inspectMaterialBoundary(left,config);inspectMaterialBoundary(right,config);
 const origin=left.transform.originMm,Module=await runtime();let a,b,result,parts=[];
 try{
  a=inputMesh(left,origin,config,Module);b=inputMesh(right,origin,config,Module);
  const inputFaces=a.faces+b.faces;
  if(inputFaces>config.maxWork)throw Error('Configured WASM input triangle budget exceeded');
  result=a.solid[method](b.solid);
  if(result.status()!=='NoError')throw Error('WASM Boolean failed: '+result.status());
  const volume=result.volume();
  if(!Number.isFinite(volume)||volume<0)throw Error('WASM produced invalid material volume');
  if(result.isEmpty())return {body:null,volumeMm3:0,warning:'Empty material result; operands retained',work:inputFaces,kernel:'manifold-3d@3.3.2'};
  if(inputFaces+result.numTri()>config.maxWork)throw Error('Configured WASM input/output triangle budget exceeded');
  parts=result.decompose();
  const warning=parts.length>1?'Multiple independent material components; touching components are not welded into a single manifold solid':'';
  const mesh=outputMesh(result),roundoff=Math.max(a.maxRoundoffMm,b.maxRoundoffMm);
  const asset={kind:'mesh',frame:FRAME,parameters:mesh,resolution:{method:'Manifold WASM material Boolean',kernel:'manifold-3d@3.3.2',operation,operands:[left.geometryRef,right.geometryRef],sourceIds,settings:config,volumeMm3:volume,maxInputRoundoffMm:roundoff,components:parts.length,warning}};
  const body=makeBody({id,role,transform:{originMm:[...origin],basis:IDENTITY_BASIS},asset,provenance:'explicit tessellated material '+operation+' (Manifold WASM); operands retained'});
  return {body,volumeMm3:volume,warning,work:inputFaces+result.numTri(),workBasis:'input and output triangle count; worker cancellation bounds runtime',kernel:'manifold-3d@3.3.2',components:parts.length,maxInputRoundoffMm:roundoff};
 }finally{for(const p of parts)p.delete();result?.delete();a?.solid.delete();b?.solid.delete();}
}
