// Bind decoded PRIM records to the actual containing CNTB names in the bytes.
// Never assume the audit array and the binary primitive order are identical.
export function bindWrittenGeometry(buffer,decoded,ledger){
 const view=buffer instanceof ArrayBuffer?new DataView(buffer):new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength);
 const written=ledger.filter(r=>r.status==='written'),expected=new Map(written.map(r=>[r.reviewName,r])),stack=[],groups=new Map(),used=new Set();let offset=0,ended=false;
 if(expected.size!==written.length)throw Error('Ambiguous written review name');
 while(offset+24<=view.byteLength){
  const tag=String.fromCharCode(...[0,4,8,12].map(k=>view.getUint32(offset+k,false))),next=view.getUint32(offset+16,false);
  if(next<=offset||next>view.byteLength)throw Error('Invalid RVM chunk boundary');
  if(tag==='CNTB'){
   if(next<offset+32)throw Error('Incomplete CNTB name');const n=view.getUint32(offset+28,false)*4,start=offset+32;
   if(!n||start+n+16>next)throw Error('Invalid CNTB name extent');
   const bytes=new Uint8Array(view.buffer,view.byteOffset+start,n),zero=bytes.indexOf(0);if(zero<0)throw Error('Unterminated CNTB name');
   stack.push(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,zero)));
  }else if(tag==='CNTE'){if(!stack.length)throw Error('RVM group underflow');stack.pop();}
  else if(tag==='PRIM'){
   const name=stack.at(-1),row=expected.get(name);if(!row||used.has(name))throw Error('Unaccounted or duplicated RVM primitive owner');used.add(name);groups.set(offset,{uid:row.uid,bodyId:row.bodyId,geometryRef:row.geometryRef,reviewName:name});
  }else if(tag==='END:'){if(stack.length||next!==view.byteLength)throw Error('Unbalanced or trailing RVM chunks');ended=true;break;}
  offset=next;
 }
 if(!ended||used.size!==expected.size||decoded.length!==groups.size)throw Error('RVM written identity count disagrees with source ledger');
 return decoded.map(p=>{const owner=groups.get(p.offset);if(!owner)throw Error('Decoded primitive lacks actual binary owner');return {...p,owner};});
}
