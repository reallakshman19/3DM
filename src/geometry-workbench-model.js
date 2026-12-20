import {envelope,validateBody,SCHEMA,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
// Immutable source transactions; the large asset arrays are shared between
// revisions. Imports replace the document, edits do not rebuild source topology.
export function createGeometryHistory(initial={components:[]}){
 let present=initial,undo=[],redo=[];
 return {get current(){return present;},get canUndo(){return !!undo.length;},get canRedo(){return !!redo.length;},replace(doc){present=doc;undo=[];redo=[];return present;},commit(doc){if(doc!==present){undo.push(present);present=doc;redo=[];}return present;},undo(){if(undo.length){redo.push(present);present=undo.pop();}return present;},redo(){if(redo.length){undo.push(present);present=redo.pop();}return present;}};
}
export const identityKey=(uid,bodyId)=>JSON.stringify([uid,bodyId]);
export function uniqueOccurrence(doc,uid){const matches=doc.components.filter(c=>String(c?.id??'')===uid);if(matches.length>1)throw Error('Ambiguous occurrence ID; choose a new unique occurrence');return matches[0]||null;}
export function sourceBody(doc,uid,id){const c=uniqueOccurrence(doc,uid),v=c?.derived?.geometryExchange;if(v?.schema!==SCHEMA||v.frame!==FRAME)throw Error('Source occurrence has no valid geometry contract');const matches=v.bodies?.filter(b=>b?.id===id)||[];if(matches.length!==1)throw Error('Body ID absent or ambiguous');return {c,b:validateBody(matches[0])};}
function editedRecord(c,bodies,entry){const derived=c.derived||{},v=derived.geometryExchange,log=derived.geometryWorkbenchEdits;if(log!=null&&!Array.isArray(log))throw Error('Existing geometry edit log has an unsupported representation; retain source and author a new occurrence');return {...c,derived:{...derived,geometryExchange:envelope(bodies,v?.warning),geometryWorkbenchEdits:[...(log||[]),entry]}};}
function before(b){return {bodyId:b.id,geometryRef:b.geometryRef,role:b.role,transform:b.transform,provenance:b.provenance};}
export function upsertGeometryBody(doc,uid,body,expected=null){
 if(typeof uid!=='string'||!uid.trim())throw Error('Occurrence ID required');const checked=validateBody(body),c=uniqueOccurrence(doc,uid);
 if(!c){if(expected)throw Error('Selected edit no longer targets this occurrence');return {...doc,components:[...doc.components,{id:uid,type:'GENERIC-AUTHORED',derived:{geometryExchange:envelope([checked]),geometryWorkbenchEdits:[{operation:'add',bodyId:checked.id}]}}]};}
 const v=c.derived?.geometryExchange;if(v?.schema!==SCHEMA||v.frame!==FRAME||!Array.isArray(v.bodies))throw Error('Legacy occurrence has no valid explicit geometry; use a new UID or the source attachment workflow');
 const matches=v.bodies.filter(b=>b?.id===checked.id);if(matches.length>1)throw Error('Ambiguous body ID retained in source');
 if(matches.length===1){const b=validateBody(matches[0]);if(!expected||expected.uid!==uid||expected.bodyId!==b.id||expected.geometryRef!==b.geometryRef||JSON.stringify(expected.transform)!==JSON.stringify(b.transform)||expected.role!==b.role)throw Error('Load the selected existing body before explicitly replacing it');
  return {...doc,components:doc.components.map(o=>o===c?editedRecord(c,v.bodies.map(x=>x===matches[0]?checked:x),{operation:'replace',before:before(b),after:before(checked)}):o)};
 }
 if(expected)throw Error('Selected body edit no longer matches this ID; choose New body first');
 return {...doc,components:doc.components.map(o=>o===c?editedRecord(c,[...v.bodies,checked],{operation:'add',bodyId:checked.id}):o)};
}
export function addBooleanResult(doc,{uid,body,operands,retain,warning}){
 if(!uid?.trim()||uniqueOccurrence(doc,uid))throw Error('Result requires a new unique occurrence ID');if(operands.length!==2||identityKey(...operands[0])===identityKey(...operands[1]))throw Error('Two distinct operands required');const checked=validateBody(body);
 const selected=operands.map(([u,id])=>sourceBody(doc,u,id));if(selected.some(x=>x.b.role!=='physical'))throw Error('Operands must remain physical');
 const list=retain==='reference'?doc.components.map(c=>{const found=selected.filter(x=>x.c===c);if(!found.length)return c;const byId=new Set(found.map(x=>x.b.id));return editedRecord(c,c.derived.geometryExchange.bodies.map(b=>byId.has(b.id)?{...b,role:'reference'}:b),{operation:'retain Boolean operands as reference',before:found.map(x=>before(x.b)),resultUid:uid});}):doc.components;
 return {...doc,components:[...list,{id:uid,type:'GENERIC-BOOLEAN',derived:{geometryExchange:envelope([checked],warning||undefined),geometryWorkbenchEdits:[{operation:'Boolean result',operands}]}}]};
}
