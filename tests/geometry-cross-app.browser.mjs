// Actual static module pages, real native fixture uploads and real downloads.
// Run with the pinned editor candidate provided as GEOMETRY_EDITOR_ROOT.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import {geometryDocument} from '../src/geometry-rvm-compiler.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
import {bindWrittenGeometry} from '../src/geometry-written-identity.js';
const converter=path.resolve('.'),editor=path.resolve(process.env.GEOMETRY_EDITOR_ROOT||'../GLB-PCF-2.5-Editor-work'),out=path.resolve('artifacts/geometry-browser/cross-app');await fs.mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.uxml':'application/xml'};
const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost'),[prefix,...parts]=decodeURIComponent(url.pathname).split('/').slice(1),root=prefix==='editor'?editor:prefix==='converter'?converter:null;if(!root)throw Error('root');const file=path.resolve(root,...parts);if(!file.startsWith(root+path.sep))throw Error('path');res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(file));}catch{res.statusCode=404;res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),E=await ctx.newPage(),R=await ctx.newPage(),errors=[],rows=[];
for(const page of [E,R])page.on('pageerror',e=>errors.push(e.message));
const L=(page,id)=>page.locator('#'+id);
const wait=async(page,msg)=>{try{await page.waitForFunction(msg=>document.querySelector('#status').textContent.includes(msg),msg,{timeout:60000});}catch(e){console.error('BROWSER WAIT FAILURE',msg,await L(page,'status').textContent().catch(()=>''),errors);throw e;}};
async function download(page,id,file){const pending=page.waitForEvent('download',{timeout:180000});await L(page,id).click();const d=await pending;await d.saveAs(file);return fs.readFile(file);}
// The BM1 fixture contains 11 pipes with explicit raw OD/wall authority.
// Remaining 16 source records have no resolved physical geometry.
const fixtures=[['WT01_C2',path.join(converter,'samples/WT01_C2.uxml'),22,36],...[
 ['editor-l-elbow-sp01',3,3],['editor-olet-drain-sp02',3,3],['glb-pcf-pcf-scene',0,15],['glb-pcf-route-z',0,9],['lfea-bm1-drawing',13,27],['editor-tee-branch-wt01',14,14]
].map(([n,count,total])=>[n,path.join(editor,'tests/fixtures/geometry-native',n+'.uxml'),count,total])];
const basis={x:[1,0,0],y:[0,1,0],z:[0,0,1]};
async function author(page,uid,variant){
 await L(page,'uid').fill(uid);await L(page,'origin').fill(variant?'1200,200,900':'800,0,500');
 await L(page,'attributes').fill(JSON.stringify({TAG:uid,MATERIAL:'explicit example dimensions'}));
 const bodies=variant?[['sweep','sweep',{outer:[[0,0],[30,0],[30,12],[0,12]],sections:[{originMm:[0,0,0],basis},{originMm:[10,20,80],basis}]},'0,0,0','physical'],['marker','sphere',{diameter:36},'140,120,0','reference']]:[['plate','extrusion',{outer:[[0,0],[120,0],[120,90],[0,90]],holes:[[[30,20],[80,20],[80,70],[30,70]]],heightMm:25},'0,0,0','physical'],['bracket','box',{lengths:[40,35,90]},'160,20,35','physical']];
 for(const [id,kind,params,offset,role] of bodies){await L(page,'bodyId').fill(id);await L(page,'kind').selectOption(kind);await L(page,'parameters').fill(JSON.stringify(params));await L(page,'offset').fill(offset);await L(page,'role').selectOption(role);await L(page,'add').click();await wait(page,'Staged '+id);}
 await L(page,'apply').click();await wait(page,'Added '+uid);
}
async function run([name,file,eligible,total],viewport,authored=false,variant=0){
 await E.setViewportSize(viewport);await R.setViewportSize(viewport);
 await E.goto(base+'/editor/geometry-assembly.html');await R.goto(base+'/converter/geometry-workbench.html');await E.waitForSelector('#source');
 await L(E,'source').setInputFiles(file);await wait(E,'Loaded '+path.basename(file));
 const original=geometryDocument(await fs.readFile(file,'utf8'));
 if(authored)await author(E,'AUTHORED-'+variant,variant);
 await L(E,'radial').fill('48');await L(E,'longitudinal').fill('48');await L(E,'publish').click();await wait(E,(eligible+(authored?2:0))+' bodies published');
 const tag=name+'-'+viewport.width+(authored?'-authored-'+variant:''),ux=path.join(out,tag+'.uxml'),native=await download(E,'download',ux),doc=geometryDocument(native.toString());
 assert.equal(doc.components.length,total+(authored?1:0));assert.deepEqual(doc.anchors.slice(0,original.anchors.length),original.anchors);
 assert.deepEqual(doc.components.slice(0,total).map(c=>c.id),original.components.map(c=>c.id));
 for(let i=0;i<total;i++)assert.deepEqual(doc.components[i].rawAttributes,original.components[i].rawAttributes);
 await L(R,'inputFile').setInputFiles(ux);await wait(R,'Loaded '+path.basename(ux));
 if(authored&&variant)await R.locator('[name=roles][value=reference]').check();else await R.locator('[name=roles][value=reference]').uncheck();
 const count=eligible+(authored?2:0);await L(R,'convert').click();await wait(R,count+' written');
 const audit=JSON.parse(await L(R,'ledger').textContent());assert.equal(audit.counts.written||0,count);
 assert.equal(audit.sourceCoverage.sourceOccurrences,doc.components.length);
 assert.deepEqual(audit.sourceCoverage.rows.map(r=>[r.sourceIndex,r.uid]),doc.components.map((c,i)=>[i,c.id]));
 assert.equal(audit.sourceCoverage.rows.reduce((sum,r)=>sum+r.writtenBodies,0),count);
 const written=audit.ledger.filter(x=>x.status==='written'),expected=doc.components.flatMap(c=>(c.derived?.geometryExchange?.bodies||[]).map(b=>[c.id,b.id,b.geometryRef].join('/'))).sort();
 assert.deepEqual(written.map(x=>[x.uid,x.bodyId,x.geometryRef].join('/')).sort(),expected);
 let bytes=0;if(count){const raw=await download(R,'rvm',path.join(out,tag+'.rvm')),att=await download(R,'att',path.join(out,tag+'.att'));bytes=raw.length;const decoded=scanRvmPrimitivePayloads(raw);assert.equal(decoded.length,count);assert.deepEqual(bindWrittenGeometry(raw,decoded,audit.ledger).map(p=>[p.owner.uid,p.owner.bodyId,p.owner.geometryRef].join('/')).sort(),expected);for(const x of written){assert.ok(att.toString().includes(x.geometryRef));assert.ok(att.toString().includes(x.reviewName));}}
 else assert.ok(await L(R,'rvm').isDisabled());
 for(const page of [E,R])assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(authored||name==='WT01_C2'||name==='editor-olet-drain-sp02'){await E.screenshot({path:path.join(out,tag+'-editor.png'),fullPage:true});await R.screenshot({path:path.join(out,tag+'-rvm.png'),fullPage:true});}
 rows.push({name,viewport:viewport.width,sourceOccurrences:total,written:count,authored,bytes,sourceIdentity:true,attParity:true});console.log('CROSS APP PASS',JSON.stringify(rows.at(-1)));
}
try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844}])for(const fixture of fixtures)await run(fixture,viewport);
 await run(fixtures[3],{width:1440,height:900},true,0);await run(fixtures[4],{width:390,height:844},true,1);
 // Source-bound explicit dimension trial, not a claim of recovered source data.
 await E.goto(base+'/editor/geometry-assembly.html');await R.goto(base+'/converter/geometry-workbench.html');
 await L(E,'source').setInputFiles(fixtures[4][1]);await wait(E,'Loaded '+path.basename(fixtures[4][1]));
 const src=geometryDocument(await fs.readFile(fixtures[4][1],'utf8')),occ=src.components.find(c=>c.id==='route:L1:seg:s1'),anchor=src.anchors.find(a=>a.id===occ.anchorIds[0]);
 await E.getByText('Attach explicit geometry to an unresolved source occurrence',{exact:true}).click();
 await L(E,'sourceOccurrence').selectOption(occ.id);await L(E,'sourceAnchor').selectOption(anchor.id);await L(E,'origin').fill([anchor.point.x,anchor.point.y,anchor.point.z].join(','));
 await L(E,'sourceEvidence').fill('Development dimension trial; not original source evidence');
 await L(E,'bodyId').fill('explicit-trial');await L(E,'kind').selectOption('box');await L(E,'parameters').fill('{"lengths":[23,31,47]}');await L(E,'offset').fill('0,0,0');await L(E,'add').click();await wait(E,'Staged explicit-trial');
 await L(E,'attach').click();await wait(E,'Attached geometry to '+occ.id);await L(E,'publish').click();await wait(E,'1 bodies published');
 const sourceTrial=path.join(out,'source-attachment-trial.uxml'),trial=geometryDocument((await download(E,'download',sourceTrial)).toString());
 assert.deepEqual(trial.anchors,src.anchors);assert.deepEqual(trial.components.map(c=>c.id),src.components.map(c=>c.id));assert.equal(trial.components.find(c=>c.id===occ.id).derived.geometryExchange.bodies.length,1);
 await L(R,'inputFile').setInputFiles(sourceTrial);await wait(R,'Loaded source-attachment-trial');await L(R,'convert').click();await wait(R,'1 written');
 const trialBytes=await download(R,'rvm',path.join(out,'source-attachment-trial.rvm'));assert.equal(scanRvmPrimitivePayloads(trialBytes).length,1);
 // UI save must not discard the structured fields during repeated normalization.
 const evidenceOwner=trial.components.findIndex(c=>c.id!==occ.id&&!c.derived?.geometryExchange?.bodies?.length);
 assert.ok(evidenceOwner>=0);await L(R,'sourceOccurrence').selectOption(String(evidenceOwner));
 await L(R,'sourceEvidenceSection').evaluate(e=>e.open=true);
 await L(R,'sourceEvidenceStatus').selectOption('missing');await L(R,'sourceEvidenceLocator').fill('Original source occurrence '+trial.components[evidenceOwner].id);
 await L(R,'sourceEvidenceNotes').fill('Physical boundary not present');await L(R,'sourceEvidenceField').fill('physical boundary');
 await L(R,'sourceEvidenceObserved').fill('not recorded');await L(R,'saveEvidence').click();await wait(R,'Recorded explicit source evidence');
 const evidenceDoc=JSON.parse((await download(R,'saveSource',path.join(out,'source-structured-evidence.json'))).toString());
 assert.deepEqual(evidenceDoc.components[evidenceOwner].derived.geometrySourceEvidence.at(-1).dimension,{field:'physical boundary',observed:'not recorded',proposed:null,unit:null});

 await E.screenshot({path:path.join(out,'source-attachment-editor.png'),fullPage:true});rows.push({name:'source attachment dimension trial',written:1,originalSourceRecovery:false,sourceIdentity:true});
 // Actual UI Boolean, explicit operand role retention, downloaded binary.
 await R.goto(base+'/converter/geometry-workbench.html');
 async function box(uid,origin){await L(R,'uid').fill(uid);await L(R,'kind').selectOption('box');await L(R,'parameters').fill('{"lengths":[100,100,100]}');await L(R,'placement').fill(origin);await L(R,'addBody').click();await wait(R,'Added '+uid);}
 await box('A','0,0,0');await box('B','50,0,0');await R.getByText('Material Boolean operation',{exact:true}).click();await L(R,'leftBody').selectOption('0');await L(R,'rightBody').selectOption('1');await L(R,'booleanUid').fill('UNION');await L(R,'operandPolicy').selectOption('reference');await L(R,'runBoolean').click();await wait(R,'Added UNION');
 // The last journey may have persisted reference role selection.
 await R.locator('[name=roles][value=reference]').uncheck();await L(R,'convert').click();await wait(R,'1 written');
 const b=await download(R,'rvm',path.join(out,'material-boolean.rvm'));assert.equal(scanRvmPrimitivePayloads(b).length,1);rows.push({name:'Boolean controls and reference exclusions',written:1,bytes:b.length});
 await R.screenshot({path:path.join(out,'material-boolean.png'),fullPage:true});
 assert.deepEqual(errors,[]);
}catch(e){await E.screenshot({path:path.join(out,'editor-failure.png'),fullPage:true}).catch(()=>{});await R.screenshot({path:path.join(out,'rvm-failure.png'),fullPage:true}).catch(()=>{});console.error('CROSS APP FAILURE',e.message);throw e;}finally{await fs.writeFile(path.join(out,'cross-app-results.json'),JSON.stringify({rows,errors},null,2));await browser.close();server.close();}
