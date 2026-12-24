import fs from 'node:fs';import assert from 'node:assert/strict';
import {recordSourceEvidence} from '../src/geometry-source-evidence.js';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {geometryDocument} from '../src/geometry-document.js';
import {importGlbGeometry} from '../src/geometry-glb-import.js';
import {facetPayload} from '../src/rvm-facet-group.js';
const source=geometryDocument(fs.readFileSync(new URL('../samples/WT01_C2.uxml',import.meta.url)));
const c=source.components.find(x=>x.type==='SUPPORT'),e={status:'missing',notes:'Explicit support profile/section unavailable',locator:'WT01_C2 / '+c.id};
const next=recordSourceEvidence(source,c.id,e),{geometrySourceEvidence,...other}=next.components.find(x=>x.id===c.id).derived;
assert.deepEqual(other,c.derived);assert.deepEqual(next.anchors,source.anchors);assert.deepEqual(next.ports,source.ports);
const opts={originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0};
assert.equal(compileGeometryRvm(next,opts).rvm,null);
assert.throws(()=>recordSourceEvidence(source,c.id,{...e,status:'documented',locator:''}),/locator/);
assert.throws(()=>recordSourceEvidence({...source,components:[...source.components,c]},c.id,e),/Ambiguous/);
// Actual tracked GLB, remove geometry from only one owner as an explicit
// regression perturbation, then associate that same body, not another model.
const doc=importGlbGeometry(fs.readFileSync(new URL('../samples/BM_CII_reference_v69_isonote_axial_resolver.glb',import.meta.url)),{mmPerUnit:1000,role:'reference'}),owner=doc.components[0],body=owner.derived.geometryExchange.bodies[0];
const {geometryExchange,...rest}=owner.derived,prior={...doc,components:doc.components.map(x=>x===owner?{...x,derived:rest}:x)};
assert.throws(()=>recordSourceEvidence(prior,owner.id,e,body),/Missing\/conflicting/);
const attached=recordSourceEvidence(prior,owner.id,{status:'documented',locator:'same GLB source occurrence '+owner.id,notes:'same source body retained'},body);
assert.deepEqual(attached.components[0].derived.geometryExchange.bodies,[body]);
assert.deepEqual(attached.components.slice(1),prior.components.slice(1));
assert.throws(()=>recordSourceEvidence(attached,owner.id,{status:'authored',notes:'test'},body),/Existing bodies/);
// Independent writer byte oracle from physical triangles of actual GLB.
const mesh=body.asset.parameters,bytes=facetPayload({mesh}),view=new DataView(bytes),idx=mesh.indices.slice(0,3),points=idx.map(i=>mesh.positionsMm.slice(3*i,3*i+3).map(Math.fround));
assert.equal(view.getUint32(0),mesh.indices.length/3);assert.equal(bytes.byteLength,4+80*mesh.indices.length/3);
for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert.equal(view.getFloat32(12+i*24+j*4),points[i][j]);
const u=points[1].map((x,i)=>x-points[0][i]),v=points[2].map((x,i)=>x-points[0][i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],l=Math.hypot(...n);
for(let i=0;i<3;i++)assert.equal(view.getFloat32(24+i*4),Math.fround(n[i]/l));
console.log('Actual original WT01 evidence-only, tracked GLB same-owner attachment, independent facet bytes and negative controls passed.');
const structured=recordSourceEvidence(source,c.id,{...e,field:'support physical boundary',observed:'not recorded'});
assert.deepEqual(structured.components.find(x=>x.id===c.id).derived.geometrySourceEvidence.at(-1).dimension,{field:'support physical boundary',observed:'not recorded',proposed:null,unit:null});
assert.throws(()=>recordSourceEvidence(source,c.id,{...e,field:'wall',observed:'not recorded',proposed:'10',unit:'mm'}),/documented\/authored/);
assert.throws(()=>recordSourceEvidence(source,c.id,{...e,status:'documented',field:'wall',proposed:'10'}),/explicit unit/);
const conflicting=structuredClone(source),port=conflicting.ports[0];port.anchorId=conflicting.anchors.find(a=>a.componentId!==port.componentId).id;
const conflictAudit=compileGeometryRvm(conflicting,opts).audit;
assert.ok(conflictAudit.ledger.some(x=>x.uid===port.componentId&&x.status==='source-warning'&&x.message.includes('different occurrence')));
