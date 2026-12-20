import {computeMaterialBoolean} from './geometry-material-operations.js';
// Existing JS remains the selected default. Hybrid is an explicit user
// choice; the source operands are never replaced on a failed computation.
export async function computeConfiguredBoolean(left,right,operation,settings){
 const kernel=settings.config?.kernel||'javascript';
 if(!['javascript','hybrid','manifold'].includes(kernel))throw Error('Unknown Boolean kernel');
 if(kernel!=='manifold'){
  try{return {...computeMaterialBoolean(left,right,operation,settings),kernel:'javascript'};}
  catch(e){if(kernel==='javascript')throw e;
   const {computeManifoldBoolean}=await import('./geometry-manifold-boolean.js');
   const r=await computeManifoldBoolean(left,right,operation,settings);
   return {...r,warning:['JS kernel: '+e.message,r.warning].filter(Boolean).join('; '),fallbackFrom:'javascript'};
  }
 }
 const {computeManifoldBoolean}=await import('./geometry-manifold-boolean.js');
 return computeManifoldBoolean(left,right,operation,settings);
}
