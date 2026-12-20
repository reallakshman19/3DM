import {normalizeSourceEvidence,recordSourceEvidence} from './geometry-source-evidence.js';
import {makeBody,canonicalJson} from '../vendor/geometry-contract/geometry-contract.mjs';
import {authoredAsset} from './geometry-solid-kernel.js';
import {makeWireframe} from './geometry-wireframe.js';
import {createGeometryHistory,uniqueOccurrence,sourceBody,upsertGeometryBody,addBooleanResult,identityKey} from './geometry-workbench-model.js';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s;
const history=createGeometryHistory(),view=makeWireframe($('preview'),{getPickTolerance:()=>$('pickTolerance').valueAsNumber,onPick:previewPick});
let doc=history.current,pending=null,result=null,sourceName='geometry',editTarget=null,previewChoices=[];
const hints={box:'{"lengths":[100,80,60]}',cylinder:'{"radius":50,"length":100}',sphere:'{"diameter":100}',snout:'{"radiusBottom":50,"radiusTop":25,"height":80,"offsetX":0,"offsetY":0}',pyramid:'{"bottom":[100,80],"top":[50,40],"offset":[0,0],"height":60}',mesh:'{"positionsMm":[0,0,0,100,0,0,0,100,0],"indices":[0,1,2],"topology":"surface"}',extrusion:'{"outer":[[0,0],[100,0],[100,100],[0,100]],"holes":[[[25,25],[75,25],[75,75],[25,75]]],"heightMm":60}',sweep:'{"outer":[[0,0],[100,0],[100,50],[0,50]],"sections":[{"originMm":[0,0,0],"basis":{"x":[1,0,0],"y":[0,1,0],"z":[0,0,1]}},{"originMm":[30,40,100],"basis":{"x":[1,0,0],"y":[0,1,0],"z":[0,0,1]}}]}',elbow:'{"bendRadius":100,"tubeRadius":25,"sweepAngleRad":1.5707963267948966}'};
const prefs=['profile','origin','placementTolerance','material','radial','longitudinal','chordError','previewLimit','glbScale','glbRole','glbScene','booleanTolerance','booleanWork','booleanKernel','operandPolicy','booleanRole','pickTolerance'];
const configKey='geometry-workbench.settings.v2';
try{const saved=JSON.parse(localStorage.getItem(configKey)||'null');if(saved){$('validateMaterial').checked=saved.validateMaterial===true;for(const id of prefs)if(saved.values?.[id]!==undefined)$(id).value=saved.values[id];for(const el of document.querySelectorAll('[name=roles]'))el.checked=saved.roles?.includes(el.value)??el.checked;}}catch{}
function savePrefs(){try{localStorage.setItem(configKey,JSON.stringify({values:Object.fromEntries(prefs.map(id=>[id,$(id).value])),roles:roles(),validateMaterial:$('validateMaterial').checked}));}catch{status('Settings persistence unavailable');}}
const roles=()=>[...document.querySelectorAll('[name=roles]:checked')].map(x=>x.value);
const tessellation=()=>({radialSegments:$('radial').valueAsNumber,longitudinalSegments:$('longitudinal').valueAsNumber,...($('chordError').value.trim()?{chordErrorMm:$('chordError').valueAsNumber}:{})});
const setHint=()=>{$('parameters').placeholder=hints[$('kind').value];$('parameterHint').textContent='Format: '+hints[$('kind').value];};
setHint();$('kind').onchange=setHint;
const resetResult=()=>{result=null;for(const k of ['rvm','att','audit'])$(k).disabled=true;view.set([]);previewChoices=[];$('previewCandidates').replaceChildren();$('previewCandidates').disabled=true;$('pickedBody').textContent='No written body selected.';$('ledger').textContent='No current conversion.';$('bounds').textContent='No geometry written.';};
let choices=[];
function updateOperands(){
 const old=[$('leftBody').value,$('rightBody').value].map(v=>choices[Number(v)]).map(x=>x?identityKey(String(x.c.id),x.b.id):null),ownerCounts=new Map();for(const c of doc.components){const uid=String(c?.id??'');ownerCounts.set(uid,(ownerCounts.get(uid)||0)+1);}
 choices=doc.components.flatMap(c=>{if(!c?.id||ownerCounts.get(String(c.id))!==1)return [];const bodies=c.derived?.geometryExchange?.bodies||[],counts=new Map();if(!Array.isArray(bodies))return [];for(const b of bodies)counts.set(b?.id,(counts.get(b?.id)||0)+1);return bodies.filter(b=>b?.role==='physical'&&counts.get(b.id)===1).map(b=>({c,b}));});
 for(const [i,id] of ['leftBody','rightBody'].entries()){const s=$(id);s.replaceChildren(...choices.map(({c,b},j)=>new Option(c.id+' / '+b.id,String(j))));const j=choices.findIndex(x=>identityKey(String(x.c.id),x.b.id)===old[i]);if(j>=0)s.value=String(j);}
}
function resetEdit(){editTarget=null;$('bodyId').value='';$('editState').textContent='New explicit body. Load an existing body before replacing it.';}
function selectedSource(){const i=$('sourceOccurrence').value,j=$('sourceBody').value;if(i===''||j==='')return null;const c=doc.components[Number(i)],b=c?.derived?.geometryExchange?.bodies?.[Number(j)];if(!c||!b)return null;try{return sourceBody(doc,String(c.id),b.id);}catch{return null;}}
function sourceDetails(){const i=$('sourceOccurrence').value,c=i===''?null:doc.components[Number(i)],coverage=result?.audit?.sourceCoverage?.rows[Number(i)],b=selectedSource();if(!c){$('sourceInfo').textContent='No source occurrence selected.';}else{$('sourceInfo').textContent=[c.type||'Unclassified',c.derived?.geometryExchange?.warning||(!c.derived?.geometryExchange?'No explicit source geometry; retain the record and use source attachment with dimension evidence.':''),c.derived?.geometryExchange?.recovery?`Recovery: ${c.derived.geometryExchange.recovery.classification}; required: ${(c.derived.geometryExchange.recovery.missing||[]).join(', ')}`:'',coverage?.sourceAuthority||c.derived?.geometrySourceAuthority||'',...(coverage?.sourceConflicts||c.derived?.geometrySourceConflicts||[]).map(r=>r.field+': raw '+JSON.stringify(r.rawValue)+'; typed '+JSON.stringify(r.typedValue)),coverage?`${coverage.writtenBodies}/${coverage.eligibleBodies} eligible bodies written; ${coverage.status}. ${coverage.issues.map(x=>x.message).join('; ')}`:'Compile to verify geometry coverage.',b?`Body ${b.b.id}; ${b.b.role}; ${b.b.geometryRef}`:''].filter(Boolean).join(' · ');}
 $('saveEvidence').disabled=!c;$('attachEvidenceBody').disabled=!c||!!c.derived?.geometryExchange?.bodies?.length;$('sourceEvidenceHistory').textContent=c?JSON.stringify(c.derived?.geometrySourceEvidence||[],null,2):'';
 for(const k of ['loadBody','useLeft','useRight'])$(k).disabled=!b||(k!=='loadBody'&&b.b.role!=='physical');view.select(b?{uid:String(b.c.id),bodyId:b.b.id,geometryRef:b.b.geometryRef}:null);}
