import assert from 'node:assert/strict';
import {FRAME,IDENTITY_BASIS as basis,makeBody} from '../vendor/geometry-contract/geometry-contract.mjs';
import {computeMaterialBoolean} from '../src/geometry-material-operations.js';
import {tessellateAsset} from '../src/geometry-solid-kernel.js';
import {solidMeshBoolean} from '../vendor/solid-boolean/solid-mesh-boolean.js';
const config={toleranceMm:.0001,maxWork:2000000,tessellation:{radialSegments:48,longitudinalSegments:48}};
const make=(id,kind,parameters,originMm=[0,0,0],b=basis)=>makeBody({id,role:'physical',asset:{kind,frame:FRAME,parameters},transform:{originMm,basis:b},provenance:'explicit analytical check'});
const outer=make('outer','box',{lengths:[200,200,200]}),vOuter=8e6;
const r=15,L=70,theta=Math.PI/6,rot={x:[Math.cos(theta),0,-Math.sin(theta)],y:[0,1,0],z:[Math.sin(theta),0,Math.cos(theta)]};
const inner=[
 [make('cylinder','cylinder',{radius:r,length:L}),Math.PI*r*r*L],
 [make('oblique-cylinder','cylinder',{radius:r,length:L},[20,-10,15],rot),Math.PI*r*r*L],
 [make('sphere','sphere',{diameter:50},[-20,10,10]),4*Math.PI*25**3/3],
 [make('frustum','snout',{radiusBottom:25,radiusTop:10,height:60,offsetX:10,offsetY:-4}),Math.PI*60*(25**2+25*10+10**2)/3],
 [make('box','box',{lengths:[25,35,60]},[10,12,14],rot),25*35*60],
 [make('pyramid','pyramid',{bottom:[40,30],top:[20,15],offset:[8,5],height:60}),60/3*(40*30+20*15+Math.sqrt(40*30*20*15))],
 [make('elbow','elbow',{bendRadius:45,tubeRadius:8,sweepAngleRad:Math.PI/2},[-10,0,0]),Math.PI*8**2*45*Math.PI/2],
 [make('reverse','cylinder',{radius:10,length:55},[10,10,10]),Math.PI*10**2*55]
];
const props={id:'result',role:'physical',config,sourceIds:[['left','a'],['right','b']]},rows=[];
for(const [i,[b,v]] of inner.entries())for(const [op,expected] of Object.entries({union:vOuter,intersection:v,difference:i===7?0:vOuter-v})){
 const left=i===7?b:outer,right=i===7?outer:b,result=computeMaterialBoolean(left,right,op,props);
 const error=Math.abs(result.volumeMm3-expected)/Math.max(1,expected);
 assert.ok(error<=.01,b.id+' '+op+' '+error);rows.push({id:b.id,op,expected,observed:result.volumeMm3,error,work:result.work});
}
function tri(b){const m=tessellateAsset(b.asset,config.tessellation),t=b.transform,pts=[];for(let i=0;i<m.positionsMm.length;i+=3){const [x,y,z]=m.positionsMm.slice(i,i+3);pts.push(t.originMm.map((v,k)=>(v+t.basis.x[k]*x+t.basis.y[k]*y+t.basis.z[k]*z)/1000));}const rows=[];for(let i=0;i<m.indices.length;i+=3)rows.push({points:m.indices.slice(i,i+3).map(j=>pts[j])});return rows;}
const opt={tolerance:config.toleranceMm/1000,maxWork:config.maxWork,measureBoundary:true},A=tri(outer),controls=[];
for(const [label,body] of [
 ['exact touching',make('touch','box',{lengths:[20,20,20]},[90,0,0])],
 ['overlap',make('overlap','box',{lengths:[20,20,20]},[95,0,0])],
 ['outside',make('outside','box',{lengths:[20,20,20]},[150,0,0])],
 ['same surface',outer],
 ['near-touch',make('near','box',{lengths:[20,20,20]},[90-config.toleranceMm/2,0,0])],
]){
 const result=solidMeshBoolean(A,tri(body),'difference',opt);
 assert.ok(!result.basis?.includes('strict disjoint-boundary containment'),label);
 controls.push({label,complete:result.complete,warning:result.warning||null,basis:result.basis||null});
}
const b=tri(inner[0][0]),cavity=solidMeshBoolean(A,b,'difference',opt);assert.equal(cavity.complete,true);assert.ok(cavity.enclosedCavityAreaM2>0&&cavity.exteriorAccessibleAreaM2>0);assert.equal(solidMeshBoolean(b,A,'difference',opt).volumeM3,0);
let timings=[];
if(process.env.GEO_BASELINE_MODULE){const {solidMeshBoolean:baseline}=await import(new URL(process.env.GEO_BASELINE_MODULE,'file:').href);const cases=inner.slice(0,3).map(([b])=>tri(b));for(let i=0;i<30;i++){const B=cases[i%3],operation=['union','intersection','difference'][Math.floor(i/3)%3];let old,next,oldMs,newMs;for(const fn of i%2?[[solidMeshBoolean,'new'],[baseline,'old']]:[[baseline,'old'],[solidMeshBoolean,'new']]){const t=performance.now(),r=fn[0](A,B,operation,opt),ms=performance.now()-t;if(fn[1]==='old'){old=r;oldMs=ms;}else{next=r;newMs=ms;}}assert.equal(next.complete,true);if(old.complete)assert.ok(Math.abs(old.volumeM3-next.volumeM3)<Math.max(1e-12,next.volumeM3*1e-6));timings.push({i,operation,oldMs,newMs,oldComplete:old.complete,oldWarning:old.warning||null,delta:1-newMs/oldMs});}}
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
console.log(JSON.stringify({result:'PASS',rows,controls,critical:5,general:2,maxError:Math.max(...rows.map(r=>r.error)),timings,baselineUnresolved:timings.filter(t=>!t.oldComplete).length,medianSpeedup:timings.some(t=>t.oldComplete)?1-median(timings.filter(t=>t.oldComplete).map(t=>t.newMs))/median(timings.filter(t=>t.oldComplete).map(t=>t.oldMs)):null}));
