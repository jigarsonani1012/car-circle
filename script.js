(function(){
'use strict';
if(!window.THREE){document.getElementById('loading').textContent='Could not load 3D engine – check your connection.';return;}
THREE.ColorManagement.legacyMode=false;

/* ============================== CONSTANTS ============================== */
const TAU=Math.PI*2;
const R=10;            // ring lane radius
const MOFF=0.42;       // angular offset of merge/exit points from arm axis
const LANE=1.6;        // lane offset from arm centre line
const STOP_Z=14.2;     // queue front car centre (local arm frame)
const Q_SP=2.85;       // queue spacing
const ACC=15;          // launch acceleration
let ARMS=[];
const mod=(a,n)=>((a%n)+n)%n;
const lerp=(a,b,t)=>a+(b-a)*t;
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
let seed=12345;const srand=()=>{seed=(seed*16807)%2147483647;return (seed-1)/2147483646;};
const rnd=(a,b)=>a+Math.random()*(b-a);
function rot(x,z,a){const c=Math.cos(a),s=Math.sin(a);return [x*c-z*s,x*s+z*c];}

/* ============================== PATHS ============================== */
function bez(P,t){const u=1-t;const a=u*u*u,b=3*u*u*t,c=3*u*t*t,d=t*t*t;return [a*P[0][0]+b*P[1][0]+c*P[2][0]+d*P[3][0],a*P[0][1]+b*P[1][1]+c*P[2][1]+d*P[3][1]];}
function makePath(ctrl,tail,alpha){
  const pts=[];for(let i=0;i<=112;i++)pts.push(bez(ctrl,i/112));
  if(tail){const l=pts[pts.length-1];const dx=tail[0]-l[0],dz=tail[1]-l[1];const n=Math.ceil(Math.hypot(dx,dz));for(let i=1;i<=n;i++)pts.push([l[0]+dx*i/n,l[1]+dz*i/n]);}
  const n=pts.length,xs=new Float32Array(n),zs=new Float32Array(n),cum=new Float32Array(n),hx=new Float32Array(n),hz=new Float32Array(n);
  for(let i=0;i<n;i++){const p=rot(pts[i][0],pts[i][1],alpha);xs[i]=p[0];zs[i]=p[1];if(i)cum[i]=cum[i-1]+Math.hypot(xs[i]-xs[i-1],zs[i]-zs[i-1]);}
  for(let i=0;i<n;i++){const a=Math.max(0,i-1),b=Math.min(n-1,i+1);const dx=xs[b]-xs[a],dz=zs[b]-zs[a],l=Math.hypot(dx,dz)||1;hx[i]=dx/l;hz[i]=dz/l;}
  return {xs,zs,cum,hx,hz,n,len:cum[n-1]};
}
function sampleP(p,s,o){
  const n=p.n;
  if(s<=0){o.hx=p.hx[0];o.hz=p.hz[0];o.x=p.xs[0]+o.hx*s;o.z=p.zs[0]+o.hz*s;return o;}
  if(s>=p.len){o.hx=p.hx[n-1];o.hz=p.hz[n-1];o.x=p.xs[n-1]+o.hx*(s-p.len);o.z=p.zs[n-1]+o.hz*(s-p.len);return o;}
  let lo=0,hi=n-1;while(hi-lo>1){const m=(lo+hi)>>1;if(p.cum[m]<=s)lo=m;else hi=m;}
  const t=(s-p.cum[lo])/(p.cum[hi]-p.cum[lo]||1);
  o.x=lerp(p.xs[lo],p.xs[hi],t);o.z=lerp(p.zs[lo],p.zs[hi],t);
  let hx=lerp(p.hx[lo],p.hx[hi],t),hz=lerp(p.hz[lo],p.hz[hi],t);const l=Math.hypot(hx,hz)||1;o.hx=hx/l;o.hz=hz/l;return o;
}
function rebuildArms(numArms){
  ARMS=[];
  for(let i=0;i<numArms;i++){
    const phi=Math.PI/2 - i*(TAU/numArms);
    ARMS.push({phi});
  }
  ARMS.forEach(A=>{
    const al=A.phi-Math.PI/2;A.alpha=al;
    const te=Math.PI/2-MOFF,P3=[R*Math.cos(te),R*Math.sin(te)],h=[Math.sin(te),-Math.cos(te)];
    A.entry=makePath([[LANE,STOP_Z],[LANE,STOP_Z-2.3],[P3[0]-h[0]*2.6,P3[1]-h[1]*2.6],P3],null,al);
    const tx=Math.PI/2+MOFF,Q0=[R*Math.cos(tx),R*Math.sin(tx)],g=[Math.sin(tx),-Math.cos(tx)];
    A.exit=makePath([Q0,[Q0[0]+g[0]*2.6,Q0[1]+g[1]*2.6],[-LANE,STOP_Z-2.3],[-LANE,STOP_Z]],[-LANE,80],al);
    A.mergeT=A.phi-MOFF;A.exitT=A.phi+MOFF;
    A.stop=rot(LANE,STOP_Z,al);A.out=rot(0,1,al);
  });
  armQ.length=0;armCool.length=0;
  for(let i=0;i<numArms;i++){armQ.push([]);armCool.push(rnd(0.3,1.5));}
}
function timeToMerge(len,v,v0){v0=v0||0;const da=(v*v-v0*v0)/(2*ACC);return len>da?(v-v0)/ACC+(len-da)/v:(Math.sqrt(v0*v0+2*ACC*len)-v0)/ACC;}

/* ============================== RENDERER / SCENE ============================== */
function checkIsMobile(){
  return /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)||
    (window.matchMedia&&window.matchMedia('(pointer:coarse)').matches)||
    (window.innerWidth<=820&&window.innerHeight<=1000);
}
let isMobile=checkIsMobile();

const canvas=document.getElementById('c');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,isMobile?1.5:2));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputEncoding=THREE.sRGBEncoding;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=0.82;
const scene=new THREE.Scene();
const SKY=new THREE.Color('#a8dcf7');
scene.background=SKY;
function updateFogDistance(){
  if(!scene||!scene.fog)return;
  if(isMobile){
    scene.fog.near=160;
    scene.fog.far=350;
  }else{
    scene.fog.near=115;
    scene.fog.far=260;
  }
}
scene.fog=new THREE.Fog(SKY,isMobile?160:115,isMobile?350:260);
const camera=new THREE.PerspectiveCamera(40,1,1,360);


const armQ=[],armCool=[];
const hemiL=new THREE.HemisphereLight('#dff1ff','#6d8f55',0.35);
scene.add(hemiL);
const sunL=new THREE.DirectionalLight('#fff1d6',1.9);
sunL.position.set(16,34,12);sunL.castShadow=true;
const smSize=isMobile?1024:2048;
sunL.shadow.mapSize.set(smSize,smSize);
const sc=sunL.shadow.camera;sc.left=-34;sc.right=34;sc.top=34;sc.bottom=-34;sc.near=5;sc.far=90;sunL.shadow.bias=-0.0005;sunL.shadow.normalBias=0.025;
scene.add(sunL);scene.add(sunL.target);

function resize(){const w=window.innerWidth,h=window.innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
window.addEventListener('resize',resize);
function frame(){requestAnimationFrame(frame);renderer.render(scene,camera);}
resize();rebuildArms(4);requestAnimationFrame(frame);
})();