function updateSourceBodies(){const selected=$('sourceOccurrence').value,c=selected===''?null:doc.components[Number(selected)],old=$('sourceBody').value,bodies=c?.derived?.geometryExchange?.bodies;$('sourceBody').replaceChildren(new Option('Choose body',''),...(Array.isArray(bodies)?bodies.map((b,i)=>new Option(`${b?.id??'(missing body ID)'} · ${b?.asset?.kind??'unknown'} · ${b?.role??'unknown'}`,String(i))):[]));if(old!==''&&Array.isArray(bodies)&&bodies[Number(old)])$('sourceBody').value=old;sourceDetails();}
function updateSourceRows(){const old=$('sourceOccurrence').value,coverage=result?.audit?.sourceCoverage;$('sourceOccurrence').replaceChildren(new Option('Choose source occurrence',''),...doc.components.map((c,i)=>new Option(`${c?.id??'(missing UID)'} · ${coverage?.rows[i]?.status??(c?.derived?.geometryExchange?.bodies?.length?'geometry present':'no resolved bodies')}`,String(i))));if(old!==''&&doc.components[Number(old)])$('sourceOccurrence').value=old;updateSourceBodies();$('sourceState').textContent=coverage?`${coverage.sourceOccurrences} occurrences; ${coverage.eligibleOccurrences} source-eligible; ${coverage.unresolvedOccurrences} without eligible geometry; ${coverage.notWrittenOccurrences} eligible but not written; ${coverage.excludedOccurrences} excluded by role; ${coverage.partialOccurrences} partial; ${coverage.writtenOccurrences} written occurrences`:`${doc.components.length} occurrences in source`;}
function changed(){finish();resetResult();resetEdit();updateOperands();updateSourceRows();$('saveSource').disabled=!doc.components.length;$('undoGeometry').disabled=!history.canUndo;$('redoGeometry').disabled=!history.canRedo;}
function adopt(next,replace=false){if(replace){$('sourceOccurrence').value='';$('sourceBody').value='';resetEvidenceDraft();}doc=replace?history.replace(next):history.commit(next);changed();}
function chooseOwner(owner){const matches=doc.components.map((c,i)=>({c,i})).filter(x=>String(x.c?.id??'')===owner.uid);if(matches.length!==1){status('Written occurrence no longer uniquely selected');return;}
 const {c,i}=matches[0],bodies=c.derived?.geometryExchange?.bodies||[],indices=bodies.map((b,j)=>({b,j})).filter(x=>x.b.id===owner.bodyId&&x.b.geometryRef===owner.geometryRef);if(indices.length!==1){status('Written body no longer matches current source');return;}if($('sourceOccurrence').value!==String(i))resetEvidenceDraft();$('sourceOccurrence').value=String(i);updateSourceBodies();$('sourceBody').value=String(indices[0].j);sourceDetails();$('pickedBody').textContent=`${owner.uid} / ${owner.bodyId} · ${owner.reviewName}`;}
