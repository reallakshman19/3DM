import assert from 'node:assert/strict';
import fs from 'node:fs';
import {FRAME,IDENTITY_BASIS as basis,makeBody,envelope} from '../vendor/geometry-contract/geometry-contract.mjs';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {writeRvm} from '../src/rvm-writer.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
const tessellation={radialSegments:128,longitudinalSegments:192};
const profile={originMm:[100,-120,40],roles:['physical'],profile:'all-facets',materialId:0,tessellation};
const rows=[],document={components:[]},candidates=[],expect=[];
const determinant=m=>m[0]*(m[4]*m[8]-m[5]*m[7])-m[3]*(m[1]*m[8]-m[2]*m[7])+m[6]*(m[1]*m[5]-m[2]*m[4]);
const inner=(a,b,c)=>a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
function facets(p){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];let volume=0;
 for(const polygon of p.facets){const v=polygon[0].vertices;assert.equal(v.length,3);volume+=inner(...v)/6;for(const q of v)q.forEach((x,i)=>{lo[i]=Math.min(lo[i],x);hi[i]=Math.max(hi[i],x);});}
 return {volumeMm3:volume*determinant(p.matrix)*1e9,box:[...lo,...hi]};
}
function add(kind,params,expected,bbox){
 const id=kind+'-'+expect.length,a=(expect.length+1)*.137,b=(expect.length+1)*.081,ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b),rotation={x:[ca,sa,0],y:[-sa*cb,ca*cb,sb],z:[sa*sb,-ca*sb,cb]},transform={originMm:[1020.125+expect.length*100,-220.375,80.875],basis:rotation};
 const body=makeBody({id,role:'physical',transform,asset:{kind,frame:FRAME,parameters:params},provenance:'dimensioned analytic/facet parity witness'});
 document.components.push({id,derived:{geometryExchange:envelope([body])}});
 candidates.push({name:id,center:transform.originMm.map((x,i)=>x-profile.originMm[i]),basis:rotation,kind,...params,...(kind==='elbow'?{localBbox:bbox}:{})});
 expect.push({id,kind,expected,bbox});
}
for(let i=1;i<=4;i++){
 const r=8+5*i,h=31+7*i,R=48+8*i,s=r/2,angle=[Math.PI/2,Math.PI,1.5*Math.PI,2*Math.PI][i-1];
 add('box',{lengths:[r,h,13+i]},r*h*(13+i),[-r/2,-h/2,-(13+i)/2,r/2,h/2,(13+i)/2]);
 add('cylinder',{radius:r,length:h},Math.PI*r*r*h,[-r,-r,-h/2,r,r,h/2]);
 add('sphere',{diameter:2*r},4*Math.PI*r**3/3,[-r,-r,-r,r,r,r]);
 add('snout',{radiusBottom:r,radiusTop:s,height:h,offsetX:2,offsetY:-3},Math.PI*h/3*(r*r+r*s+s*s),[Math.min(-r,2-s),Math.min(-r,-3-s),-h/2,Math.max(r,2+s),Math.max(r,-3+s),h/2]);
 const points=[];for(let j=0;j<=i;j++)for(const rr of [R-r,R+r])points.push([rr*Math.cos(j*Math.PI/2),rr*Math.sin(j*Math.PI/2)]);
 const bbox=[Math.min(...points.map(x=>x[0])) ,Math.min(...points.map(x=>x[1])),-r,Math.max(...points.map(x=>x[0])),Math.max(...points.map(x=>x[1])),r].map(x=>Math.abs(x)<1e-10?0:x);
 add('elbow',{bendRadius:R,tubeRadius:r,sweepAngleRad:angle},Math.PI*r*r*R*angle,bbox);
}
const all=compileGeometryRvm(document,profile),data=scanRvmPrimitivePayloads(all.rvm);
const experimental=writeRvm({root:{name:'TRIAL',primitives:candidates,children:[]}},{experimentalRvmPrimitiveCodes:['code4-elbow'],allowExperimentalCode4ElbowEmission:true}),analytic=scanRvmPrimitivePayloads(experimental);
assert.equal(data.length,20);assert.equal(analytic.length,20);
for(let i=0;i<expect.length;i++){
 const p=analytic[i],e=expect[i],f=facets(data[i]),volErr=Math.abs(f.volumeMm3-e.expected)/e.expected;
 const boundErr=Math.max(...f.box.map((v,j)=>Math.abs(v-e.bbox[j]))),nativeBoundError=Math.max(...p.bbox.map((v,j)=>Math.abs(v-e.bbox[j])));
 const nativeScale=Math.cbrt(determinant(p.matrix))*1000;
 assert.ok(Math.abs(nativeScale-1)<1e-6);assert.ok(volErr<.01,e.id+' volume');assert.ok(boundErr<=.1,e.id+' facet bounds '+boundErr);assert.ok(nativeBoundError<=.1,e.id+' analytic bounds');
 assert.ok(p.matrix.every((v,j)=>Math.abs(v-data[i].matrix[j])<1e-9));
 const c=candidates[i],q=[17.125,-12.5,31.75],target=c.center.map((v,k)=>v+q[0]*c.basis.x[k]+q[1]*c.basis.y[k]+q[2]*c.basis.z[k]),actual=target.map((_,k)=>1000*(p.matrix[9+k]+q[0]*p.matrix[k]+q[1]*p.matrix[3+k]+q[2]*p.matrix[6+k])),placementErrorMm=Math.hypot(...actual.map((v,k)=>v-target[k]));assert.ok(placementErrorMm<=.1);
 const d=p.payload,calc=p.code===2?d[0]*d[1]*d[2]:p.code===8?Math.PI*d[0]**2*d[1]:p.code===9?Math.PI*d[0]**3/6:p.code===7?Math.PI*d[2]/3*(d[0]**2+d[0]*d[1]+d[1]**2):Math.PI*d[1]**2*d[0]*d[2];
 assert.ok(Math.abs(calc-e.expected)/e.expected<1e-6);
 rows.push({id:e.id,code:p.code,expectedMm3:e.expected,facetMm3:f.volumeMm3,analyticMm3:calc,relativeVolumeError:volErr,boundsErrorMm:boundErr,analyticBoundsErrorMm:nativeBoundError,placementErrorMm});
}
assert.throws(()=>writeRvm({root:{name:'WITHOUT-OPT-IN',primitives:[candidates.find(p=>p.kind==='elbow')],children:[]}}),/Experimental/);
const broken=structuredClone(document);broken.components[0].derived.geometryExchange.bodies[0].asset.parameters.lengths[0]=999;
assert.equal(compileGeometryRvm(broken,profile).audit.counts['invalid-body'],1);
const reflected=structuredClone(document);reflected.components[0].derived.geometryExchange.bodies[0].transform.basis.x=[-1,0,0];
assert.equal(compileGeometryRvm(reflected,profile).audit.counts['invalid-body'],1);
const badRadius={...candidates.find(p=>p.kind==='elbow'),tubeRadius:999};
assert.throws(()=>writeRvm({root:{name:'BAD',primitives:[badRadius],children:[]}},{experimentalRvmPrimitiveCodes:['code4-elbow'],allowExperimentalCode4ElbowEmission:true}),/Experimental/);
assert.throws(()=>compileGeometryRvm(document,{...profile,originMm:[0,0,Infinity]}),/Explicit export origin/);
const large=structuredClone(document);large.components=large.components.slice(0,1);const original=large.components[0].derived.geometryExchange.bodies[0];large.components[0].derived.geometryExchange=envelope([makeBody({...original,transform:{...original.transform,originMm:[1e9+17,0,0]}})]);
const warned=compileGeometryRvm(large,{...profile,profile:'hybrid',originMm:[0,0,0],placementToleranceMm:.1});assert.equal(warned.audit.counts.written,1);assert.equal(warned.audit.counts['source-warning'],1);assert.equal(compileGeometryRvm(large,{...profile,profile:'hybrid',originMm:[1e9,0,0],placementToleranceMm:.1}).audit.counts['source-warning'],undefined);
assert.throws(()=>compileGeometryRvm(document,{...profile,placementToleranceMm:0}),/positive/);
const prod=compileGeometryRvm(document,{...profile,profile:'hybrid'});assert.ok(!scanRvmPrimitivePayloads(prod.rvm).some(p=>p.code===4));
if(process.env.GEOMETRY_PARITY_OUT){fs.mkdirSync(process.env.GEOMETRY_PARITY_OUT,{recursive:true});fs.writeFileSync(process.env.GEOMETRY_PARITY_OUT+'/analytic-trial.rvm',Buffer.from(experimental));fs.writeFileSync(process.env.GEOMETRY_PARITY_OUT+'/all-facets.rvm',Buffer.from(all.rvm));}
console.log(JSON.stringify({cases:rows,maxVolumeError:Math.max(...rows.map(r=>r.relativeVolumeError)),maxBoundsErrorMm:Math.max(...rows.map(r=>r.boundsErrorMm)),experimentalCode4Only:true,critical:5,general:2,result:'PASS'}));
