import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {FRAME,IDENTITY_BASIS,makeBody,envelope,hashText,collectGeometry,validateBody} from '../vendor/geometry-contract/geometry-contract.mjs';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {geometryDocument} from '../src/geometry-document.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
const opts={originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0};
const transform={originMm:[12,34,56],basis:IDENTITY_BASIS};
const body=(id,kind,parameters,t=transform)=>makeBody({id,role:'physical',transform:t,asset:{kind,frame:FRAME,parameters},provenance:'analytic conformance witness'});
const comp=(id,bodies,type)=>({id,type,derived:{geometryExchange:envelope(bodies)}});
const read=r=>scanRvmPrimitivePayloads(r.rvm);
const source=fs.readFileSync(new URL('../samples/WT01_C2.uxml',import.meta.url),'utf8');
const original=geometryDocument(source);assert.equal(original.components.length,36);assert.equal(collectGeometry(original).bodies.length,0);
assert.equal(compileGeometryRvm(original,opts).rvm,null);assert.equal(collectGeometry(original).issues.length,36);
for(const v of ['', 'abc','geometry\u2603'.repeat(500)])assert.equal(hashText(v),createHash('sha256').update(v).digest('hex'));
// Real, explicitly authored closed hollow annular mesh conformance witness.
function annulus(outer,inner,h,n){
 const positionsMm=[],indices=[];
 for(const z of [0,h])for(const r of [outer,inner])for(let i=0;i<n;i++)positionsMm.push(r*Math.cos(2*Math.PI*i/n),r*Math.sin(2*Math.PI*i/n),z);
 const quad=(a,b,c,d)=>indices.push(a,b,c,b,d,c);
 for(let i=0;i<n;i++){const j=(i+1)%n;
  quad(i,j,2*n+i,2*n+j);quad(n+i,3*n+i,n+j,3*n+j);
  quad(i,n+i,j,n+j);quad(2*n+i,2*n+j,3*n+i,3*n+j);
 }
 return {positionsMm,indices,topology:'closed'};
}
const witnesses=[];
for(let i=0;i<4;i++){
 const v=i+1;
 witnesses.push(body('box'+v,'box',{lengths:[12*v,20,30]}),body('cyl'+v,'cylinder',{radius:12*v,length:37}),body('sphere'+v,'sphere',{diameter:20*v}),body('snout'+v,'snout',{radiusBottom:20,radiusTop:10,height:37*v,offsetX:2,offsetY:3}),body('hollow'+v,'mesh',annulus(50,20,10*v,96)));
}
const doc={components:[comp('CUSTOM',witnesses,'owner_custom')]},r=compileGeometryRvm(doc,opts),decoded=read(r);
assert.equal(decoded.length,20);assert.equal(r.audit.counts.written,20);assert.equal(r.audit.complete,true);
// C1: arbitrary classification and absent catalogue cannot alter actual binary primitives.
const renamed=structuredClone(doc);renamed.components[0].type='unrecognized-part';renamed.components[0].derived.engineeringAttributes={MATERIAL:'USER'};
assert.deepEqual(read(compileGeometryRvm(renamed,opts)),decoded);
// C2: native analytic dimensions and annulus triangle count equal independent source values.
assert.deepEqual(decoded[0].payload,[12,20,30]);assert.deepEqual(decoded[1].payload,[12,37]);
assert.equal(decoded[4].facets.length,768);
// C3: rotations and rebase; compare independent world transform value for one local point.
const skew=body('rot','mesh',{positionsMm:[0,0,0,80,0,0,0,40,0],indices:[0,1,2],topology:'surface'},{originMm:[105,210,315],basis:{x:[0,1,0],y:[-1,0,0],z:[0,0,1]}});
const rot=read(compileGeometryRvm({components:[comp('ROT',[skew])]}, {...opts,originMm:[5,10,15]}))[0];
const p=rot.facets[0][0].vertices[1],w=[0,1,2].map(k=>1000*(rot.matrix[k]*p[0]+rot.matrix[k+3]*p[1]+rot.matrix[k+6]*p[2]+rot.matrix[k+9]));
assert.ok(w.every((x,i)=>Math.abs(x-[100,280,300][i])<.001));
// C4: invalid body cannot poison a valid sibling or emit a proxy.
const bad=structuredClone(witnesses[0]);bad.id='corrupt';bad.asset.parameters.lengths[0]=999;
const mixed=compileGeometryRvm({components:[comp('MIX',[witnesses[1],bad])]},opts);
assert.equal(mixed.audit.counts.written,1);assert.equal(mixed.audit.counts['invalid-body'],1);assert.equal(mixed.audit.complete,false);
assert.throws(()=>validateBody(bad),/hash mismatch/);
// C5: degenerate and malformed topology / handedness explicitly rejected.
assert.throws(()=>body('bad','mesh',{positionsMm:[0,0,0,1,0,0,2,0,0],indices:[0,1,2],topology:'surface'}),/degenerate/);
assert.throws(()=>body('bad','mesh',{positionsMm:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],topology:'closed'}),/unbalanced/);
assert.throws(()=>body('bad','box',{lengths:[1,2,3]},{originMm:[0,0,0],basis:{x:[-1,0,0],y:[0,1,0],z:[0,0,1]}}),/right-handed/);
// G1: explicit profiles and identity parity; unsupported analytic body is omitted, not converted to proxy.
const facets=compileGeometryRvm(doc,{...opts,profile:'facets-only'}),analytic=compileGeometryRvm(doc,{...opts,profile:'analytic-only'});
assert.equal(facets.audit.counts.written,4);assert.equal(analytic.audit.counts.written,16);
assert.equal(new Set(r.audit.ledger.map(x=>x.reviewName)).size,20);
// G2: standalone compiler reads only represented geometry; edit changes actual bytes.
const edited=structuredClone(doc);edited.components[0].derived.geometryExchange.bodies[0]=body('box1','box',{lengths:[14,20,30]});
assert.deepEqual(read(compileGeometryRvm(edited,opts))[0].payload,[14,20,30]);
assert.deepEqual(read(compileGeometryRvm(edited,opts)).slice(1),decoded.slice(1));
if(process.env.GEOMETRY_EVIDENCE_DIR){const dir=process.env.GEOMETRY_EVIDENCE_DIR;fs.writeFileSync(dir+'/authored-20.rvm',Buffer.from(r.rvm));fs.writeFileSync(dir+'/authored-20.att',r.att);fs.writeFileSync(dir+'/authored-20.json',JSON.stringify(doc));fs.writeFileSync(dir+'/authored-20.audit.json',JSON.stringify(r.audit,null,2));}
console.log(JSON.stringify({critical:5,general:2,constructedBodies:20,actualLegacyWT01Components:36,decodedKinds:decoded.reduce((hist,p)=>(hist[p.code]=(hist[p.code]||0)+1,hist),{}),result:'PASS'}));