function previewPick(hits,error){previewChoices=hits.map(x=>x.owner);$('previewCandidates').replaceChildren(new Option(hits.length>1?'Choose overlapping body':'No matching edge',''),...previewChoices.map((o,i)=>new Option(`${o.uid} / ${o.bodyId}`,String(i))));$('previewCandidates').disabled=!hits.length;if(error){$('pickedBody').textContent=error;return;}if(hits.length===1){$('previewCandidates').value='0';chooseOwner(previewChoices[0]);}else $('pickedBody').textContent=hits.length?'Multiple bodies near the picked edge; choose explicitly.':'No written edge selected.';}
$('previewCandidates').onchange=()=>{const o=previewChoices[Number($('previewCandidates').value)];if($('previewCandidates').value!==''&&o)chooseOwner(o);};
const resetEvidenceDraft=()=>{for(const id of ['sourceEvidenceLocator','sourceEvidenceNotes','sourceEvidenceField','sourceEvidenceObserved','sourceEvidenceProposed','sourceEvidenceUnit'])$(id).value='';};
$('sourceOccurrence').onchange=()=>{$('sourceBody').value='';resetEvidenceDraft();updateSourceBodies();};$('sourceBody').onchange=sourceDetails;
$('loadBody').onclick=()=>{try{const {c,b}=selectedSource()||{};if(!b)throw Error('Select an unambiguous valid body');const resolution=b.asset.resolution,method=resolution&&['extrusion','sweep'].includes(resolution.method)&&resolution.source?resolution.method:b.asset.kind;
 $('uid').value=String(c.id);$('bodyId').value=b.id;$('kind').value=method;setHint();$('parameters').value=JSON.stringify(method===b.asset.kind?b.asset.parameters:resolution.source);$('placement').value=b.transform.originMm.join(',');$('basis').value=JSON.stringify(b.transform.basis);$('bodyRole').value=b.role;
 editTarget={uid:String(c.id),bodyId:b.id,geometryRef:b.geometryRef,transform:b.transform,role:b.role};$('editState').textContent=`Explicit edit of ${c.id} / ${b.id}; original source geometry reference and placement are recorded on apply.`;status('Loaded body '+c.id+' / '+b.id+' for editing');}catch(e){status(e.message);}};
