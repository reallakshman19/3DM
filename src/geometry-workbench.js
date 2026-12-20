import {makeBody,envelope} from '../vendor/geometry-contract/geometry-contract.mjs';
import {geometryDocument} from './geometry-rvm-compiler.js';
import {authoredAsset} from './geometry-solid-kernel.js';
import {makeWireframe} from './geometry-wireframe.js';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s,view=makeWireframe($('preview'));
let doc={components:[]},pending=null,result=null,sourceName='geometry';
const hints={box:'{"lengths":[100,80,60]}',cylinder:'{"radius":50,"length":100}',sphere:'{"diameter":100}',snout:'{"radiusBottom":50,"radiusTop":25,"height":80,"offsetX":0,"offsetY":0}',pyramid:'{"bottom":[100,80],"top":[50,40],"offset":[0,0],"height":60}',mesh:'{"positionsMm":[0,0,0,100,0,0,0,100,0],"indices":[0,1,2],"topology":"surface"}',extrusion:'{"outer":[[0,0],[100,0],[100,100],[0,100]],"holes":[[[25,25],[75,25],[75,75],[25,75]]],"heightMm":60}',sweep:'{"outer":[[0,0],[100,0],[100,50],[0,50]],"sections":[{"originMm":[0,0,0],"basis":{"x":[1,0,0],"y":[0,1,0],"z":[0,0,1]}},{"originMm":[30,40,100],"basis":{"x":[1,0,0],"y":[0,1,0],"z":[0,0,1]}}]}',elbow:'{"bendRadius":100,"tubeRadius":25,"sweepAngleRad":1.5707963267948966}'};
const prefs=['profile','origin','placementTolerance','material','radial','longitudinal','previewLimit','glbScale','glbRole','glbScene','booleanTolerance','booleanWork','operandPolicy','booleanRole'];
const configKey='geometry-workbench.settings.v2';
try{const saved=JSON.parse(localStorage.getItem(configKey)||'null');if(saved){$('validateMaterial').checked=saved.validateMaterial===true;for(const id of prefs)if(saved.values?.[id]!==undefined)$(id).value=saved.values[id];for(const el of document.querySelectorAll('[name=roles]'))el.checked=saved.roles?.includes(el.value)??el.checked;}}catch{}
function savePrefs(){try{localStorage.setItem(configKey,JSON.stringify({values:Object.fromEntries(prefs.map(id=>[id,$(id).value])),roles:roles(),validateMaterial:$('validateMaterial').checked}));}catch{status('Settings persistence unavailable');}}
const roles=()=>[...document.querySelectorAll('[name=roles]:checked')].map(x=>x.value);
const tessellation=()=>({radialSegments:$('radial').valueAsNumber,longitudinalSegments:$('longitudinal').valueAsNumber});
const setHint=()=>{$('parameters').placeholder=hints[$('kind').value];$('parameterHint').textContent='Format: '+hints[$('kind').value];};
setHint();$('kind').onchange=setHint;
const resetResult=()=>{result=null;for(const k of ['rvm','att','audit'])$(k).disabled=true;view.set([]);$('ledger').textContent='No current conversion.';$('bounds').textContent='No geometry written.';};
let choices=[];
function updateOperands(){
 const old=[$('leftBody').value,$('rightBody').value];choices=doc.components.flatMap(c=>(c.derived?.geometryExchange?.bodies||[]).filter(b=>b.role==='physical').map(b=>({c,b})));
 for(const [i,id] of ['leftBody','rightBody'].entries()){const s=$(id);s.replaceChildren(...choices.map(({c,b},j)=>new Option(c.id+' / '+b.id,String(j))));if(old[i]&&choices[Number(old[i])])s.value=old[i];}
}
function changed(){finish();resetResult();updateOperands();$('sourceState').textContent=doc.components.length+' occurrences in source';$('saveSource').disabled=!doc.components.length;}
function vec(id){const s=$(id).value.split(',');if(s.length!==3||s.some(v=>!v.trim()||!Number.isFinite(Number(v))))throw Error('Enter three numeric coordinates');return s.map(Number);}
function begin(message,onResult){
 finish();pending=new Worker(new URL('./geometry-workbench-worker.js',import.meta.url),{type:'module'});$('convert').disabled=true;$('cancel').disabled=false;status(message);
 pending.onmessage=({data})=>{if(data.progress){status(data.progress);return;}finish();if(data.error){status(data.error);return;}onResult(data);};
 pending.onerror=e=>{finish();status(e.message||'Worker failed');};
 return pending;
}
$('inputFile').onchange=async()=>{try{
 const f=$('inputFile').files[0];if(!f)return;finish();const nextName=f.name.replace(/\.[^.]+$/,'');
 if(/\.glb$/i.test(f.name)){
  const buffer=await f.arrayBuffer(),role=$('glbRole').value,sceneText=$('glbScene').value;
  const importSettings={role,mmPerUnit:$('glbScale').valueAsNumber,...(sceneText!==''?{sceneIndex:$('glbScene').valueAsNumber}:{})};
  begin('Reading GLB triangles…',data=>{doc=data.source;sourceName=nextName;for(const el of document.querySelectorAll('[name=roles]'))if(el.value===role)el.checked=true;savePrefs();changed();status('Loaded '+f.name+' ('+doc.components.length+' mesh occurrences)');}).postMessage({operation:'import-glb',buffer,importSettings},[buffer]);
 }else{const parsed=geometryDocument(await f.text());doc=parsed;sourceName=nextName;changed();status('Loaded '+f.name);}
 }catch(e){status(e.message);}};
