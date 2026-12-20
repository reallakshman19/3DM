import assert from 'node:assert/strict';
import {makeBody,envelope,FRAME,IDENTITY_BASIS as basis} from '../vendor/geometry-contract/geometry-contract.mjs';
import {attAttributes} from '../src/att-writer.js';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {tessellateAsset} from '../src/geometry-solid-kernel.js';
import {orientPhysicalMesh} from '../src/rvm-physical-winding.js';
import {computeConfiguredBoolean} from '../src/geometry-boolean-dispatch.js';
const settings={toleranceMm:.0001,maxWork:2000000,tessellation:{radialSegments:48,longitudinalSegments:48},kernel:'hybrid'};
const box=(id,lengths,originMm)=>makeBody({id,role:'physical',transform:{originMm,basis},asset:{kind:'box',frame:FRAME,parameters:{lengths}},provenance:'analytic dimensions'});
const a=box('a',[100,80,60],[50,40,30]),mesh=tessellateAsset(a.asset,settings.tessellation);
const flipped={...mesh,indices:mesh.indices.flatMap((v,i,arr)=>i%3===0?[v,arr[i+2],arr[i+1]]:[])};
const normal=orientPhysicalMesh(flipped);assert.equal(normal.reversedShells,1);assert.deepEqual(normal.mesh.indices,mesh.indices);
const attrs=attAttributes({'ENDTYPE':'A','NEW':'B','A-B':'C','A_B':'D','ATTKEY_A':'E','note':"a&end&b\nc'd"});
assert.equal(new Set(attrs.map(([k])=>k)).size,attrs.length);assert.ok(attrs.every(([k,v])=>!k.startsWith('END')&&!k.startsWith('NEW')&&!v.includes('&end&')&&!v.includes('\n')));
assert.ok(attrs.some(([k,v])=>k==='ATTR_X_454E4454595045'&&v==='A'));assert.ok(attrs.some(([k])=>k.startsWith('ATTVAL_')));
const opts={originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0};
const ref={...a,role:'reference'},bad={...a,geometryRef:'invalid'},f=makeBody({...a,asset:{kind:'mesh',frame:FRAME,parameters:flipped}});
const doc={components:[{id:'ref',derived:{geometryExchange:envelope([ref])}},{id:'bad',derived:{geometryExchange:envelope([bad])}},{id:'flip',derived:{geometryExchange:envelope([f])}}]};
const before=JSON.stringify(doc),r=compileGeometryRvm(doc,opts);
assert.equal(JSON.stringify(doc),before);assert.equal(r.audit.sourceCoverage.excludedOccurrences,1);assert.equal(r.audit.sourceCoverage.unresolvedOccurrences,1);assert.equal(r.audit.ledger.find(x=>x.status==='written').reversedShells,1);
const no=compileGeometryRvm(doc,{...opts,profile:'analytic-only'});assert.equal(no.audit.sourceCoverage.notWrittenOccurrences,1);
for(const off of [[100,80,0],[100,80,60],[99.999,0,0]]){
 const b=box('b',[40,30,50],off.map((v,i)=>v+[20,15,25][i])),iv=off.reduce((p,v,i)=>p*Math.max(0,Math.min([100,80,60][i],v+[40,30,50][i])-Math.max(0,v)),1);
 const x=await computeConfiguredBoolean(a,b,'union',{id:'u',role:'physical',config:settings,sourceIds:['a','b']});
 assert.ok(Math.abs(x.volumeMm3-(540000-iv))<.01);assert.equal(x.kernel,'manifold-3d@3.3.2');
 if(iv===0){assert.equal(x.components,2);assert.match(x.warning,/not welded/);}
}
await assert.rejects(computeConfiguredBoolean({...a,role:'reference'},a,'union',{id:'u',role:'physical',config:settings}),/physical/);
console.log('PASS: reserved tokens/collisions, reversible ATT, winding correction, coverage distinctions, 3 WASM fallback witnesses, role falsifier');