const evidenceInput=()=>({status:$('sourceEvidenceStatus').value,locator:$('sourceEvidenceLocator').value,notes:$('sourceEvidenceNotes').value,field:$('sourceEvidenceField').value,observed:$('sourceEvidenceObserved').value,proposed:$('sourceEvidenceProposed').value,unit:$('sourceEvidenceUnit').value});
function selectedEvidenceOwner(){const i=$('sourceOccurrence').value,owner=i===''?null:doc.components[Number(i)];if(!owner?.id||uniqueOccurrence(doc,String(owner.id))!==owner)throw Error('Select an unambiguous source occurrence');return owner;}
$('saveEvidence').onclick=()=>{try{const owner=selectedEvidenceOwner();adopt(recordSourceEvidence(doc,String(owner.id),evidenceInput()));status('Recorded explicit source evidence; geometry unchanged');}catch(e){status(e.message);}};
$('attachEvidenceBody').onclick=()=>{try{
 if(pending)return;const owner=selectedEvidenceOwner(),input=evidenceInput(),evidence=normalizeSourceEvidence(input),baseline=doc,bodyId=$('bodyId').value.trim();
 if(!bodyId)throw Error('Enter a unique body ID in the authoring fields');
 if(!['documented','authored'].includes(evidence.status))throw Error('Record missing/conflicting evidence without attaching a body');
 const asset=authoredAsset($('kind').value,JSON.parse($('parameters').value),tessellation());
 const body=makeBody({id:bodyId,role:$('bodyRole').value,transform:{originMm:vec('placement'),basis:JSON.parse($('basis').value)},asset,provenance:'explicit '+evidence.status+' body attachment; '+(evidence.locator||'user-authored')});
 const next=recordSourceEvidence(baseline,String(owner.id),input,body),commit=()=>{if(doc!==baseline)throw Error('Source changed; attachment not applied');adopt(next);status('Attached explicit body to '+owner.id+'; anchors retained, relation unverified');};
 if(body.role==='physical'&&asset.kind==='mesh')begin('Validating attached material…',commit).postMessage({operation:'inspect-material',body,config:materialConfig()});else commit();
 }catch(e){status(e.message);}};
