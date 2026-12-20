import assert from 'node:assert/strict';
import {FRAME,IDENTITY_BASIS as basis,makeBody,envelope} from '../vendor/geometry-contract/geometry-contract.mjs';
import {tessellateAsset} from '../src/geometry-solid-kernel.js';
import {computeMaterialBoolean,inspectMaterialBoundary} from '../src/geometry-material-operations.js';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
const config={toleranceMm:.0001,maxWork:2000000,tessellation:{radialSegments:48,longitudinalSegments:48}};
const create=(id,kind,parameters,originMm=[0,0,0],b=basis,role='physical')=>makeBody({id,role,transform:{originMm,basis:b},asset:{kind,frame:FRAME,parameters},provenance:'dimensioned engineering validation witness'});
const box=(id,x,y,z,originMm,b)=>create(id,'box',{lengths:[x,y,z]},originMm,b);
const opts={id:'result',role:'physical',config,sourceIds:[['A','a'],['B','b']]},rows=[];
function compare(name,a,b,commonVolume){
 const av=a.asset.parameters.lengths.reduce((x,y)=>x*y,1),bv=b.asset.parameters.lengths.reduce((x,y)=>x*y,1);
 for(const [operation,expected] of Object.entries({union:av+bv-commonVolume,intersection:commonVolume,difference:av-commonVolume})){
  const r=computeMaterialBoolean(a,b,operation,opts);assert.ok(Math.abs(r.volumeMm3-expected)<=Math.max(.001,expected*1e-6),name+' '+operation+': '+r.volumeMm3+' != '+expected);
  if(r.body){const out=compileGeometryRvm({components:[{id:name,derived:{geometryExchange:envelope([r.body])}}]},{profile:'hybrid',originMm:[0,0,0],materialId:0,roles:['physical']});assert.equal(scanRvmPrimitivePayloads(out.rvm).length,1);}
  else assert.equal(expected,0);
  rows.push({name,operation,expected,observed:r.volumeMm3,work:r.work});
 }
}
const a=box('a',100,80,60,[0,0,0]);
compare('overlap-X',a,box('b',100,80,60,[40,0,0]),60*80*60);
compare('overlap-XYZ',a,box('b',100,80,60,[30,20,10]),70*60*50);
compare('disjoint',a,box('b',40,40,40,[200,0,0]),0);
compare('nested-cavity',a,box('b',30,20,10,[0,0,0]),6000);
compare('coincident',a,box('b',100,80,60,[0,0,0]),100*80*60);
compare('rotated-90deg',a,box('b',80,100,60,[25,0,0],{x:[0,1,0],y:[-1,0,0],z:[0,0,1]}),75*80*60);
compare('large-origin',box('a',100,80,60,[2e9,-3e9,1e9]),box('b',100,80,60,[2e9+40,-3e9,1e9]),60*80*60);
assert.equal(rows.length,21);
// Critical falsifiers: open physical surface, self-intersecting shells,
// inconsistent cavities, exhausted budget, role mismatch and corrupt digest.
const surface=create('s','mesh',{positionsMm:[0,0,0,10,0,0,0,10,0],indices:[0,1,2],topology:'surface'});
assert.throws(()=>inspectMaterialBoundary(surface,config),/closed shell/);
function combined(a,b,offset){
 const A=tessellateAsset(a.asset,config.tessellation),B=tessellateAsset(b.asset,config.tessellation),N=A.positionsMm.length/3;
 return create('combined','mesh',{positionsMm:[...A.positionsMm,...B.positionsMm.map((v,i)=>v+offset[i%3])],indices:[...A.indices,...B.indices.map(x=>x+N)],topology:'closed'});
}
assert.throws(()=>inspectMaterialBoundary(combined(a,box('b',100,80,60,[0,0,0]),[20,0,0]),config),/intersect|touch/);
assert.throws(()=>inspectMaterialBoundary(combined(a,box('b',10,10,10,[0,0,0]),[0,0,0]),config),/cavity winding/);
assert.throws(()=>inspectMaterialBoundary(a,{...config,maxWork:1}),/work limit/);
assert.throws(()=>computeMaterialBoolean({...a,role:'reference'},a,'union',opts),/physical/);
const bad=structuredClone(a);bad.asset.parameters.lengths[0]=9;assert.throws(()=>inspectMaterialBoundary(bad,config),/hash mismatch/);
// General: no mutation and empty result is not a fabricated primitive.
const snapshot=JSON.stringify(a);const empty=computeMaterialBoolean(a,box('b',10,10,10,[500,0,0]),'intersection',opts);assert.equal(empty.body,null);assert.equal(JSON.stringify(a),snapshot);
const curved=[],r=15,L=80,V=Math.PI*r*r*L,d=10,cylinder=create('cylinder','cylinder',{radius:r,length:L});
function curvedCases(name,left,right,Va,Vb,Vi,expectedUnresolved=false){
 for(const [operation,expected] of Object.entries({union:Va+Vb-Vi,intersection:Vi,difference:Va-Vi})){
  if(expectedUnresolved&&operation==='difference'){assert.throws(()=>computeMaterialBoolean(left,right,operation,opts),/Intersecting or touching/);curved.push({name,operation,status:'unresolved tangent contact'});continue;}
  const q=computeMaterialBoolean(left,right,operation,opts);const error=Math.abs(q.volumeMm3-expected)/Math.max(1,expected);assert.ok(error<=.01,name+' '+operation+' '+error);curved.push({name,operation,expected,observed:q.volumeMm3,error});
 }
}
curvedCases('nested curved cavity',box('box',100,100,100,[0,0,0]),cylinder,1e6,V,V);
curvedCases('parallel curved intersection',cylinder,create('offset','cylinder',{radius:r,length:L},[d,0,0]),V,V,(2*r*r*Math.acos(d/(2*r))-d/2*Math.sqrt(4*r*r-d*d))*L);
const transverse={x:[0,0,1],y:[0,-1,0],z:[1,0,0]};
curvedCases('equal orthogonal tangent boundary',cylinder,create('transverse','cylinder',{radius:r,length:L},[0,0,0],transverse),V,V,16*r**3/3,true);
const small=10,N=20000,step=Math.PI/N;let integral=0;for(let j=0;j<=N;j++){const t=-Math.PI/2+j*step,y=small*Math.sin(t),value=4*Math.sqrt(r*r-y*y)*small**2*Math.cos(t)**2;integral+=(j===0||j===N?1:j%2?4:2)*value;}integral*=step/3;
curvedCases('unequal orthogonal intersection',cylinder,create('transverse-small','cylinder',{radius:small,length:L},[0,0,0],transverse),V,Math.PI*small**2*L,integral);
const invalid=combined(a,box('b',100,80,60,[0,0,0]),[20,0,0]);
const compiledOptions={profile:'hybrid',originMm:[0,0,0],materialId:0,roles:['physical'],materialValidation:config};
const rejected=compileGeometryRvm({components:[{id:'invalid',derived:{geometryExchange:envelope([invalid])}}]},compiledOptions);
assert.equal(rejected.rvm,null);assert.equal(rejected.audit.counts.unresolved,1);
const warned=compileGeometryRvm({components:[{id:'surface',derived:{geometryExchange:envelope([surface])}}]},{...compiledOptions,materialValidation:undefined});
assert.equal(warned.audit.counts.written,1);assert.equal(warned.audit.counts['source-warning'],1);
console.log(JSON.stringify({critical:8,general:2,cases:rows,curved,result:'PASS'}));
