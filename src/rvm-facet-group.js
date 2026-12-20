// RVM code 11, big-endian counts and interleaved xyz/nxyz.
// Grammar: cdyk/rvmparser ParserRVM.cpp blob 6480b0a469fc2e71ba19462f13688c1a52d84509.
// One triangular polygon, one contour per input triangle; holes are already resolved.
import {validateMesh,cross} from '../vendor/geometry-contract/geometry-contract.mjs';
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export function facetBounds(primitive){
 const p=validateMesh(primitive.mesh),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const i of p.indices)for(let k=0;k<3;k++){const x=p.positionsMm[3*i+k];lo[k]=Math.min(lo[k],x);hi[k]=Math.max(hi[k],x);}
 return [...lo,...hi];
}
export function facetPayload(primitive){
 const p=validateMesh(primitive.mesh),count=p.indices.length/3,bytes=new Uint8Array(4+80*count),v=new DataView(bytes.buffer);
 v.setUint32(0,count);let off=4;
 for(let i=0;i<p.indices.length;i+=3){
  // Validate after Float32 quantization as well; writer must not emit collapsed geometry.
  const vertices=p.indices.slice(i,i+3).map(j=>p.positionsMm.slice(3*j,3*j+3).map(Math.fround));
  const n=cross(sub(vertices[1],vertices[0]),sub(vertices[2],vertices[0])),l=Math.hypot(...n);
  if(!Number.isFinite(l)||!l)throw Error('Mesh triangle collapses in RVM float32: '+i/3);
  v.setUint32(off,1);v.setUint32(off+4,3);off+=8;
  for(const point of vertices)for(const value of [...point,...n.map(x=>x/l)]){v.setFloat32(off,value);off+=4;}
 }
 return bytes.buffer;
}
// Decode arbitrary contour grammar for structural validation; do not triangulate
// a native multi-contour polygon until a topology-aware reader is available.
export function decodeFacetPayload(view,offset=0){
 const end=view.byteLength,readU=()=>{if(offset+4>end)throw Error('Truncated facet count');const n=view.getUint32(offset);offset+=4;return n;};
 const readF=()=>{if(offset+4>end)throw Error('Truncated facet vertex');const n=view.getFloat32(offset);offset+=4;if(!Number.isFinite(n))throw Error('Non-finite facet value');return n;};
 const count=readU(),polygons=[];
 if(!count||count>Math.floor((end-offset)/80))throw Error('Invalid facet polygon count');
 for(let i=0;i<count;i++){
  const nc=readU(),contours=[];
  if(!nc||nc>Math.floor((end-offset)/76))throw Error('Invalid contour count');
  for(let j=0;j<nc;j++){
   const nv=readU(),vertices=[],normals=[];
   if(nv<3||nv>Math.floor((end-offset)/24))throw Error('Invalid vertex count');
   for(let k=0;k<nv;k++){vertices.push([readF(),readF(),readF()]);normals.push([readF(),readF(),readF()]);}
   contours.push({vertices,normals});
  }
  polygons.push(contours);
 }
 if(offset!==end)throw Error('Trailing facet payload bytes');
 return polygons;
}