$('newBody').onclick=()=>{resetEdit();$('uid').value='';status('New body');};
for(const [button,id] of [['useLeft','leftBody'],['useRight','rightBody']])$(button).onclick=()=>{const item=selectedSource(),i=item?choices.findIndex(x=>String(x.c.id)===String(item.c.id)&&x.b.id===item.b.id):-1;if(i<0){status('Select a valid physical body');return;}$(id).value=String(i);$(id).closest('details').open=true;status('Selected '+item.c.id+' / '+item.b.id+' as '+(id==='leftBody'?'left':'right')+' operand');};
$('undoGeometry').onclick=()=>{doc=history.undo();changed();status('Geometry edit undone');};$('redoGeometry').onclick=()=>{doc=history.redo();changed();status('Geometry edit redone');};
function vec(id){const s=$(id).value.split(',');if(s.length!==3||s.some(v=>!v.trim()||!Number.isFinite(Number(v))))throw Error('Enter three numeric coordinates');return s.map(Number);}
function begin(message,onResult){
 finish();const worker=new Worker(new URL('./geometry-workbench-worker.js',import.meta.url),{type:'module'});pending=worker;$('convert').disabled=true;$('cancel').disabled=false;status(message);
 worker.onmessage=({data})=>{if(pending!==worker)return;if(data.progress){status(data.progress);return;}finish();if(data.error){status(data.error);return;}try{onResult(data);}catch(e){status(e.message);}};
 worker.onerror=e=>{if(pending!==worker)return;finish();status(e.message||'Worker failed');};
 return worker;
}
$('inputFile').onchange=()=>{try{
 const f=$('inputFile').files[0];if(!f)return;finish();resetResult();updateSourceRows();const nextName=f.name.replace(/\.[^.]+$/,'');
 if(/\.glb$/i.test(f.name)){
  const role=$('glbRole').value,sceneText=$('glbScene').value;
  const importSettings={role,mmPerUnit:$('glbScale').valueAsNumber,...(sceneText!==''?{sceneIndex:$('glbScene').valueAsNumber}:{})};
  begin('Reading GLB triangles…',data=>{sourceName=nextName;for(const el of document.querySelectorAll('[name=roles]'))if(el.value===role)el.checked=true;savePrefs();adopt(data.source,true);status('Loaded '+f.name+' ('+doc.components.length+' mesh occurrences)');}).postMessage({operation:'import-glb',file:f,importSettings});
 }else{begin('Reading source…',data=>{sourceName=nextName;adopt(data.source,true);status('Loaded '+f.name);}).postMessage({operation:'import-source',file:f});}
 }catch(e){status(e.message);}};
$('clear').onclick=()=>{$('inputFile').value='';sourceName='geometry';adopt({components:[]},true);status('Source cleared');};
$('addBody').onclick=()=>{try{
 if(pending)return;
 const uid=$('uid').value.trim();if(!uid)throw Error('Occurrence ID is required');
 const c=uniqueOccurrence(doc,uid),baseline=doc,target=editTarget;
 if(c&&!c.derived?.geometryExchange)throw Error('Existing legacy occurrence has no authoritative geometry; use a new occurrence ID');
 const list=c?.derived?.geometryExchange?.bodies||[],parameters=JSON.parse($('parameters').value),prior=target?list.find(b=>b.id===target.bodyId&&b.geometryRef===target.geometryRef):null,source=prior?.asset.resolution&&['extrusion','sweep'].includes(prior.asset.resolution.method)?prior.asset.resolution.source:null,same=prior&&$('kind').value===(source?prior.asset.resolution.method:prior.asset.kind)&&canonicalJson(parameters)===canonicalJson(source||prior.asset.parameters),asset=same?prior.asset:authoredAsset($('kind').value,parameters,tessellation());
 let id=$('bodyId').value.trim();if(!id){let index=1;while(list.some(b=>b.id==='body-'+index))index++;id='body-'+index;}
 const body=makeBody({id,role:$('bodyRole').value,transform:{originMm:vec('placement'),basis:JSON.parse($('basis').value)},asset,provenance:same?prior.provenance:target?'explicit user edit; previous geometry '+target.geometryRef:'direct user-authored geometry'});
 const previous=list.findIndex(b=>b.id===id),next=upsertGeometryBody(baseline,uid,body,target);
 const commit=()=>{if(doc!==baseline)throw Error('Source changed; edit not applied');adopt(next);status((previous<0?'Added ':'Replaced ')+uid+' / '+body.id);};
 if(body.role==='physical'&&asset.kind==='mesh'&&(!same||prior.role!=='physical')){begin('Validating authored material…',commit).postMessage({operation:'inspect-material',body,config:materialConfig()});}else commit();
 }catch(e){status(e.message);}};
