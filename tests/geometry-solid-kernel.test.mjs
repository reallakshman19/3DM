import assert from 'node:assert/strict';
import {authoredAsset,tessellateAsset,extrudeProfile,sweepProfile} from '../src/geometry-solid-kernel.js';
import {FRAME,IDENTITY_BASIS,makeBody,envelope,meshTopology,validateBody} from '../vendor/geometry-contract/geometry-contract.mjs';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
const cfg={radialSegments:96,longitudinalSegments:96},opts={originMm:[0,0,0],roles:['physical'],profile:'all-facets',materialId:0,tessellation:cfg};
const vol=m=>{const p=m.positionsMm,ix=m.indices;let v=0;for(let i=0;i<ix.length;i+=3){const [a,b,c]=ix.slice(i,i+3).map(j=>p.slice(3*j,3*j+3));v+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}return v;};
const rect=(x,y)=>[[0,0],[x,0],[x,y],[0,y]],frame=(x,y,z)=>({originMm:[x,y,z],basis:IDENTITY_BASIS});
const witnesses=[],record=(name,asset,volume)=>{const resolved=tessellateAsset(asset,cfg),actual=vol(resolved),relative=Math.abs(actual-volume)/volume;
 assert.equal(meshTopology(resolved).topology,'closed',name);assert.ok(actual>0,name+' outward volume');assert.ok(relative<=.01,name+' volume error '+relative);
 witnesses.push({name,asset,volume,actual,relative,triangles:resolved.indices.length/3});
};
const prim=(kind,parameters)=>({kind,frame:FRAME,parameters});
for(const scale of [1,2]){
 const r=12*scale,h=31*scale,R=80*scale,l=20*scale;
 record('box-'+scale,prim('box',{lengths:[r,h,l]}),r*h*l);
 record('cylinder-'+scale,prim('cylinder',{radius:r,length:h}),Math.PI*r*r*h);
 record('sphere-'+scale,prim('sphere',{diameter:2*r}),4*Math.PI*r**3/3);
 record('offset-frustum-'+scale,prim('snout',{radiusBottom:r,radiusTop:r/2,height:h,offsetX:2*scale,offsetY:-3*scale}),Math.PI*h/3*(r*r+r*r/2+r*r/4));
 record('cone-'+scale,prim('snout',{radiusBottom:r,radiusTop:0,height:h,offsetX:2,offsetY:3}),Math.PI*r*r*h/3);
 record('pyramid-'+scale,prim('pyramid',{bottom:[r,r],top:[r/2,r/2],height:h,offset:[3,2]}),h/3*(r*r+r*r/2+r*r/4));
 record('quarter-torus-'+scale,prim('elbow',{bendRadius:R,tubeRadius:r,sweepAngleRad:Math.PI/2}),Math.PI*r*r*R*Math.PI/2);
 record('full-torus-'+scale,prim('elbow',{bendRadius:R,tubeRadius:r,sweepAngleRad:2*Math.PI}),2*Math.PI*Math.PI*r*r*R);
}
const holes=[[[5,5],[15,5],[15,15],[5,15]],[[25,5],[35,5],[35,15],[25,15]]];
record('two-through-holes',authoredAsset('extrusion',{outer:rect(40,20),holes,heightMm:10},cfg),(800-200)*10);
record('concave-extrusion',authoredAsset('extrusion',{outer:[[0,0],[20,0],[20,10],[10,10],[10,20],[0,20]],heightMm:5},cfg),300*5);
record('explicit-offset-sweep',authoredAsset('sweep',{outer:rect(20,10),sections:[frame(0,0,0),frame(5,10,20),frame(10,30,40)]},cfg),20*10*40);
record('hollow-swept-shell',authoredAsset('sweep',{outer:rect(30,30),holes:[[[5,5],[25,5],[25,25],[5,25]]],sections:[frame(0,0,0),frame(10,-5,20)]},cfg),(900-400)*20);
assert.equal(witnesses.length,20);
const doc={components:[{id:'CUSTOM-SOLIDS',derived:{geometryExchange:envelope(witnesses.map((w,i)=>makeBody({id:w.name,role:'physical',transform:{originMm:[100*i,0,0],basis:IDENTITY_BASIS},asset:w.asset,provenance:'explicitly authored conformance witness'})))}}]};
const r=compileGeometryRvm(doc,opts),p=scanRvmPrimitivePayloads(r.rvm);
assert.equal(r.audit.counts.written,20);assert.ok(p.every(x=>x.code===11));assert.equal(p.reduce((s,x)=>s+x.facets.length,0),witnesses.reduce((s,w)=>s+w.triangles,0));
for(let i=0;i<p.length;i++){const points=p[i].facets.flatMap(x=>x.flatMap(c=>c.vertices));const unique=points.length;assert.equal(unique,witnesses[i].triangles*3);}
// Five critical negative controls, including forged hash and wrong scene orientation.
assert.throws(()=>extrudeProfile({outer:[[0,0],[10,10],[10,0],[0,10]],heightMm:10}),/Zero-area|Self-intersecting/);
assert.throws(()=>extrudeProfile({outer:rect(10,10),holes:[[[8,8],[12,8],[12,12],[8,12]]],heightMm:10}),/intersect|inside/);
assert.throws(()=>sweepProfile({outer:rect(1,1),sections:[frame(0,0,0),frame(0,0,-1)]}),/reverses/);
assert.throws(()=>tessellateAsset(prim('elbow',{bendRadius:5,tubeRadius:6,sweepAngleRad:1}),cfg),/invalid torus/);
const forged=structuredClone(doc.components[0].derived.geometryExchange.bodies[0]);forged.geometryRef='sha256:wrong';assert.throws(()=>validateBody(forged),/hash mismatch/);
// General profile selection and transform/rebase parity.
assert.equal(compileGeometryRvm(doc,{...opts,profile:'analytic-only'}).audit.counts.written,12);
const rebased=compileGeometryRvm(doc,{...opts,originMm:[123,-456,789]});
assert.equal(scanRvmPrimitivePayloads(rebased.rvm).length,20);
console.log(JSON.stringify({critical:5,general:2,witnesses:witnesses.map(({asset,...w})=>w),maxRelativeVolumeError:Math.max(...witnesses.map(w=>w.relative)),rvmBytes:r.rvm.byteLength,result:'PASS'}));
