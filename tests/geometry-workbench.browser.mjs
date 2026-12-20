import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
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
 assert.deepEqual(errors,[]);
}finally{await fs.writeFile(path.join(out,'browser-results.json'),JSON.stringify({rows,errors},null,2));await browser.close();server.close();}