function materialConfig(){return {kernel:$('booleanKernel').value,toleranceMm:$('booleanTolerance').valueAsNumber,maxWork:$('booleanWork').valueAsNumber,tessellation:tessellation()};}
function operand(id){const value=$(id).value;if(value===''||!choices[Number(value)])throw Error('Select a physical operand');const {c,b}=choices[Number(value)];return sourceBody(doc,String(c.id),b.id);}
$('inspectBody').onclick=()=>{try{const {b}=operand('leftBody');if(pending)return;begin('Checking authored boundary…',d=>status('Valid material: '+d.material.volumeMm3+' mm³; '+d.material.shells+' shell(s)')).postMessage({operation:'inspect-material',body:b,config:materialConfig()});}catch(e){status(e.message);}};
$('runBoolean').onclick=()=>{try{
 if(pending)return;const left=operand('leftBody'),right=operand('rightBody'),uid=$('booleanUid').value.trim();
 if(identityKey(String(left.c.id),left.b.id)===identityKey(String(right.c.id),right.b.id))throw Error('Select distinct operands');if(!uid||uniqueOccurrence(doc,uid))throw Error('New unique result occurrence ID required');
 const operator=$('operator').value,role=$('booleanRole').value,retain=$('operandPolicy').value,config=materialConfig(),sourceIds=[left,right].map(({c,b})=>[String(c.id),b.id]),baseline=doc;
 begin('Computing material Boolean…',d=>{const r=d.boolean;if(!r.body){status(r.warning);return;}
  if(doc!==baseline)throw Error('Source changed; Boolean result not applied');adopt(addBooleanResult(baseline,{uid,body:r.body,operands:sourceIds,retain,warning:r.warning}));status('Added '+uid+'; '+r.volumeMm3+' mm³ ('+r.kernel+'); original operands retained'+(r.warning?' — '+r.warning:''));
 }).postMessage({operation:'boolean',left:left.b,right:right.b,operator,settings:{id:'result',role,config,sourceIds}});
 }catch(e){status(e.message);}};
$('convert').onclick=()=>{
 if(pending)return;
 try{
  if(!$('material').value.trim())throw Error('Select material ID');
  const options={profile:$('profile').value,originMm:vec('origin'),roles:roles(),materialId:$('material').valueAsNumber,tessellation:tessellation(),previewLimit:$('previewLimit').valueAsNumber,...($('placementTolerance').value.trim()?{placementToleranceMm:$('placementTolerance').valueAsNumber}:{}),...($('validateMaterial').checked?{materialValidation:materialConfig()}:{})};
  resetResult();begin('Compiling geometry…',data=>{result=data;view.set(data.decoded);$('audit').disabled=false;$('rvm').disabled=$('att').disabled=!data.rvm;
   $('ledger').textContent=JSON.stringify(data.audit,null,2);$('bounds').textContent=data.previewSummary?JSON.stringify(data.previewSummary):'No geometry written.';updateSourceRows();status((data.audit.counts.written||0)+' written; '+(data.audit.complete?'complete':'partial — review ledger'));
  }).postMessage({source:doc,options});
 }catch(e){finish();status(e.message);}
};
function finish(){pending?.terminate();pending=null;$('cancel').disabled=true;$('convert').disabled=false;}
$('cancel').onclick=()=>{finish();resetResult();status('Cancelled');};
for(const id of prefs)$(id).onchange=()=>{if(id==='pickTolerance'){savePrefs();return;}finish();resetResult();updateSourceRows();savePrefs();status('Settings changed; compile again');};
$('validateMaterial').onchange=()=>{finish();resetResult();updateSourceRows();savePrefs();status('Material validation setting changed; compile again');};
for(const el of document.querySelectorAll('[name=roles]'))el.onchange=()=>{finish();resetResult();updateSourceRows();savePrefs();status('Settings changed; compile again');};
function save(name,content,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type}));a.href=url;a.download=sourceName+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('rvm').onclick=()=>save('.rvm',result.rvm,'application/octet-stream');
$('att').onclick=()=>save('.att',result.att,'text/plain');
$('audit').onclick=()=>save('.audit.json',JSON.stringify(result.audit,null,2),'application/json');
$('saveSource').onclick=()=>save('.geometry.json',JSON.stringify(doc),'application/json');
$('zoom').oninput=()=>view.zoom(Number($('zoom').value));$('fit').onclick=()=>{$('zoom').value=1;view.reset();};