// Mutate the actual emitted binary from the geometry parity witness; the scanner
// must never accept a valid prefix after corruption or a truncated END.
const nativeBytes=Buffer.from(r.rvm);
assert.throws(()=>scanRvmPrimitivePayloads(nativeBytes.subarray(0,-1)),/framing/);
assert.throws(()=>scanRvmPrimitivePayloads(Buffer.concat([nativeBytes,Buffer.from([1])])),/trailing/);
const badPointer=Buffer.from(nativeBytes);badPointer.writeUInt32BE(4,16);
assert.throws(()=>scanRvmPrimitivePayloads(badPointer),/extent/);
const facetOffset=decoded.find(p=>p.code===11).offset;
const badCount=Buffer.from(nativeBytes);badCount.writeUInt32BE(0xffffffff,facetOffset+104);
assert.throws(()=>scanRvmPrimitivePayloads(badCount),/polygon count/);
const badVertex=Buffer.from(nativeBytes);badVertex.writeUInt32BE(0x7fc00000,facetOffset+116);
assert.throws(()=>scanRvmPrimitivePayloads(badVertex),/Non-finite/);
const unknown=Buffer.from(nativeBytes);for(let i=0;i<4;i++)unknown.writeUInt32BE(88,decoded[0].offset+i*4);
assert.throws(()=>scanRvmPrimitivePayloads(unknown),/Unsupported native chunk/);
const badEnd=Buffer.from(nativeBytes);badEnd.writeUInt32BE(0xdeadbeef,badEnd.length-4);
assert.throws(()=>scanRvmPrimitivePayloads(badEnd),/END: payload/);
const badBounds=Buffer.from(nativeBytes);badBounds.writeFloatBE(1e10,decoded[0].offset+80);
assert.throws(()=>scanRvmPrimitivePayloads(badBounds),/inverted primitive bounding box/);
