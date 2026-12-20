// Evidence is an explicit user assertion with a locator, not independent
// verification and not permission to infer a physical dimension from nominal
// size. Keep legacy records and any rejected geometry with the occurrence.
import {envelope,validateBody,SCHEMA,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
import {uniqueOccurrence} from './geometry-workbench-model.js';
const clean=s=>typeof s==='string'?s.trim():'';
export function normalizeSourceEvidence(input){
 const status=input?.status,locator=clean(input?.locator),notes=clean(input?.notes);
 if(!['missing','contradictory','documented','authored'].includes(status)||!notes)throw Error('Select evidence status and enter the actual missing/conflicting dimension or supplied geometry description');
 if(status==='documented'&&!locator)throw Error('Enter a source document/record locator for documented geometry evidence');
 const field=clean(input?.field),observed=clean(input?.observed),proposed=clean(input?.proposed),unit=clean(input?.unit);
 let dimension;
 if(field||observed||proposed||unit){
  if(!field||!locator)throw Error('Structured evidence needs the source field and locator');
  if(!observed&&!proposed)throw Error('Enter observed source value or a documented proposed value');
  if(proposed&&(!unit||!['documented','authored'].includes(status)||!Number.isFinite(Number(proposed))))throw Error('A proposed dimension needs a finite value, explicit unit and documented/authored evidence');
  dimension={field,observed:observed||null,proposed:proposed?Number(proposed):null,unit:unit||null};
 }
 return {status,locator,notes,...(dimension?{dimension}:{}),authority:'explicit user assertion; not independently verified'};
}
export function recordSourceEvidence(doc,uid,input,body=null){
 const c=uniqueOccurrence(doc,uid);if(!c)throw Error('Select an existing unambiguous source occurrence');
 const evidence=normalizeSourceEvidence(input),derived=c.derived||{},old=derived.geometryExchange,history=derived.geometrySourceEvidence;
 if(history!=null&&!Array.isArray(history))throw Error('Existing source evidence has unsupported representation; original record retained');
 let next={...derived,geometrySourceEvidence:[...(history||[]),evidence]};
 if(body){
  if(!['documented','authored'].includes(evidence.status))throw Error('Missing/conflicting evidence cannot establish a physical body; save the discrepancy without attaching geometry');
  const checked=validateBody(body);
  if(old?.schema===SCHEMA&&old.frame===FRAME&&Array.isArray(old.bodies)&&old.bodies.length)throw Error('Existing bodies must be picked and edited explicitly; source evidence can be recorded separately');
  // Never replace the source occurrence or claim an engineering port relation.
  const prior=old?{geometryExchangeBeforeAttachment:old}:{};
  next={...next,...prior,geometryExchange:{...envelope([checked],'Explicit source-body attachment; original source records retained; body-to-engineering-anchor relationship not independently verified'),...(old?.rejectedBodies?{rejectedBodies:old.rejectedBodies}:{})},geometrySourceEvidence:[...(history||[]),{...evidence,bodyId:checked.id,geometryRef:checked.geometryRef}]};
 }
 return {...doc,components:doc.components.map(x=>x===c?{...c,derived:next}:x)};
}
