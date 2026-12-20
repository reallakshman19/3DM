import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
import {bindWrittenGeometry} from '../src/geometry-written-identity.js';
const root=process.cwd(),out=process.env.GEOMETRY_BROWSER_OUTPUT||'artifacts/geometry-browser';
await fs.mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.glb':'model/gltf-binary','.uxml':'application/xml'};
const server=http.createServer(async(req,res)=>{try{const file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!file.startsWith(root+path.sep))throw Error('out of root');res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(file));}catch{res.statusCode=404;res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage();
const errors=[],rows=[];page.on('pageerror',e=>errors.push(e.message));
const L=id=>page.locator('#'+id),wait=msg=>page.waitForFunction(msg=>document.querySelector('#status').textContent.includes(msg),msg,{timeout:120000});
const record=(name,actual)=>{rows.push({name,actual,pass:true});console.log('BROWSER PASS',name,JSON.stringify(actual));};
const compile=async count=>{await L('convert').click();await wait(count+' written');const a=JSON.parse(await L('ledger').textContent());assert.equal(a.counts.written||0,count);return a;};
const body=async(kind,params,uid='CUSTOM')=>{await L('uid').fill(uid);await L('kind').selectOption(kind);await L('parameters').fill(JSON.stringify(params));await L('addBody').click();await wait('Added '+uid);};
const download=async(id,name)=>{const p=page.waitForEvent('download',{timeout:120000});await L(id).click();const d=await p;await d.saveAs(path.join(out,name));return fs.readFile(path.join(out,name));};
async function change(id,value){await L(id).fill(value);await L('material').focus();}
try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/geometry-workbench.html');await page.waitForSelector('#convert');
 assert.equal(await page.title(),'Geometry-first RVM workbench');record('actual workbench page opened',await page.title());
 await body('box',{lengths:[120,70,35]});await compile(1);record('direct analytical box',1);
 await body('extrusion',{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[[[25,25],[75,25],[75,75],[25,75]]],heightMm:60});await compile(2);record('through-hole extrusion',2);
 const basis={x:[1,0,0],y:[0,1,0],z:[0,0,1]};await body('sweep',{outer:[[0,0],[20,0],[20,10],[0,10]],sections:[{originMm:[0,0,0],basis},{originMm:[10,20,100],basis}]});await compile(3);record('placed-section sweep',3);
 await body('elbow',{bendRadius:100,tubeRadius:10,sweepAngleRad:Math.PI/2});await compile(4);record('torus tessellation',4);
 await L('profile').selectOption('all-facets');await compile(4);let b=await download('rvm','direct-all-facets.rvm');assert.ok(scanRvmPrimitivePayloads(b).every(p=>p.code===11));record('all-facets binary download',4);
 await L('profile').selectOption('analytic-only');await compile(1);record('analytic-only without proxies',1);
 await L('profile').selectOption('facets-only');await compile(2);record('resolved facets-only profile',2);
 await L('profile').selectOption('hybrid');await change('origin','100,200,300');await compile(4);let audit=JSON.parse(await L('ledger').textContent());assert.deepEqual(audit.options.originMm,[100,200,300]);await download('saveSource','direct.geometry.json');await page.reload();assert.equal(await L('profile').inputValue(),'hybrid');assert.equal(await L('origin').inputValue(),'100,200,300');record('persisted configuration and rebase',audit.options.originMm);
 await L('inputFile').setInputFiles('samples/WT01_C2.uxml');await wait('Loaded WT01_C2');audit=await compile(0);assert.equal(audit.counts['legacy-no-geometry'],36);assert.equal(await L('rvm').isDisabled(),true);record('actual legacy WT01 does not fabricate bodies',36);
 await page.getByText('GLB import settings',{exact:true}).click();await L('glbRole').selectOption('reference');await L('inputFile').setInputFiles('samples/BM_CII_reference_v69_isonote_axial_resolver.glb');await wait('Loaded BM_CII_reference');audit=await compile(372);assert.equal(audit.counts.written,372);b=await download('rvm','actual-BM_CII.rvm');assert.equal(scanRvmPrimitivePayloads(b).length,372);await download('att','actual-BM_CII.att');await page.screenshot({path:path.join(out,'actual-model-desktop.png'),fullPage:true});record('actual source GLB → binary RVM+ATT',372);
 await page.setViewportSize({width:390,height:844});const mobile=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,id:e.id,right:e.getBoundingClientRect().right})).slice(0,10)}));assert.ok(mobile.scroll<=mobile.viewport,JSON.stringify(mobile));await page.screenshot({path:path.join(out,'mobile.png'),fullPage:true});record('responsive real browser viewport',390);
 await L('convert').click();await L('cancel').click();await wait('Cancelled');assert.equal(await L('rvm').isDisabled(),true);record('cancel invalidates prior binary',true);
 await L('clear').click();await L('inputFile').setInputFiles(path.join(out,'direct.geometry.json'));await wait('Loaded direct.geometry.json');await compile(4);record('reopen downloaded source',4);

 await L('clear').click();await L('placement').fill('1000000017,0,0');await L('origin').fill('0,0,0');await L('placementTolerance').fill('0.1');
 await body('box',{lengths:[25,35,45]},'FAR-PLACEMENT');await compile(1);let q=JSON.parse(await L('ledger').textContent());assert.equal(q.counts['source-warning'],1);assert.ok(q.ledger.some(r=>r.placementRoundoffBoundMm>.1));
 await change('origin','1000000000,0,0');await compile(1);q=JSON.parse(await L('ledger').textContent());assert.equal(q.counts['source-warning'],undefined);record('optional placement warning and rebase retention',1);
 // Prototype: standalone source occurrence coverage, exact visual body picks,
 // editable source transactions, and visual Boolean operands.
 await page.setViewportSize({width:1440,height:900});await L('clear').click();await change('origin','0,0,0');await L('placement').fill('0,0,0');await L('placementTolerance').fill('0.1');
 for(const [i,[kind,parameters]] of [['cylinder',{radius:20,length:85}],['sphere',{diameter:50}],['snout',{radiusBottom:25,radiusTop:12,height:50,offsetX:0,offsetY:0}],['pyramid',{bottom:[70,50],top:[35,25],offset:[0,0],height:40}]].entries()){
  await L('placement').fill([i*120,0,0].join(','));await body(kind,parameters,'PROTOTYPE-'+i);await compile(i+1);record('standalone generic '+kind,i+1);
 }
 await L('clear').click();await L('placement').fill('0,0,0');await body('box',{lengths:[100,100,100]},'A');await L('placement').fill('250,0,0');await body('box',{lengths:[100,100,100]},'B');audit=await compile(2);assert.equal(audit.sourceCoverage.sourceOccurrences,2);assert.equal(audit.sourceCoverage.writtenOccurrences,2);record('all authored occurrences accounted',audit.sourceCoverage.sourceOccurrences);
 await L('fit').click();await L('preview').scrollIntoViewIfNeeded();const br=await L('preview').boundingBox(),local=[-50-125,-50,-50],yaw=.65,pitch=.5,scale=.83*Math.min(br.width,br.height)/350,xr=local[0]*Math.cos(yaw)-local[1]*Math.sin(yaw),yr=local[0]*Math.sin(yaw)+local[1]*Math.cos(yaw);
 await page.mouse.click(br.x+br.width/2+xr*scale,br.y+br.height/2-(local[2]*Math.cos(pitch)-yr*Math.sin(pitch))*scale);assert.match(await L('pickedBody').textContent(),/A \/ body-1/);assert.equal(await L('sourceOccurrence').inputValue(),'0');record('actual written body picked by decoded binary identity','A/body-1');
 await L('loadBody').click();await wait('Loaded body A / body-1');assert.equal(await L('uid').inputValue(),'A');await L('parameters').fill('{"lengths":[120,100,100]}');await L('placement').fill('0,20,0');await L('addBody').click();await wait('Replaced A');assert.equal(await L('rvm').isDisabled(),true);audit=await compile(2);
 let editedBytes=await download('rvm','prototype-body-edited.rvm'),owned=bindWrittenGeometry(editedBytes,scanRvmPrimitivePayloads(editedBytes),audit.ledger);assert.deepEqual(owned.find(p=>p.owner.uid==='A').payload,[120,100,100]);assert.deepEqual(owned.find(p=>p.owner.uid==='B').payload,[100,100,100]);record('explicit scoped body edit and unchanged bystander',owned.map(p=>({uid:p.owner.uid,payload:p.payload})));
 await L('undoGeometry').click();await wait('Geometry edit undone');assert.equal(await L('rvm').isDisabled(),true);await compile(2);let undoBytes=await download('rvm','prototype-body-undo.rvm');assert.deepEqual(scanRvmPrimitivePayloads(undoBytes)[0].payload,[100,100,100]);record('undo invalidates previous output and restores dimensions',true);
 await L('redoGeometry').click();await wait('Geometry edit redone');await compile(2);let redoBytes=await download('rvm','prototype-body-redo.rvm');assert.deepEqual(scanRvmPrimitivePayloads(redoBytes)[0].payload,[120,100,100]);record('redo restores explicit edit',true);
 await L('sourceOccurrence').selectOption('1');await L('sourceBody').selectOption('0');await L('loadBody').click();await L('placement').fill('50,20,0');await L('addBody').click();await wait('Replaced B');await compile(2);
 await L('sourceOccurrence').selectOption('0');await L('sourceBody').selectOption('0');await L('useLeft').click();await wait('as left operand');await L('sourceOccurrence').selectOption('1');await L('sourceBody').selectOption('0');await L('useRight').click();await wait('as right operand');assert.equal(await L('leftBody').inputValue(),'0');assert.equal(await L('rightBody').inputValue(),'1');record('visual body selection binds distinct Boolean operands',true);
 await L('booleanUid').fill('PROTOTYPE-UNION');await L('operandPolicy').selectOption('reference');await L('runBoolean').click();await wait('Added PROTOTYPE-UNION');await compile(1);const union=await download('rvm','prototype-union.rvm');assert.equal(scanRvmPrimitivePayloads(union).length,1);const saved=JSON.parse((await download('saveSource','prototype-source.json')).toString());assert.deepEqual(saved.components.slice(0,2).map(c=>c.derived.geometryExchange.bodies[0].role),['reference','reference']);assert.equal(saved.components[0].derived.geometryWorkbenchEdits[0].operation,'add');assert.ok(saved.components[0].derived.geometryWorkbenchEdits.some(e=>e.operation==='replace'&&e.before.geometryRef));record('visual Boolean retains source roles and custody',1);
 await L('undoGeometry').click();await compile(2);await L('redoGeometry').click();await compile(1);record('Boolean history reopens operands without losing source',true);await page.screenshot({path:path.join(out,'prototype-visual-boolean.png'),fullPage:true});
 await L('inputFile').setInputFiles('samples/WT01_C2.uxml');await wait('Loaded WT01_C2');audit=await compile(0);assert.equal(audit.sourceCoverage.unresolvedOccurrences,36);await L('sourceOccurrence').selectOption('0');assert.match(await L('sourceInfo').textContent(),/No explicit source geometry/);assert.equal(await L('rvm').isDisabled(),true);assert.equal(await L('audit').isDisabled(),false);await download('audit','prototype-legacy-coverage.json');record('actual missing source authority visible and auditable',36);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(out,'prototype-coverage-mobile.png'),fullPage:true});record('prototype coverage and settings mobile',390);
 assert.deepEqual(errors,[]);
}finally{await fs.writeFile(path.join(out,'browser-results.json'),JSON.stringify({rows,errors},null,2));await browser.close();server.close();}
