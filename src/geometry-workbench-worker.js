import {compileGeometryRvm,geometryDocument} from './geometry-rvm-compiler.js';
import {scanRvmPrimitivePayloads} from './rvm-primitive-payload-decoder.js';
self.onmessage=({data})=>{
 try {
  const source=typeof data.source==='string'?geometryDocument(data.source):data.source;
  const result=compileGeometryRvm(source,data.options);
  const decoded=result.rvm?scanRvmPrimitivePayloads(result.rvm).map(p=>({code:p.code,matrix:p.matrix,bbox:p.bbox,payload:p.payload,facets:p.facets})): [];
  if(decoded.length!==(result.audit.counts.written||0))throw Error('Readback primitive count disagrees with completeness ledger');
  self.postMessage({...result,decoded},result.rvm?[result.rvm]:[]);
 }catch(e){self.postMessage({error:e.message});}
};