$('clear').onclick=()=>{doc={components:[]};$('inputFile').value='';sourceName='geometry';changed();status('Source cleared');};
$('addBody').onclick=()=>{try{
 if(pending)return;
 const uid=$('uid').value.trim();if(!uid)throw Error('Occurrence ID is required');
 let c=doc.components.find(c=>c.id===uid);
 if(c&&!c.derived?.geometryExchange)throw Error('Existing legacy occurrence has no authoritative geometry; use a new occurrence ID');
 const list=c?.derived?.geometryExchange?.bodies||[],asset=authoredAsset($('kind').value,JSON.parse($('parameters').value),tessellation());
 let id=$('bodyId').value.trim();if(!id){let index=1;while(list.some(b=>b.id==='body-'+index))index++;id='body-'+index;}
 const body=makeBody({id,role:$('bodyRole').value,transform:{originMm:vec('placement'),basis:JSON.parse($('basis').value)},asset,provenance:'direct user-authored geometry'});
 const previous=list.findIndex(b=>b.id===id),updated=previous<0?[...list,body]:list.map((b,i)=>i===previous?body:b);
 const commit=()=>{if(c)c.derived.geometryExchange=envelope(updated);else doc.components.push({id:uid,derived:{geometryExchange:envelope([body])}});changed();status((previous<0?'Added ':'Replaced ')+uid+' / '+body.id);};
 if(body.role==='physical'&&asset.kind==='mesh'){begin('Validating authored material…',commit).postMessage({operation:'inspect-material',body,config:materialConfig()});}else commit();
 }catch(e){status(e.message);}};
function materialConfig(){return {toleranceMm:$('booleanTolerance').valueAsNumber,maxWork:$('booleanWork').valueAsNumber,tessellation:tessellation()};}
function operand(id){const value=$(id).value;if(value===''||!choices[Number(value)])throw Error('Select a physical operand');return choices[Number(value)];}
$('inspectBody').onclick=()=>{try{const {b}=operand('leftBody');if(pending)return;begin('Checking authored boundary…',d=>status('Valid material: '+d.material.volumeMm3+' mm³; '+d.material.shells+' shell(s)')).postMessage({operation:'inspect-material',body:b,config:materialConfig()});}catch(e){status(e.message);}};
$('runBoolean').onclick=()=>{try{
 if(pending)return;const left=operand('leftBody'),right=operand('rightBody'),uid=$('booleanUid').value.trim();
 if(left.b===right.b)throw Error('Select distinct operands');if(!uid||doc.components.some(c=>c.id===uid))throw Error('New unique result occurrence ID required');
 const operator=$('operator').value,role=$('booleanRole').value,retain=$('operandPolicy').value,config=materialConfig(),sourceIds=[left,right].map(({c,b})=>[c.id,b.id]);
 begin('Computing material Boolean…',d=>{const r=d.boolean;if(!r.body){status(r.warning);return;}
  if(retain==='reference'){for(const {c,b} of [left,right])c.derived.geometryExchange=envelope(c.derived.geometryExchange.bodies.map(x=>x.id===b.id?{...x,role:'reference'}:x),[c.derived.geometryExchange.warning,'Operand retained as reference by user selection'].filter(Boolean).join('; '));}
  doc.components.push({id:uid,type:'GENERIC-BOOLEAN',derived:{geometryExchange:envelope([r.body],r.warning||undefined)}});changed();status('Added '+uid+'; '+r.volumeMm3+' mm³; original operands retained');
 }).postMessage({operation:'boolean',left:left.b,right:right.b,operator,settings:{id:'result',role,config,sourceIds}});
 }catch(e){status(e.message);}};
$('convert').onclick=()=>{
 if(pending)return;
 try{
  if(!$('material').value.trim())throw Error('Select material ID');
  const options={profile:$('profile').value,originMm:vec('origin'),roles:roles(),materialId:$('material').valueAsNumber,tessellation:tessellation(),previewLimit:$('previewLimit').valueAsNumber,...($('placementTolerance').value.trim()?{placementToleranceMm:$('placementTolerance').valueAsNumber}:{}),...($('validateMaterial').checked?{materialValidation:materialConfig()}:{})};
  resetResult();begin('Compiling geometry…',data=>{result=data;view.set(data.decoded);$('audit').disabled=false;$('rvm').disabled=$('att').disabled=!data.rvm;
   $('ledger').textContent=JSON.stringify(data.audit,null,2);$('bounds').textContent=data.previewSummary?JSON.stringify(data.previewSummary):'No geometry written.';status((data.audit.counts.written||0)+' written; '+(data.audit.complete?'complete':'partial — review ledger'));
  }).postMessage({source:doc,options});
 }catch(e){finish();status(e.message);}
};
function finish(){pending?.terminate();pending=null;$('cancel').disabled=true;$('convert').disabled=false;}
$('cancel').onclick=()=>{finish();resetResult();status('Cancelled');};
for(const id of prefs)$(id).onchange=()=>{finish();resetResult();savePrefs();status('Settings changed; compile again');};
$('validateMaterial').onchange=()=>{finish();resetResult();savePrefs();status('Material validation setting changed; compile again');};
for(const el of document.querySelectorAll('[name=roles]'))el.onchange=()=>{finish();resetResult();savePrefs();status('Settings changed; compile again');};
function save(name,content,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type}));a.href=url;a.download=sourceName+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('rvm').onclick=()=>save('.rvm',result.rvm,'application/octet-stream');
$('att').onclick=()=>save('.att',result.att,'text/plain');
$('audit').onclick=()=>save('.audit.json',JSON.stringify(result.audit,null,2),'application/json');
$('saveSource').onclick=()=>save('.geometry.json',JSON.stringify(doc),'application/json');
$('zoom').oninput=()=>view.zoom(Number($('zoom').value));$('fit').onclick=()=>{$('zoom').value=1;view.reset();};
