// Optional deterministic offline browser test route: exact installed Three.js
// distribution matching the production import map; never a mock renderer.
import fs from 'node:fs';
import path from 'node:path';
export async function routePinnedBrowserDependencies(page){
 const dir=process.env.PLAYWRIGHT_THREE_DIR;if(!dir)return;
 if(JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8')).version!=='0.160.0')throw Error('Expected actual Three.js 0.160.0 distribution');
 await page.route('https://unpkg.com/three@0.160.0/**',r=>{
  const rel=new URL(r.request().url()).pathname.split('/three@0.160.0/')[1],file=path.resolve(dir,rel||'');
  if(!file.startsWith(path.resolve(dir)+path.sep)||!fs.existsSync(file))return r.abort();
  return r.fulfill({path:file,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
 });
}
