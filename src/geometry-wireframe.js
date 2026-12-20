// Wireframes from decoded primitive parameters, uses binary transform directly.
const world=(m,p)=>[0,1,2].map(k=>1000*(m[k]*p[0]+m[3+k]*p[1]+m[6+k]*p[2]+m[9+k]));
const ring=(r,z,ox=0,oy=0)=>Array.from({length:24},(_,i)=>[ox+r*Math.cos(2*Math.PI*i/24),oy+r*Math.sin(2*Math.PI*i/24),z]);
const rect=(x,y,z,ox=0,oy=0)=>[[-x/2,-y/2,z],[x/2,-y/2,z],[x/2,y/2,z],[-x/2,y/2,z]].map(p=>[p[0]+ox,p[1]+oy,p[2]]);
function localEdges(p){
 const q=p.payload,lines=[],closed=ring=>{for(let i=0;i<ring.length;i++)lines.push([ring[i],ring[(i+1)%ring.length]]);};
 const connect=(a,b)=>{for(let i=0;i<a.length;i++)lines.push([a[i],b[i]]);};
 if(p.code===11){for(const poly of p.facets||[])for(const contour of poly)closed(contour.vertices);return lines;}
 let a,b;
 if(p.code===8){a=ring(q[0],-q[1]/2);b=ring(q[0],q[1]/2);}
 else if(p.code===2){a=rect(q[0],q[1],-q[2]/2);b=rect(q[0],q[1],q[2]/2);}
 else if(p.code===7){a=ring(q[0],-q[2]/2);b=ring(q[1],q[2]/2,q[3],q[4]);}
 else if(p.code===1){a=rect(q[0],q[1],-q[6]/2,-q[4]/2,-q[5]/2);b=rect(q[2],q[3],q[6]/2,q[4]/2,q[5]/2);}
 else if(p.code===9){const r=q[0]/2;for(const plane of [0,1,2])closed(ring(r,0).map(v=>plane===0?v:plane===1?[v[0],0,v[1]]:[0,v[0],v[1]]));return lines;}
 if(a&&b){closed(a);closed(b);connect(a,b);}return lines;
}
export function decodedSegments(decoded){
 return decoded.flatMap(p=>localEdges(p).map(line=>line.map(v=>world(p.matrix,v))));
}
export function makeWireframe(canvas){
 let segments=[],center=[0,0,0],span=1,yaw=.65,pitch=.5,zoom=1,drag=null;
 const draw=()=>{
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;canvas.width=w*devicePixelRatio;canvas.height=h*devicePixelRatio;
  const ctx=canvas.getContext('2d');ctx.scale(devicePixelRatio,devicePixelRatio);ctx.fillStyle='#0c1319';ctx.fillRect(0,0,w,h);ctx.strokeStyle='#63c6c0';ctx.lineWidth=.75;
  const scale=.83*Math.min(w,h)*zoom/span,project=v=>{const [x,y,z]=v.map((n,i)=>n-center[i]),xr=x*Math.cos(yaw)-y*Math.sin(yaw),yr=x*Math.sin(yaw)+y*Math.cos(yaw);return [w/2+xr*scale,h/2-(z*Math.cos(pitch)-yr*Math.sin(pitch))*scale];};
  ctx.beginPath();for(const line of segments){const a=project(line[0]),b=project(line[1]);ctx.moveTo(...a);ctx.lineTo(...b);}ctx.stroke();
 };
 canvas.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});
 canvas.addEventListener('pointermove',e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.01;pitch+=(e.clientY-drag[1])*.01;drag=[e.clientX,e.clientY];draw();});
 canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);new ResizeObserver(draw).observe(canvas);
 return {set(decoded){segments=decodedSegments(decoded);const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(const line of segments)for(const v of line)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}center=segments.length?lo.map((v,k)=>(v+hi[k])/2):[0,0,0];span=segments.length?Math.max(1,...hi.map((v,k)=>v-lo[k])):1;draw();},zoom(v){zoom=v;draw();},reset(){yaw=.65;pitch=.5;zoom=1;draw();}};
}
