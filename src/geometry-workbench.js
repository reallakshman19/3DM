import {makeBody,envelope,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
import {geometryDocument} from './geometry-rvm-compiler.js';
import {makeWireframe} from './geometry-wireframe.js';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s,view=makeWireframe($('preview'));
let doc={components:[]},pending=null,result=null,sourceName='geometry';
const hints={box:'{"lengths":[100,80,60]}',cylinder:'{"radius":50,"length":100}',sphere:'{"diameter":100}',snout:'{"radiusBottom":50,"radiusTop":25,"height":80,"offsetX":0,"offsetY":0}',pyramid:'{"bottom":[100,80],"top":[50,40],"offset":[0,0],"height":60}',mesh:'{"positionsMm":[0,0,0,100,0,0,0,100,0],"indices":[0,1,2],"topology":"surface"}'};
const setHint=()=>{$('parameters').placeholder=hints[$('kind').value];$('parameterHint').textContent='Format: '+hints[$('kind').value];};
setHint();$('kind').onchange=setHint;
const resetResult=()=>{result=null;for(const k of ['rvm','att','audit'])$(k).disabled=true;view.set([]);$('ledger').textContent='No current conversion.';};
function changed(){finish();resetResult();$('sourceState').textContent=doc.components.length+' occurrences in source';$('saveSource').disabled=!doc.components.length;}
function vec(id){const s=$(id).value.split(',');if(s.length!==3||s.some(v=>!v.trim()||!Number.isFinite(Number(v))))throw Error('Enter three numeric coordinates');return s.map(Number);}
$('inputFile').onchange=async()=>{try{const f=$('inputFile').files[0];if(!f)return;doc=geometryDocument(await f.text());sourceName=f.name.replace(/\.[^.]+$/,'');changed();status('Loaded '+f.name);}catch(e){status(e.message);}};
$('clear').onclick=()=>{doc={components:[]};$('inputFile').value='';sourceName='geometry';changed();status('Source cleared');};
$('addBody').onclick=()=>{try{
 const uid=$('uid').value.trim();if(!uid)throw Error('Occurrence ID is required');
 let c=doc.components.find(c=>c.id===uid);
 if(c&&!c.derived?.geometryExchange)throw Error('Existing legacy occurrence has no authoritative geometry; use a new occurrence ID');
 const list=c?.derived?.geometryExchange?.bodies||[],asset={kind:$('kind').value,frame:FRAME,parameters:JSON.parse($('parameters').value)};
 const body=makeBody({id:'body-'+(list.length+1),role:'physical',transform:{originMm:vec('placement'),basis:JSON.parse($('basis').value)},asset,provenance:'direct user-authored geometry'});
 if(c)c.derived.geometryExchange=envelope([...list,body]);else doc.components.push({id:uid,derived:{geometryExchange:envelope([body])}});
 changed();status('Added '+uid+' / '+body.id);
 }catch(e){status(e.message);}};
$('convert').onclick=()=>{
 if(pending)return;
 try{
  if(!$('material').value.trim())throw Error('Select material ID');
  const options={profile:$('profile').value,originMm:vec('origin'),roles:[...document.querySelectorAll('[name=roles]:checked')].map(x=>x.value),materialId:$('material').valueAsNumber};
  resetResult();pending=new Worker(new URL('./geometry-workbench-worker.js',import.meta.url),{type:'module'});
  $('convert').disabled=true;$('cancel').disabled=false;status('Compiling geometry…');
  pending.onmessage=({data})=>{finish();if(data.error){status(data.error);return;}result=data;view.set(data.decoded);$('audit').disabled=false;$('rvm').disabled=$('att').disabled=!data.rvm;
   $('ledger').textContent=JSON.stringify(data.audit,null,2);status((data.audit.counts.written||0)+' written; '+(data.audit.complete?'complete':'partial — review ledger'));};
  pending.onerror=e=>{finish();status(e.message||'Worker failed');};
  pending.postMessage({source:doc,options});
 }catch(e){finish();status(e.message);}
};
function finish(){pending?.terminate();pending=null;$('cancel').disabled=true;$('convert').disabled=false;}
$('cancel').onclick=()=>{finish();resetResult();status('Cancelled');};
for(const id of ['profile','origin','material'])$(id).onchange=()=>{finish();resetResult();status('Settings changed; compile again');};
for(const el of document.querySelectorAll('[name=roles]'))el.onchange=()=>{finish();resetResult();status('Settings changed; compile again');};
function save(name,content,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type}));a.href=url;a.download=sourceName+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('rvm').onclick=()=>save('.rvm',result.rvm,'application/octet-stream');
$('att').onclick=()=>save('.att',result.att,'text/plain');
$('audit').onclick=()=>save('.audit.json',JSON.stringify(result.audit,null,2),'application/json');
$('saveSource').onclick=()=>save('.geometry.json',JSON.stringify(doc),'application/json');
$('zoom').oninput=()=>view.zoom(Number($('zoom').value));$('fit').onclick=()=>{$('zoom').value=1;view.reset();};
