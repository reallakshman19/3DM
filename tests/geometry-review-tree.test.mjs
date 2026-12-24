// Readable names, groups and colours change the review tree only; geometry and files without them stay the same.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {FRAME,IDENTITY_BASIS,makeBody,envelope} from '../vendor/geometry-contract/geometry-contract.mjs';
import {compileGeometryRvm} from '../src/geometry-rvm-compiler.js';
import {scanRvmPrimitivePayloads} from '../src/rvm-primitive-payload-decoder.js';
import {bindWrittenGeometry} from '../src/geometry-written-identity.js';

const opts={originMm:[0,0,0],roles:['physical'],profile:'hybrid',materialId:0};
const body=(id,kind,parameters,at=[0,0,0])=>makeBody({id,role:'physical',transform:{originMm:at,basis:IDENTITY_BASIS},asset:{kind,frame:FRAME,parameters},provenance:'test'});
const part=(id,bodies,review,attributes={})=>({id,type:'PART',...(review?{review}:{}),derived:{engineeringAttributes:attributes,geometryExchange:envelope(bodies)}});
/** Independent reader of the chunk tree: names, depth, colour ids, and the text of the two header chunks. */
function tree(buffer){
 const v=new DataView(buffer),rows=[],colors={},head=[];let at=0,depth=0;
 const text=p=>{const n=v.getUint32(p)*4,b=new Uint8Array(buffer,p+4,n),end=b.indexOf(0);return {value:new TextDecoder().decode(b.subarray(0,end<0?n:end)),next:p+4+n};};
 while(at<v.byteLength){
  const tag=[0,4,8,12].map(k=>String.fromCharCode(v.getUint32(at+k))).join(''),next=v.getUint32(at+16),p=at+24;
  if(tag==='HEAD'||tag==='MODL'){let q=p+4;while(q<next){const t=text(q);head.push(t.value);q=t.next;}}
  if(tag==='CNTB'){const t=text(p+4);rows.push({name:t.value,depth:depth++,at:[0,4,8].map(k=>v.getFloat32(t.next+k)),material:v.getUint32(t.next+12),shapes:0});}
  if(tag==='CNTE')depth--;if(tag==='PRIM')rows.at(-1).shapes++;
  if(tag==='COLR')colors[v.getUint32(p+4)]=v.getUint32(p+8).toString(16).padStart(8,'0');
  at=next;
 }
 assert.equal(depth,0);return {rows,colors,head};
}
const pipe=body('body','cylinder',{radius:50,length:1000},[500,0,2000]),plate=body('body','box',{lengths:[300,200,20]},[0,0,10]);
const seat=body('Cloth','box',{lengths:[500,500,80]},[0,0,440]),legs=body('Wood','box',{lengths:[450,450,400]},[0,0,200]);
const doc={components:[
 part('p1',[pipe],{name:'Pipe 1',groups:['Piping','P-101'],color:'#B6BCC4'},{BORE:100,X:1,Y:2,Z:3,COLOR:'red'}),
 part('p2',[pipe],{name:'Pipe 1',groups:['Piping','P-101'],color:'#b6bcc4'}),
 part('s1',[plate],{name:'Plate\n A ',groups:['Supports','P-101']}),
 part('c1',[seat,legs],{name:'Chair',groups:['Furniture'],color:'#806040',bodyColors:{Cloth:'#4a6078'}},{MAKER:"O'Neil"}),
 part('old',[plate]),
]};
const file={program:'2.5D Editor',user:'',project:'Hall 3',name:'Hall 3'},r=compileGeometryRvm(doc,{...opts,file}),t=tree(r.rvm);
assert.equal(r.audit.complete,true);assert.equal(r.audit.counts.written,6);

// Names are readable and used once; groups follow the path; the untouched part keeps its hashed name.
assert.deepEqual(t.rows.map(x=>'  '.repeat(x.depth)+x.name.replace(/^G_[0-9a-f]{32}$/,'G_#')+' '+x.shapes),[
 'Hall 3 0','  G_# 1','  Piping 0','    P-101 0','      Pipe 1 1','      Pipe 1 (2) 1','  Supports 0','    P-101 (2) 0','      Plate A 1','  Furniture 0','    Chair 0','      Chair · Cloth 1','      Chair · Wood 1']);
const names=t.rows.map(x=>x.name);assert.equal(new Set(names).size,names.length);
assert.deepEqual(t.head.filter(x=>!/^\d{4}-/.test(x)),['2.5D Editor','','Codex','UTF-8','Hall 3','Hall 3']);

// One colour id for each colour; attributes called X, Y, Z or COLOR do not move or paint a part.
const row=name=>t.rows.find(x=>x.name===name),color=name=>t.colors[row(name).material];
assert.equal(row('Pipe 1').material,row('Pipe 1 (2)').material);assert.equal(color('Pipe 1'),'b6bcc400');assert.equal(color('Chair · Cloth'),'4a607800');assert.equal(color('Chair · Wood'),'80604000');
assert.deepEqual(row('Pipe 1').at,[500,0,2000]);assert.equal(row('Plate A').material,0);

// The attribute file has the same tree and names; a part of several bodies has its attributes once.
const att=r.att.split('\r\n');assert.deepEqual(att.filter(l=>/^\s*NEW /.test(l)).map(l=>l.trim().slice(4)),names);
assert.equal(att.filter(l=>l.includes("MAKER := 'O''Neil'")).length,1);assert.equal(att.filter(l=>/^\s*END$/.test(l)).length,names.length);

// The same shapes as without a review tree, each bound to its source.
const plain=compileGeometryRvm({components:doc.components.map(({review,...c})=>c)},opts),shapes=x=>scanRvmPrimitivePayloads(x.rvm).map(p=>JSON.stringify([p.code,p.matrix,p.payload])).sort();
assert.deepEqual(shapes(r),shapes(plain));
assert.deepEqual(bindWrittenGeometry(r.rvm,scanRvmPrimitivePayloads(r.rvm),r.audit.ledger).map(p=>p.owner.uid).sort(),['c1','c1','old','p1','p2','s1']);

// Files without a review tree are byte for byte as before this feature; only the date in HEAD differs.
const bytes=x=>{const b=new Uint8Array(x.rvm.slice(0)),v=new DataView(b.buffer),end=v.getUint32(16);return b.subarray(end);};
assert.equal(createHash('sha256').update(bytes(plain)).update(plain.att).digest('hex'),'3477d07345d6744319edf1716b862f7f4552d90a018be577822ad0fc30ae37cd');
assert.throws(()=>compileGeometryRvm({components:[part('x',[plate],{name:'A',color:'red'})]},opts),/Review colour/);
console.log(JSON.stringify({parts:6,groups:5,result:'PASS'}));
