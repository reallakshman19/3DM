// Native static GLB 2.0 mesh importer. No texture/image/network access. Accessor
// data and scene transforms are read from the supplied bytes, not family labels.
import {makeBody,envelope,FRAME,IDENTITY_BASIS,meshTopology,cross} from '../vendor/geometry-contract/geometry-contract.mjs';
const I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const fail=m=>{throw Error(m)};
const vec=(x,n,label)=>Array.isArray(x)&&x.length===n&&x.every(Number.isFinite)?x:fail('Invalid '+label);
const integer=(x,label,min=0)=>Number.isSafeInteger(x)&&x>=min?x:fail('Invalid '+label);
const mul=(a,b)=>Array.from({length:16},(_,k)=>{const c=Math.floor(k/4),r=k%4;return [0,1,2,3].reduce((s,i)=>s+a[i*4+r]*b[c*4+i],0)});
const point=(m,p)=>[0,1,2].map(r=>m[r]*p[0]+m[4+r]*p[1]+m[8+r]*p[2]+m[12+r]);
const linear=(m,p)=>[0,1,2].map(r=>m[r]*p[0]+m[4+r]*p[1]+m[8+r]*p[2]);
const det=m=>m[0]*(m[5]*m[10]-m[9]*m[6])-m[4]*(m[1]*m[10]-m[9]*m[2])+m[8]*(m[1]*m[6]-m[5]*m[2]);
function localMatrix(n){
 if(n.matrix){const m=vec(n.matrix,16,'node matrix');if(m[3]||m[7]||m[11]||m[15]!==1)fail('Non-affine node matrix');return m;}
 const [x,y,z,w]=vec(n.rotation||[0,0,0,1],4,'node quaternion'),s=vec(n.scale||[1,1,1],3,'node scale'),t=vec(n.translation||[0,0,0],3,'node translation');
 if(Math.abs(x*x+y*y+z*z+w*w-1)>1e-5)fail('Non-unit node quaternion');
 return [(1-2*y*y-2*z*z)*s[0],(2*x*y+2*w*z)*s[0],(2*x*z-2*w*y)*s[0],0,(2*x*y-2*w*z)*s[1],(1-2*x*x-2*z*z)*s[1],(2*y*z+2*w*x)*s[1],0,(2*x*z+2*w*y)*s[2],(2*y*z-2*w*x)*s[2],(1-2*x*x-2*y*y)*s[2],0,...t,1];
}
function readGlb(input){
 const u=input instanceof Uint8Array?input:new Uint8Array(input);
 const d=new DataView(u.buffer,u.byteOffset,u.byteLength);
 if(u.length<20||d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==u.length)fail('Not a complete GLB 2.0 file');
 let doc=null,bin=null;
 for(let o=12;o<u.length;){if(o+8>u.length)fail('Truncated GLB chunk');const n=d.getUint32(o,true),typ=d.getUint32(o+4,true);o+=8;if(n%4||o+n>u.length)fail('Invalid GLB chunk length');
  if(typ===0x4e4f534a){if(doc||bin)fail('GLB JSON chunk order');doc=JSON.parse(new TextDecoder().decode(u.subarray(o,o+n)));}
  else if(typ===0x004e4942){if(!doc||bin)fail('GLB BIN chunk order');bin=new DataView(u.buffer,u.byteOffset+o,n);}
  o+=n;
 }
 if(!doc||!bin||doc.asset?.version!=='2.0'||doc.buffers?.length!==1||doc.buffers[0].uri||doc.buffers[0].byteLength>bin.byteLength)fail('Embedded GLB buffer required');
 if(doc.extensionsRequired?.length)fail('Required GLB extensions unsupported: '+doc.extensionsRequired.join(', '));
 return {doc,bin};
}
function accessor(doc,bin,index,position){
 const a=doc.accessors?.[index],view=doc.bufferViews?.[a?.bufferView];
 if(!a||!view||a.sparse||a.normalized||view.extensions?.EXT_meshopt_compression||view.buffer!==0)fail('Unsupported sparse/normalized/external accessor');
 const n=position?3:1,t=a.componentType,bytes={5121:1,5123:2,5125:4,5126:4}[t];
 if(position?(a.type!=='VEC3'||t!==5126):(a.type!=='SCALAR'||![5121,5123,5125].includes(t)))fail('Unsupported accessor element type');
 const count=integer(a.count,'accessor count',1),start=integer(view.byteOffset||0,'view offset')+integer(a.byteOffset||0,'accessor offset'),stride=integer(view.byteStride||bytes*n,'accessor stride',bytes*n),end=start+(count-1)*stride+bytes*n;
 if(start%bytes||stride%bytes||end>integer(view.byteOffset||0,'view offset')+integer(view.byteLength,'view length')||end>doc.buffers[0].byteLength||end>bin.byteLength)fail('Accessor range exceeds embedded buffer');
 const rd=t===5126?'getFloat32':t===5125?'getUint32':t===5123?'getUint16':'getUint8',out=new Array(count*n);
 for(let i=0;i<count;i++)for(let j=0;j<n;j++){const x=bin[rd](start+i*stride+j*bytes,true);if(!Number.isFinite(x))fail('Nonfinite accessor value');out[i*n+j]=x;}
 return out;
}
export function importGlbGeometry(input,{mmPerUnit,sceneIndex,role}){
 if(!Number.isFinite(mmPerUnit)||mmPerUnit<=0)fail('Explicit positive millimetres per GLB unit required');
 if(!['physical','reference','annotation'].includes(role))fail('Explicit imported body role required');
 const {doc,bin}=readGlb(input),scene=sceneIndex??doc.scene;
 if(!Number.isInteger(scene)||!doc.scenes?.[scene])fail('Select a valid GLB scene');
 const components=[],seen=new Set(),active=new Set(),cache=new Map();
 const axis=p=>[p[0]*mmPerUnit,-p[2]*mmPerUnit,p[1]*mmPerUnit]; // glTF Y-up -> RH Z-up
 const get=(i,pos)=>{const k=i+':'+pos;if(!cache.has(k))cache.set(k,accessor(doc,bin,i,pos));return cache.get(k);};
 const warn=(uid,msg)=>components.push({id:uid,type:'GLB-MESH',derived:{geometryExchange:envelope([],msg)}});
 function walk(index,parent){
  integer(index,'node index');if(active.has(index)||seen.has(index))fail('Cyclic or multiply owned GLB scene node '+index);
  const n=doc.nodes?.[index];if(!n)fail('Invalid scene node');seen.add(index);active.add(index);
  const uid='glb-node-'+index,m=mul(parent,localMatrix(n)),origin=axis(point(m,[0,0,0])),determinant=det(m);
  if(n.mesh!==undefined){
   const mesh=doc.meshes?.[n.mesh],bodies=[],warnings=[];
   if(n.skin!==undefined||n.weights||mesh?.weights){warn(uid,'Skin or morph deformation is not evaluated');}
   else if(!mesh||!Array.isArray(mesh.primitives)||!Number.isFinite(determinant)||determinant===0){warn(uid,'Invalid mesh or singular placement');}
   else{
    for(let i=0;i<mesh.primitives.length;i++){
     const p=mesh.primitives[i];
     try{
      if((p.mode??4)!==4||p.targets||p.extensions?.KHR_draco_mesh_compression)fail('Only explicit triangle primitives without morph/compression are supported');
      const raw=get(p.attributes?.POSITION,true),positionsMm=[];
      for(let j=0;j<raw.length;j+=3)positionsMm.push(...axis(linear(m,raw.slice(j,j+3))));
      const src=p.indices===undefined?Array.from({length:raw.length/3},(_,j)=>j):get(p.indices,false);
      if(src.length%3)fail('Non-triangular index count');
      const indices=[];let drop=0;
      for(let j=0;j<src.length;j+=3){
       let [a,b,c]=src.slice(j,j+3);if([a,b,c].some(k=>!Number.isInteger(k)||k<0||3*k+2>=positionsMm.length))fail('Mesh index outside coordinate accessor');
       if(determinant<0)[b,c]=[c,b];
       const A=positionsMm.slice(3*a,3*a+3),B=positionsMm.slice(3*b,3*b+3),C=positionsMm.slice(3*c,3*c+3);
       if(!Math.hypot(...cross(B.map((x,k)=>x-A[k]),C.map((x,k)=>x-A[k])))){drop++;continue;}
       indices.push(a,b,c);
      }
      if(!indices.length)fail('No nondegenerate triangles');
      const topology=meshTopology({indices}).topology;
      bodies.push(makeBody({id:'primitive-'+i,role,transform:{originMm:origin,basis:IDENTITY_BASIS},asset:{kind:'mesh',frame:FRAME,parameters:{positionsMm,indices,topology},resolution:{method:'GLB source triangle stream with full scene transform',mmPerUnit,mesh:n.mesh,primitive:i}},provenance:'GLB node '+index+' mesh '+n.mesh+' primitive '+i}));
      if(drop)warnings.push('primitive '+i+': '+drop+' zero-area triangles removed');
     }catch(e){warnings.push('primitive '+i+': '+e.message);}
    }
    components.push({id:uid,type:'GLB-MESH',derived:{engineeringAttributes:{GLB_NODE:index,GLB_NAME:n.name||'',GLB_MESH:n.mesh},geometryExchange:envelope(bodies,warnings.join('; '))}});
   }
  }
  for(const child of n.children||[])walk(child,m);active.delete(index);
 }
 for(const i of doc.scenes[scene].nodes||[])walk(i,I);
 return {components,source:{format:'glb/2',sceneIndex:scene,mmPerUnit,role,nodes:seen.size}};
}
