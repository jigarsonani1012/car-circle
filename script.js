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

// themes definition
const THEMES = [
  {
    index: 0,
    id: 'suburb',
    name: 'Greenwood Park',
    icon: '🌱',
    arms: 4,
    sky: '#a8dcf7',
    skyTop: '#7cc4ff',
    skyHor: '#ffffff',
    skyBot: '#5d7e4a',
    fog: '#a8dcf7',
    sunColor: '#fff1d6',
    sunIntensity: 1.9,
    sunPos: [16, 34, 12],
    hemiSky: '#dff1ff',
    hemiGround: '#6d8f55',
    hemiIntensity: 0.35,
    groundColor: '#86c95f',
    groundColArr: ['#7bbf55','#93d46a','#80c45a','#9bd972','#71b24d'],
    asphaltColor: '#5d6470',
    curbW: '#f2f2ee',
    curbG: '#c9c4b8',
    curbCenterR: '#e5484d',
    curbCenterW: '#f5f5f2',
    walkColor: '#dcd6c8',
    bodyBg: '#a8dcf7',
    badgeBg: 'rgba(43,127,34,0.7)',
    nightLights: false
  },
  {
    index: 1,
    id: 'canyon',
    name: 'Canyon Pass',
    icon: '🏜️',
    arms: 3,
    sky: '#f29358',
    skyTop: '#e06b3a',
    skyHor: '#fbd09e',
    skyBot: '#783b20',
    fog: '#e88950',
    sunColor: '#ff9e3b',
    sunIntensity: 2.2,
    sunPos: [30, 18, 16],
    hemiSky: '#ffd5ad',
    hemiGround: '#6a361c',
    hemiIntensity: 0.45,
    groundColor: '#dca467',
    groundColArr: ['#d19554','#e4ad72','#c98a47','#eab980','#bf7e3a'],
    asphaltColor: '#6a5e54',
    curbW: '#e8d4b8',
    curbG: '#bfa384',
    curbCenterR: '#bf5e2a',
    curbCenterW: '#e8d4b8',
    walkColor: '#d2ab82',
    bodyBg: '#f29358',
    badgeBg: 'rgba(194,98,8,0.7)',
    nightLights: false
  },
  {
    index: 2,
    id: 'winter',
    name: 'Frost Peak',
    icon: '❄️',
    arms: 5,
    sky: '#bfdcf5',
    skyTop: '#94c2eb',
    skyHor: '#ffffff',
    skyBot: '#7192ad',
    fog: '#cbe2f7',
    sunColor: '#fff5ea',
    sunIntensity: 1.75,
    sunPos: [18, 28, 14],
    hemiSky: '#eaf4ff',
    hemiGround: '#6f8ba0',
    hemiIntensity: 0.42,
    groundColor: '#eef5fb',
    groundColArr: ['#e4eff8','#f5f9fd','#d9e8f5','#edf5fc','#cfdfed'],
    asphaltColor: '#4f5661',
    curbW: '#ffffff',
    curbG: '#c6d6e6',
    curbCenterR: '#4a8ec9',
    curbCenterW: '#f5f9fc',
    walkColor: '#dce8f2',
    bodyBg: '#bfdcf5',
    badgeBg: 'rgba(26,94,171,0.7)',
    nightLights: false
  },
  {
    index: 3,
    id: 'cyber',
    name: 'Neon Metropolis',
    icon: '🌃',
    arms: 4,
    sky: '#0e1220',
    skyTop: '#181d36',
    skyHor: '#352952',
    skyBot: '#0b0d18',
    fog: '#111526',
    sunColor: '#6aa5ff',
    sunIntensity: 1.0,
    sunPos: [-18, 28, -12],
    hemiSky: '#543b80',
    hemiGround: '#141c2c',
    hemiIntensity: 0.6,
    groundColor: '#1a1e29',
    groundColArr: ['#161922','#1f2432','#191d27','#252b3b','#131620'],
    asphaltColor: '#242936',
    curbW: '#00f0ff',
    curbG: '#ff0077',
    curbCenterR: '#ff0077',
    curbCenterW: '#00f0ff',
    walkColor: '#1c2230',
    bodyBg: '#0e1220',
    badgeBg: 'rgba(60,25,100,0.75)',
    nightLights: true
  }
];
function getThemeForLevel(n){
  if(n<=0)return THEMES[0];
  const idx=Math.floor((n-1)/7)%THEMES.length;
  return THEMES[idx];
}

const hemiL=new THREE.HemisphereLight('#dff1ff','#6d8f55',0.35);
scene.add(hemiL);
const sunL=new THREE.DirectionalLight('#fff1d6',1.9);
sunL.position.set(16,34,12);sunL.castShadow=true;
const smSize=isMobile?1024:2048;
sunL.shadow.mapSize.set(smSize,smSize);
const sc=sunL.shadow.camera;sc.left=-34;sc.right=34;sc.top=34;sc.bottom=-34;sc.near=5;sc.far=90;sunL.shadow.bias=-0.0005;sunL.shadow.normalBias=0.025;
scene.add(sunL);scene.add(sunL.target);

function updateSky(th){
  SKY.set(th.sky);
  scene.background=SKY;
  if(scene.fog){
    scene.fog.color.set(th.fog);
    updateFogDistance();
  }
  document.body.style.backgroundColor=th.bodyBg;
  sunL.color.set(th.sunColor);
  sunL.intensity=th.sunIntensity;
  sunL.position.set(th.sunPos[0],th.sunPos[1],th.sunPos[2]);
  hemiL.color.set(th.hemiSky);
  hemiL.groundColor.set(th.hemiGround);
  hemiL.intensity=th.hemiIntensity;

  try{
    const es=new THREE.Scene();const g=new THREE.SphereGeometry(50,24,12);const cols=[];
    const top=new THREE.Color(th.skyTop),hor=new THREE.Color(th.skyHor),bot=new THREE.Color(th.skyBot);
    const pos=g.attributes.position;
    for(let i=0;i<pos.count;i++){
      const y=pos.getY(i)/50;
      const c=y>0?hor.clone().lerp(top,Math.pow(y,.6)):hor.clone().lerp(bot,Math.min(1,-y*3));
      cols.push(c.r,c.g,c.b);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
    es.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.BackSide})));
    const sunM=new THREE.Mesh(new THREE.SphereGeometry(6,10,6),new THREE.MeshBasicMaterial({color:new THREE.Color(8,7.5,6.5)}));
    sunM.position.set(th.sunPos[0],th.sunPos[1],th.sunPos[2]);
    es.add(sunM);
    const pm=new THREE.PMREMGenerator(renderer);
    if(scene.environment)scene.environment.dispose();
    scene.environment=pm.fromScene(es,0.04).texture;
    pm.dispose();g.dispose();
  }catch(e){}
}

/* ============================== TEXTURES ============================== */
function ctex(w,h,draw,rx,ry){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=renderer.capabilities.getMaxAnisotropy();t.repeat.set(rx||1,ry||1);return t;}
function noise(g,w,h,n,cols,smin,smax){for(let i=0;i<n;i++){g.fillStyle=cols[(Math.random()*cols.length)|0];const s=smin+Math.random()*(smax-smin);g.fillRect(Math.random()*w,Math.random()*h,s,s);}}
const texAsphalt=()=>ctex(256,256,(g,w,h)=>{g.fillStyle='#5d6470';g.fillRect(0,0,w,h);noise(g,w,h,5000,['#555c67','#666d79','#4f5560','#6c7380','#5a616c'],1,2.5);g.globalAlpha=.12;noise(g,w,h,40,['#454b55','#737a86'],6,18);g.globalAlpha=1;});
const texGrass=ctex(256,256,(g,w,h)=>{g.fillStyle='#86c95f';g.fillRect(0,0,w,h);g.globalAlpha=.5;noise(g,w,h,3500,['#7bbf55','#93d46a','#80c45a','#9bd972','#71b24d'],1,3);g.globalAlpha=.18;noise(g,w,h,60,['#6aa848','#a3dc7c'],10,30);g.globalAlpha=1;},40,40);
const texWalk=ctex(128,128,(g,w,h)=>{g.fillStyle='#dcd6c8';g.fillRect(0,0,w,h);noise(g,w,h,1500,['#d4cebf','#e4dfd3','#cfc8b8'],1,2);g.strokeStyle='#bfb8a8';g.lineWidth=2;for(let i=0;i<=w;i+=32){g.beginPath();g.moveTo(i,0);g.lineTo(i,h);g.stroke();g.beginPath();g.moveTo(0,i);g.lineTo(w,i);g.stroke();}});
const texBlob=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');const gr=g.createRadialGradient(32,32,4,32,32,32);gr.addColorStop(0,'rgba(0,0,0,.75)');gr.addColorStop(.6,'rgba(0,0,0,.35)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);})();
const texWindows=ctex(128,128,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);for(let y=10;y<h;y+=32)for(let x=10;x<w;x+=32){g.fillStyle='#8aa4bd';g.fillRect(x,y,14,18);g.fillStyle='#bcd3e8';g.fillRect(x,y,14,7);g.fillStyle='#e9e4da';g.fillRect(x-2,y+18,18,3);}});

/* ============================== MATERIALS & TEXTURES ============================== */
const M=(o)=>new THREE.MeshStandardMaterial(o);
const matPaint=M({color:'#f4f4f0',roughness:.7});
const matYellowPaint=M({color:'#ffd23f',roughness:.7});
const matDark=M({color:'#3a4048',roughness:.6,metalness:.4});
const matTrunk=M({color:'#8a5a3b',roughness:.9});
const matLeaf=M({color:'#ffffff',roughness:.85,flatShading:true});

const themeTextures={};
function getThemeTextures(th){
  if(themeTextures[th.id])return themeTextures[th.id];
  const tGround=ctex(256,256,(g,w,h)=>{
    g.fillStyle=th.groundColor;g.fillRect(0,0,w,h);
    g.globalAlpha=.45;noise(g,w,h,3500,th.groundColArr,1,3);
    g.globalAlpha=.18;noise(g,w,h,60,th.groundColArr,10,30);
    if(th.id==='cyber'){
      g.globalAlpha=.25;g.strokeStyle='#00f0ff';g.lineWidth=1;
      for(let x=0;x<=w;x+=32){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();}
      for(let y=0;y<=h;y+=32){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}
    }
    g.globalAlpha=1;
  },40,40);

  const tAsphalt=ctex(256,256,(g,w,h)=>{
    g.fillStyle=th.asphaltColor;g.fillRect(0,0,w,h);
    noise(g,w,h,4500,['#444a55','#5b6370','#3c414b','#666e7c'],1,2.5);
    g.globalAlpha=.12;noise(g,w,h,40,['#2a2e36','#737a86'],6,18);g.globalAlpha=1;
  },6,6);

  const tWalk=ctex(128,128,(g,w,h)=>{
    g.fillStyle=th.walkColor;g.fillRect(0,0,w,h);
    noise(g,w,h,1200,['#cfc8b8','#dfd9cc','#c0b8a6'],1,2);
    g.strokeStyle='rgba(0,0,0,0.15)';g.lineWidth=2;
    for(let i=0;i<=w;i+=32){g.beginPath();g.moveTo(i,0);g.lineTo(i,h);g.stroke();g.beginPath();g.moveTo(0,i);g.lineTo(w,i);g.stroke();}
  });

  return themeTextures[th.id]={tGround,tAsphalt,tWalk};
}

function onRoad(x,z,m){
  m=m||0;
  if(Math.hypot(x,z)<R+5.2+m)return true;
  for(let i=0;i<ARMS.length;i++){
    const A=ARMS[i];
    const proj=x*A.out[0]+z*A.out[1];
    if(proj>R-2){
      const lat=Math.abs(-x*A.out[1]+z*A.out[0]);
      if(lat<5.2+m)return true;
    }
  }
  return false;
}
function disposeHierarchy(obj){
  if(!obj)return;
  if(obj.geometry)obj.geometry.dispose();
  if(obj.children){
    for(let i=0;i<obj.children.length;i++)disposeHierarchy(obj.children[i]);
  }
}

/* ============================== WORLD BUILD ============================== */
const world=new THREE.Group();scene.add(world);
world.userData={drops:null,dropPh:null,water:null,cyberRings:null,cyberBeacon:null,runeLight:null,snowIM:null,snowPh:null};
function flat(geo,mat,x,y,z,ry,recv){const m=new THREE.Mesh(geo,mat);m.rotation.x=-Math.PI/2;if(ry)m.rotation.z=ry;m.position.set(x,y,z);m.receiveShadow=recv!==false;return m;}
function ringArc(r0,r1,a,b,y,mat,seg){const g=new THREE.RingGeometry(r0,r1,seg||Math.max(8,Math.ceil((b-a)*40)),1,-b,b-a);const m=new THREE.Mesh(g,mat);m.rotation.x=-Math.PI/2;m.position.y=y;m.receiveShadow=true;return m;}
const tmpO=new THREE.Object3D();

function buildWorld(themeIndex){
  const th=THEMES[themeIndex]||THEMES[0];
  while(world.children.length>0){const c=world.children[0];world.remove(c);disposeHierarchy(c);}
  world.userData={drops:null,dropPh:null,water:null,cyberRings:null,cyberBeacon:null,runeLight:null,snowIM:null,snowPh:null};

  rebuildArms(th.arms);
  updateSky(th);
  const tex=getThemeTextures(th);

  const matGround=M({map:tex.tGround,roughness:1});
  const matRingAsphalt=M({map:tex.tAsphalt,roughness:.93,metalness:th.id==='cyber'?.2:0});
  const matAsphalt=M({map:tex.tAsphalt,roughness:.93});
  const matWalk=M({map:tex.tWalk,roughness:.95});
  const curMatPaint=th.id==='cyber'?M({color:'#00f0ff',roughness:.4,emissive:'#00f0ff',emissiveIntensity:.9}):matPaint;
  const matCurbW=M({color:th.curbW,roughness:.8,emissive:th.id==='cyber'?th.curbW:'#000',emissiveIntensity:th.id==='cyber'?.6:0});
  const matCurbG=M({color:th.curbG,roughness:.85,emissive:th.id==='cyber'?th.curbG:'#000',emissiveIntensity:th.id==='cyber'?.6:0});

  // ground
  world.add(flat(new THREE.PlaneGeometry(320,320),matGround,0,0,0));
  // ring asphalt
  world.add(ringArc(R-2.05,R+2.3,0,TAU,0.02,matRingAsphalt,160));
  // ring inner edge line
  world.add(ringArc(R-1.82,R-1.68,0,TAU,0.035,curMatPaint,160));

  // ring outer edge lines (broken at entrances)
  const OPEN=0.36;const N=ARMS.length;
  ARMS.forEach((A,i)=>{const a=A.phi+OPEN,b=ARMS[(i+N-1)%N].phi;let bb=b-OPEN;let aa=a;while(bb<aa)bb+=TAU;world.add(ringArc(R+1.68,R+1.82,aa,bb,0.035,curMatPaint));});

  // dashed give-way arcs at entrances
  const dashG=new THREE.PlaneGeometry(0.5,0.14);
  const dashes=[];ARMS.forEach(A=>{for(let t=-OPEN+0.04;t<OPEN-0.02;t+=0.075){dashes.push({x:(R+1.75)*Math.cos(A.phi+t),z:(R+1.75)*Math.sin(A.phi+t),r:-(A.phi+t)+Math.PI/2});}});
  {const im=new THREE.InstancedMesh(dashG,curMatPaint,dashes.length);dashes.forEach((d,i)=>{tmpO.position.set(d.x,0.036,d.z);tmpO.rotation.set(-Math.PI/2,0,d.r);tmpO.updateMatrix();im.setMatrixAt(i,tmpO.matrix);});im.receiveShadow=true;world.add(im);}

  // outer sidewalk ring (with openings)
  ARMS.forEach((A,i)=>{const op=0.27;let a=A.phi+op,b=ARMS[(i+N-1)%N].phi-op;while(b<a)b+=TAU;world.add(ringArc(R+2.3,R+4.4,a,b,0.15,matWalk));
    const n=Math.ceil((b-a)*(R+2.3)/0.9);const im=new THREE.InstancedMesh(new THREE.BoxGeometry(0.88,0.18,0.22),matCurbG,n);
    for(let k=0;k<n;k++){const t=a+(k+.5)*(b-a)/n;tmpO.position.set((R+2.35)*Math.cos(t),0.09,(R+2.35)*Math.sin(t));tmpO.rotation.set(0,-t+Math.PI/2,0);tmpO.updateMatrix();im.setMatrixAt(k,tmpO.matrix);}im.receiveShadow=true;im.castShadow=true;world.add(im);
  });

  // centre island base
  const IR=R-2.05;
  const isl=new THREE.Mesh(new THREE.CylinderGeometry(IR-0.1,IR-0.1,0.3,72),[matGround,matGround,matGround]);isl.position.y=0.15;isl.receiveShadow=true;world.add(isl);
  const nCurbs=Math.round(TAU*IR/0.8);const imIslandCurb=new THREE.InstancedMesh(new THREE.BoxGeometry(0.78,0.34,0.3),M({color:'#ffffff',roughness:.75}),nCurbs);
  const cr=new THREE.Color(th.curbCenterR),cw=new THREE.Color(th.curbCenterW);
  for(let k=0;k<nCurbs;k++){const t=k/nCurbs*TAU;tmpO.position.set(IR*Math.cos(t),0.17,IR*Math.sin(t));tmpO.rotation.set(0,-t+Math.PI/2,0);tmpO.updateMatrix();imIslandCurb.setMatrixAt(k,tmpO.matrix);imIslandCurb.setColorAt(k,k%2?cr:cw);}imIslandCurb.castShadow=true;imIslandCurb.receiveShadow=true;world.add(imIslandCurb);

  // ===================== CENTERPIECES =====================
  if(th.id==='suburb'){
    const prof=[[0,0.3],[2.7,0.3],[2.9,0.35],[2.95,0.85],[2.75,0.9],[2.6,0.55],[0,0.55]].map(p=>new THREE.Vector2(p[0],p[1]));
    const basin=new THREE.Mesh(new THREE.LatheGeometry(prof,48),M({color:'#e9e3d6',roughness:.6}));basin.castShadow=true;basin.receiveShadow=true;world.add(basin);
    const water=new THREE.Mesh(new THREE.CircleGeometry(2.62,48),M({color:'#4fb8ee',roughness:.08,metalness:.1,transparent:true,opacity:.92}));water.rotation.x=-Math.PI/2;water.position.y=0.74;world.add(water);
    const colP=[[0,0.5],[0.45,0.5],[0.35,0.8],[0.3,1.6],[0.35,1.75],[1.1,1.8],[1.15,1.95],[0.9,2.0],[0.2,2.0],[0.15,2.4],[0,2.45]].map(p=>new THREE.Vector2(p[0],p[1]));
    const col=new THREE.Mesh(new THREE.LatheGeometry(colP,32),M({color:'#f1ece1',roughness:.55}));col.castShadow=true;col.receiveShadow=true;world.add(col);
    const w2=new THREE.Mesh(new THREE.CircleGeometry(0.98,32),water.material);w2.rotation.x=-Math.PI/2;w2.position.y=1.97;world.add(w2);
    world.userData.water=[water,w2];

    const fl=[];for(let k=0;k<70;k++){const t=srand()*TAU,r=4.1+srand()*2.8;fl.push([r*Math.cos(t),r*Math.sin(t)]);}
    const fim=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22,0),M({color:'#fff',roughness:.7,flatShading:true}),fl.length);const fc=['#ff6fb5','#ffd23f','#ff5a5a','#ffffff','#b07cff'].map(c=>new THREE.Color(c));
    fl.forEach((p,k)=>{tmpO.position.set(p[0],0.4,p[1]);tmpO.rotation.set(srand(),srand(),0);tmpO.scale.setScalar(.7+srand()*.6);tmpO.updateMatrix();fim.setMatrixAt(k,tmpO.matrix);fim.setColorAt(k,fc[k%fc.length]);});fim.castShadow=true;world.add(fim);
    const hedge=[];for(let k=0;k<24;k++){const t=k/24*TAU+0.13;hedge.push([3.5*Math.cos(t),3.5*Math.sin(t)]);}
    const him=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55,1),M({color:'#4f9e3b',roughness:.9,flatShading:true}),hedge.length);
    hedge.forEach((p,k)=>{tmpO.position.set(p[0],0.55,p[1]);tmpO.rotation.set(0,k,0);tmpO.scale.set(1,.75,1);tmpO.updateMatrix();him.setMatrixAt(k,tmpO.matrix);});him.castShadow=true;him.receiveShadow=true;world.add(him);

    const DROPS=isMobile?55:90;const dropIM=new THREE.InstancedMesh(new THREE.SphereGeometry(0.07,6,4),M({color:'#bfe9ff',roughness:.1,transparent:true,opacity:.85}),DROPS);world.add(dropIM);
    const dropPh=[];for(let i=0;i<DROPS;i++)dropPh.push([Math.random(),Math.random()*TAU,0.8+Math.random()*0.4]);
    world.userData.drops=dropIM;world.userData.dropPh=dropPh;
  }
  else if(th.id==='canyon'){
    const matDais=M({color:'#ba6d39',roughness:.85});
    const dais1=new THREE.Mesh(new THREE.CylinderGeometry(IR-0.4,IR-0.2,0.3,32),matDais);dais1.position.y=0.3;dais1.castShadow=true;dais1.receiveShadow=true;world.add(dais1);
    const dais2=new THREE.Mesh(new THREE.CylinderGeometry(4.4,4.8,0.3,24),matDais);dais2.position.y=0.6;dais2.castShadow=true;dais2.receiveShadow=true;world.add(dais2);
    const matOb=M({color:'#9e5426',roughness:.75});
    const plinth=new THREE.Mesh(new THREE.BoxGeometry(2.4,1.0,2.4),matOb);plinth.position.y=1.2;plinth.castShadow=true;world.add(plinth);
    const obShaft=new THREE.Mesh(new THREE.CylinderGeometry(0.7,1.2,4.8,4),matOb);obShaft.rotation.y=Math.PI/4;obShaft.position.y=4.1;obShaft.castShadow=true;world.add(obShaft);
    const obCap=new THREE.Mesh(new THREE.ConeGeometry(1.05,1.4,4),M({color:'#ffb84d',roughness:.4,metalness:.3}));obCap.rotation.y=Math.PI/4;obCap.position.y=7.2;obCap.castShadow=true;world.add(obCap);
    const runeM=new THREE.Mesh(new THREE.BoxGeometry(0.12,3.6,0.12),M({color:'#ff941a',emissive:'#ff8800',emissiveIntensity:1.2}));runeM.position.set(0,4.2,0);world.add(runeM);world.userData.runeLight=runeM;
    for(let k=0;k<4;k++){
      const ang=k*Math.PI/2 + Math.PI/4;
      const st=new THREE.Mesh(new THREE.BoxGeometry(0.65,1.8,0.35),matOb);
      st.position.set(3.2*Math.cos(ang),1.5,3.2*Math.sin(ang));st.rotation.y=-ang;st.castShadow=true;st.receiveShadow=true;world.add(st);
    }
    const rGeo=new THREE.DodecahedronGeometry(1,0);const matRock=M({color:'#c27842',roughness:.9,flatShading:true});
    for(let k=0;k<12;k++){
      const t=srand()*TAU,r=2.8+srand()*4.2;
      const rock=new THREE.Mesh(rGeo,matRock);rock.position.set(r*Math.cos(t),0.4+srand()*0.3,r*Math.sin(t));rock.scale.set(0.4+srand()*0.4,0.3+srand()*0.3,0.4+srand()*0.4);rock.rotation.set(srand(),srand(),srand());rock.castShadow=true;world.add(rock);
    }
  }
  else if(th.id==='cyber'){
    const matTech=M({color:'#141926',roughness:.3,metalness:.7});
    const platform=new THREE.Mesh(new THREE.CylinderGeometry(IR-0.2,IR,0.3,8),matTech);platform.position.y=0.3;platform.castShadow=true;world.add(platform);
    const rim=new THREE.Mesh(new THREE.TorusGeometry(IR-0.1,0.08,6,36),M({color:'#00f0ff',emissive:'#00f0ff',emissiveIntensity:1.2}));rim.rotation.x=Math.PI/2;rim.position.y=0.45;world.add(rim);
    const matSpire=M({color:'#1b2234',roughness:.2,metalness:.85});
    const spire=new THREE.Mesh(new THREE.CylinderGeometry(0.25,1.2,5.6,6),matSpire);spire.position.y=3.5;spire.castShadow=true;world.add(spire);
    const neonV1=new THREE.Mesh(new THREE.BoxGeometry(0.1,4.6,1.15),M({color:'#00f0ff',emissive:'#00f0ff',emissiveIntensity:1.5}));neonV1.position.y=3.5;world.add(neonV1);
    const neonV2=new THREE.Mesh(new THREE.BoxGeometry(1.15,4.6,0.1),M({color:'#ff0077',emissive:'#ff0077',emissiveIntensity:1.5}));neonV2.position.y=3.5;world.add(neonV2);
    const beacon=new THREE.Mesh(new THREE.SphereGeometry(0.42,16,12),M({color:'#00f0ff',emissive:'#00f0ff',emissiveIntensity:1.8}));beacon.position.y=6.8;world.add(beacon);
    world.userData.cyberBeacon=beacon;
    const r1=new THREE.Mesh(new THREE.TorusGeometry(2.1,0.09,8,36),M({color:'#00f0ff',emissive:'#00f0ff',emissiveIntensity:1.5}));r1.rotation.x=Math.PI/2;r1.position.y=3.0;world.add(r1);
    const r2=new THREE.Mesh(new THREE.TorusGeometry(1.5,0.08,8,36),M({color:'#ff0077',emissive:'#ff0077',emissiveIntensity:1.5}));r2.rotation.x=Math.PI/2.3;r2.position.y=4.8;world.add(r2);
    world.userData.cyberRings=[r1,r2];
  }
  else if(th.id==='winter'){
    const matStone=M({color:'#d6dbe0',roughness:.85});
    const matWood=M({color:'#593d2e',roughness:.9});
    const matSnow=M({color:'#ffffff',roughness:.95});
    const baseTower=new THREE.Mesh(new THREE.BoxGeometry(3.6,0.6,3.6),matStone);baseTower.position.y=0.45;baseTower.castShadow=true;world.add(baseTower);
    const bodyTower=new THREE.Mesh(new THREE.BoxGeometry(3.0,3.6,3.0),matStone);bodyTower.position.y=2.5;bodyTower.castShadow=true;world.add(bodyTower);
    const clockFaceG=new THREE.CircleGeometry(0.75,24);const matClock=M({color:'#fffdf0',emissive:'#ffe8a8',emissiveIntensity:.6,roughness:.3});
    const matHand=M({color:'#222',roughness:.5});
    [[0,0,1.52,0],[0,0,-1.52,Math.PI],[1.52,0,0,Math.PI/2],[-1.52,0,0,-Math.PI/2]].forEach(pos=>{
      const f=new THREE.Mesh(clockFaceG,matClock);f.position.set(pos[0],3.2,pos[2]);f.rotation.y=pos[3];world.add(f);
      const h1=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.32,0.02),matHand);h1.position.set(pos[0],3.28,pos[2]);h1.rotation.y=pos[3];h1.rotation.z=0.7;world.add(h1);
      const h2=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.42,0.02),matHand);h2.position.set(pos[0],3.32,pos[2]);h2.rotation.y=pos[3];h2.rotation.z=-0.4;world.add(h2);
    });
    const roof=new THREE.Mesh(new THREE.ConeGeometry(2.3,1.8,4),matWood);roof.rotation.y=Math.PI/4;roof.position.y=5.2;roof.castShadow=true;world.add(roof);
    const snowCap=new THREE.Mesh(new THREE.ConeGeometry(2.35,0.7,4),matSnow);snowCap.rotation.y=Math.PI/4;snowCap.position.y=5.8;snowCap.castShadow=true;world.add(snowCap);
    const lant=new THREE.Mesh(new THREE.SphereGeometry(0.22,8,6),M({color:'#ffe49e',emissive:'#ffb833',emissiveIntensity:1.8}));lant.position.y=6.3;world.add(lant);
    for(let k=0;k<14;k++){
      const t=k/14*TAU,r=3.8+srand()*2.8;
      const mound=new THREE.Mesh(new THREE.SphereGeometry(0.65+srand()*0.4,8,6),matSnow);mound.scale.set(1.4,0.5,1.4);mound.position.set(r*Math.cos(t),0.3,r*Math.sin(t));mound.castShadow=true;world.add(mound);
    }
  }

  // ===================== ARMS & ROADS =====================
  ARMS.forEach((A,i)=>{
    const g=new THREE.Group();g.rotation.y=-A.alpha;world.add(g);
    const L=90;const road=flat(new THREE.PlaneGeometry(7,L),matAsphalt,0,0.022,R+1.2+L/2);g.add(road);
    [-3.05,3.05].forEach(x=>g.add(flat(new THREE.PlaneGeometry(0.14,L),curMatPaint,x,0.034,R+3.6+L/2)));
    const dl=[];for(let z=21;z<R+L;z+=3)dl.push(z);
    const im=new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14,1.6),curMatPaint,dl.length);dl.forEach((z,k)=>{tmpO.position.set(0,0.034,z);tmpO.rotation.set(-Math.PI/2,0,0);tmpO.updateMatrix();im.setMatrixAt(k,tmpO.matrix);});im.receiveShadow=true;g.add(im);
    const teeth=new THREE.Shape();teeth.moveTo(-0.22,0);teeth.lineTo(0.22,0);teeth.lineTo(0,0.55);teeth.closePath();
    const tg=new THREE.ShapeGeometry(teeth);const tim=new THREE.InstancedMesh(tg,curMatPaint,5);for(let k=0;k<5;k++){tmpO.position.set(0.75+k*0.55,0.035,12.75);tmpO.rotation.set(-Math.PI/2,0,0);tmpO.updateMatrix();tim.setMatrixAt(k,tmpO.matrix);}g.add(tim);
    const zim=new THREE.InstancedMesh(new THREE.PlaneGeometry(0.45,2.4),curMatPaint,8);for(let k=0;k<8;k++){tmpO.position.set(-2.62+k*0.75,0.035,19.4);tmpO.rotation.set(-Math.PI/2,0,0);tmpO.updateMatrix();zim.setMatrixAt(k,tmpO.matrix);}zim.receiveShadow=true;g.add(zim);
    const sh=new THREE.Shape();sh.moveTo(0,12.9);sh.quadraticCurveTo(0.55,14.5,0.5,17.2);sh.quadraticCurveTo(0,17.9,-0.5,17.2);sh.quadraticCurveTo(-0.55,14.5,0,12.9);
    const sg=new THREE.ExtrudeGeometry(sh,{depth:0.2,bevelEnabled:true,bevelThickness:.04,bevelSize:.05,bevelSegments:2,curveSegments:10});sg.rotateX(Math.PI/2);sg.translate(0,0.22,0);
    const sm=new THREE.Mesh(sg,[M({color:th.id==='desert'?'#c27842':th.id==='winter'?'#ffffff':th.id==='cyber'?'#111622':'#7cc155',roughness:1}),matCurbW]);sm.castShadow=true;sm.receiveShadow=true;g.add(sm);
    const sign=new THREE.Group();const post=new THREE.Mesh(new THREE.CylinderGeometry(.05,.05,1.6,8),matDark);post.position.y=.8;sign.add(post);
    const disc=new THREE.Mesh(new THREE.CylinderGeometry(.32,.32,.05,20),M({color:th.id==='cyber'?'#00f0ff':'#2f7fe0',roughness:.5,emissive:th.id==='cyber'?'#00f0ff':'#000',emissiveIntensity:th.id==='cyber'?.6:0}));disc.rotation.x=Math.PI/2;disc.position.y=1.65;sign.add(disc);
    const ring2=new THREE.Mesh(new THREE.TorusGeometry(.18,.04,6,16,Math.PI*1.5),matPaint);ring2.position.set(0,1.65,.03);sign.add(ring2);
    sign.position.set(0,0.2,16.6);sign.traverse(m=>{if(m.isMesh)m.castShadow=true;});g.add(sign);
    [-1,1].forEach(sd=>{const w=flat(new THREE.PlaneGeometry(2.2,L),matWalk,sd*4.4,0.152,13.4+L/2);g.add(w);
      const cb=new THREE.Mesh(new THREE.BoxGeometry(0.22,0.18,L),matCurbG);cb.position.set(sd*3.4,0.09,13.4+L/2);cb.castShadow=true;cb.receiveShadow=true;g.add(cb);});
  });

  // ===================== SCENERY (TREES, CACTI, BUILDINGS) =====================
  const treeSpots=[],bldSpots=[];
  seed=777;
  for(let cx=-60;cx<=60;cx+=10)for(let cz=-60;cz<=60;cz+=10){
    const x=cx+5,z=cz+5,r=Math.hypot(x,z);
    if(r<R+6||onRoad(x,z,3.5))continue;
    if(r>23&&z<12&&srand()<0.8){bldSpots.push([x+srand()*1.5-.75,z+srand()*1.5-.75]);continue;}
    const n=1+Math.floor(srand()*3);for(let k=0;k<n;k++){const tx=x+srand()*8-4,tz=z+srand()*8-4;if(Math.hypot(tx,tz)<R+5.5||onRoad(tx,tz,1.2))continue;treeSpots.push([tx,tz,0.8+srand()*0.7]);}
  }
  for(let k=0;k<N;k++){
    const t=ARMS[k].phi - (TAU/N)/2;
    [R+6.4,R+8.2].forEach((r,j)=>{const tt=t+(j?0.18:-0.14);if(!onRoad(r*Math.cos(tt),r*Math.sin(tt),1.2))treeSpots.push([r*Math.cos(tt),r*Math.sin(tt),0.9+srand()*.5]);});
  }

  if(th.id==='suburb'){
    const n=treeSpots.length;const trunk=new THREE.InstancedMesh(new THREE.CylinderGeometry(.13,.2,1.2,7).translate(0,.6,0),matTrunk,n);
    const leaf1=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.15,0),matLeaf,n);const leaf2=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.8,0),matLeaf,n);
    const lc=['#4caf3c','#5cbf45','#3f9c35','#6cc94e','#55b04a'].map(c=>new THREE.Color(c));const lc2=lc.map(c=>c.clone().offsetHSL(0,0,.06));
    treeSpots.forEach((t,i)=>{const s=t[2];tmpO.position.set(t[0],0,t[1]);tmpO.rotation.set(0,srand()*6,0);tmpO.scale.setScalar(s);tmpO.updateMatrix();trunk.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0],1.7*s,t[1]);tmpO.rotation.set(srand(),srand()*6,srand());tmpO.updateMatrix();leaf1.setMatrixAt(i,tmpO.matrix);leaf1.setColorAt(i,lc[i%5]);
      tmpO.position.set(t[0]+.25*s,2.55*s,t[1]-.15*s);tmpO.updateMatrix();leaf2.setMatrixAt(i,tmpO.matrix);leaf2.setColorAt(i,lc2[(i+2)%5]);});
    [trunk,leaf1,leaf2].forEach(m=>{m.castShadow=true;m.receiveShadow=true;world.add(m);});
  }
  else if(th.id==='canyon'){
    const n=treeSpots.length;const matCactus=M({color:'#4a7c39',roughness:.85,flatShading:true});
    const stemGeo=new THREE.CylinderGeometry(.25,.28,3.2,8).translate(0,1.6,0);const imStem=new THREE.InstancedMesh(stemGeo,matCactus,n);
    const armGeo=new THREE.CylinderGeometry(.18,.18,1.3,7).translate(0,0.65,0);const imArm=new THREE.InstancedMesh(armGeo,matCactus,n);
    treeSpots.forEach((t,i)=>{
      const s=t[2];tmpO.position.set(t[0],0,t[1]);tmpO.rotation.set(0,srand()*6,0);tmpO.scale.setScalar(s);tmpO.updateMatrix();imStem.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0]+0.4*s,1.6*s,t[1]);tmpO.rotation.set(0,0,-0.2);tmpO.updateMatrix();imArm.setMatrixAt(i,tmpO.matrix);
    });
    [imStem,imArm].forEach(m=>{m.castShadow=true;m.receiveShadow=true;world.add(m);});
  }
  else if(th.id==='cyber'){
    const n=treeSpots.length;const matPillar=M({color:'#141926',roughness:.3,metalness:.8});
    const pGeo=new THREE.CylinderGeometry(.22,.28,3.6,6).translate(0,1.8,0);const imP=new THREE.InstancedMesh(pGeo,matPillar,n);
    const topGeo=new THREE.BoxGeometry(.45,.45,.45);const matNeon=M({color:'#00f0ff',emissive:'#00f0ff',emissiveIntensity:1.8});
    const imNeon=new THREE.InstancedMesh(topGeo,matNeon,n);
    treeSpots.forEach((t,i)=>{
      const s=t[2];tmpO.position.set(t[0],0,t[1]);tmpO.rotation.set(0,srand()*6,0);tmpO.scale.setScalar(s);tmpO.updateMatrix();imP.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0],3.8*s,t[1]);tmpO.rotation.set(0.4,0.4,0);tmpO.scale.setScalar(s*0.9);tmpO.updateMatrix();imNeon.setMatrixAt(i,tmpO.matrix);
    });
    [imP,imNeon].forEach(m=>{m.castShadow=true;m.receiveShadow=true;world.add(m);});
  }
  else if(th.id==='winter'){
    const n=treeSpots.length;const matPineTrunk=M({color:'#593d2e',roughness:.9});
    const imTrunk=new THREE.InstancedMesh(new THREE.CylinderGeometry(.12,.18,1.4,7).translate(0,.7,0),matPineTrunk,n);
    const matPine=M({color:'#2b5736',roughness:.85,flatShading:true});const matPineSnow=M({color:'#ffffff',roughness:.9,flatShading:true});
    const imC1=new THREE.InstancedMesh(new THREE.ConeGeometry(1.3,1.8,7),matPine,n);
    const imC2=new THREE.InstancedMesh(new THREE.ConeGeometry(1.0,1.5,7),matPine,n);
    const imSnow=new THREE.InstancedMesh(new THREE.ConeGeometry(0.75,1.2,7),matPineSnow,n);
    treeSpots.forEach((t,i)=>{
      const s=t[2];tmpO.position.set(t[0],0,t[1]);tmpO.rotation.set(0,srand()*6,0);tmpO.scale.setScalar(s);tmpO.updateMatrix();imTrunk.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0],1.8*s,t[1]);tmpO.updateMatrix();imC1.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0],2.8*s,t[1]);tmpO.updateMatrix();imC2.setMatrixAt(i,tmpO.matrix);
      tmpO.position.set(t[0],3.7*s,t[1]);tmpO.updateMatrix();imSnow.setMatrixAt(i,tmpO.matrix);
    });
    [imTrunk,imC1,imC2,imSnow].forEach(m=>{m.castShadow=true;m.receiveShadow=true;world.add(m);});
  }

  const wallColors=th.id==='cyber'?['#0c101d','#151c2e','#111726','#182138']:th.id==='canyon'?['#c27842','#b8683a','#df9668','#a85526']:th.id==='winter'?['#d6dbe0','#c2c9d1','#b5bcc4','#e4e9f0']:['#ffe1b8','#cfe6ff','#ffd0d0','#e0f2d0','#fff3c4','#e7d9ff','#ffffff'];
  bldSpots.forEach((b,i)=>{
    const w=5+srand()*2.5,d=5+srand()*2.5,h=3.5+srand()*(Math.hypot(b[0],b[1])>35?9:5);
    const t=texWindows.clone();t.needsUpdate=true;t.repeat.set(Math.round(w/1.6),Math.round(h/1.6));
    const mat=M({color:wallColors[i%wallColors.length],map:t,roughness:th.id==='cyber'?.4:.85,metalness:th.id==='cyber'?.5:0});
    const roofColor=th.id==='winter'?'#ffffff':th.id==='cyber'?'#0a0d18':'#8d96a1';
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),[mat,mat,M({color:roofColor,roughness:.9}),mat,mat,mat]);m.position.set(b[0],h/2,b[1]);m.castShadow=true;m.receiveShadow=true;world.add(m);
    const cap=new THREE.Mesh(new THREE.BoxGeometry(w+.3,.35,d+.3),M({color:roofColor,roughness:.8}));cap.position.set(b[0],h+.17,b[1]);cap.castShadow=true;cap.receiveShadow=true;world.add(cap);
    if(th.id==='cyber'){
      const neonSign=new THREE.Mesh(new THREE.BoxGeometry(w*0.6,0.5,0.1),M({color:i%2?'#00f0ff':'#ff0077',emissive:i%2?'#00f0ff':'#ff0077',emissiveIntensity:1.5}));
      neonSign.position.set(b[0],h+0.6,b[1]+d/2+0.05);world.add(neonSign);
    }
  });

  for(let k=0;k<N;k++){
    const tMid=ARMS[k].phi - (TAU/N)/2;
    [-0.35,0.35].forEach(o=>{
      const t=tMid+o;const r=R+3.9;const g=new THREE.Group();
      const p=new THREE.Mesh(new THREE.CylinderGeometry(.07,.1,3.6,8),matDark);p.position.y=1.8;g.add(p);
      const arm=new THREE.Mesh(new THREE.BoxGeometry(1,.08,.08),matDark);arm.position.set(-.45,3.55,0);g.add(arm);
      const headColor=th.id==='cyber'?'#00f0ff':th.id==='winter'?'#ffe294':'#fff8d8';
      const head=new THREE.Mesh(new THREE.BoxGeometry(.45,.14,.25),M({color:headColor,emissive:headColor,emissiveIntensity:th.id==='cyber'?1.6:.6}));head.position.set(-.85,3.48,0);g.add(head);
      g.position.set(r*Math.cos(t),0.15,r*Math.sin(t));g.rotation.y=-t;g.traverse(m=>{if(m.isMesh)m.castShadow=true;});world.add(g);
    });
  }

  if(th.id==='winter'){
    const SNOW_COUNT=isMobile?180:360;
    const snowGeo=new THREE.SphereGeometry(0.11,8,6);
    const snowMat=M({color:'#ffffff',roughness:.3,metalness:0,emissive:'#d2e8ff',emissiveIntensity:.4});
    const sim=new THREE.InstancedMesh(snowGeo,snowMat,SNOW_COUNT);
    const sph=[];
    for(let i=0;i<SNOW_COUNT;i++){
      sph.push({
        x0:rnd(-30,30),
        z0:rnd(-22,34),
        y0:rnd(1,25),
        vy:rnd(1.6,3.4),
        swaySpd:rnd(1.0,2.0),
        swayAmp:rnd(0.5,1.3),
        rotSpd:rnd(0.5,1.5),
        ph:rnd(0,TAU),
        s:rnd(0.5,1.15)
      });
    }
    world.add(sim);world.userData.snowIM=sim;world.userData.snowPh=sph;
  }
}

/* ============================== CARS ============================== */
const CAR_COLORS=['#ff4d4d','#3fa9f5','#ffd23f','#44d17a','#ff8a3d','#a66cff','#ff6fb5','#f4f4f4','#2f4a66','#35c7c0'];
const TYPES={
  sedan:{L:2.3,W:1.16,body:[[-1,.2],[1,.2],[1,.47],[.93,.59],[.32,.64],[-.6,.66],[-.97,.6],[-1,.47]],cab:[[-.66,.62],[.3,.62],[.02,.97],[-.54,.97]],wx:.64},
  hatch:{L:2.0,W:1.1,body:[[-1,.2],[1,.2],[1,.47],[.9,.59],[.3,.64],[-.92,.66],[-1,.58]],cab:[[-.93,.62],[.28,.62],[-.02,.99],[-.88,.99]],wx:.62},
  van:{L:2.55,W:1.2,body:[[-1,.22],[1,.22],[1,.52],[.86,.66],[-1,.66]],cab:[[-.97,.63],[.62,.63],[.4,1.2],[-.97,1.2]],wx:.68},
  sports:{L:2.3,W:1.22,body:[[-1,.18],[1,.18],[1,.36],[.9,.45],[.2,.52],[-.85,.56],[-1,.5]],cab:[[-.55,.5],[.25,.5],[-.06,.8],[-.45,.8]],wx:.66},
  taxi:{L:2.3,W:1.16,body:null,cab:null,wx:.64,base:'sedan'},
  bus:{L:4.3,W:1.32,wx:.72}
};
TYPES.taxi.body=TYPES.sedan.body;TYPES.taxi.cab=TYPES.sedan.cab;
const geoC={};
function ext(points,sx,depth,bev){const s=new THREE.Shape();points.forEach((p,i)=>i?s.lineTo(p[0]*sx,p[1]):s.moveTo(p[0]*sx,p[1]));s.closePath();const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelThickness:bev,bevelSize:bev,bevelSegments:2,curveSegments:3});g.translate(0,0,-depth/2);g.computeVertexNormals();return g;}
function typeGeo(name){
  if(geoC[name])return geoC[name];const T=TYPES[name];const sx=T.L/2;const G={};
  if(name==='bus'){G.body=ext([[-1,.26],[1,.26],[1,1.5],[-1,1.5]],sx-.06,T.W-.14,.07);G.glass=new THREE.BoxGeometry(T.L-.25,.42,T.W+.02);G.roof=new THREE.BoxGeometry(T.L-.4,.1,T.W-.3);}
  else{G.body=ext(T.body,sx-.05,T.W-.12,.06);G.cab=ext(T.cab,sx-.05,T.W-.3,.05);const c=T.cab;const y=c[2][1];G.roof=ext([[c[3][0]-.02,y-.03],[c[2][0]+.02,y-.03],[c[2][0]-.01,y+.04],[c[3][0]+.01,y+.04]],sx-.05,T.W-.26,.04);}
  return geoC[name]=G;
}
const wheelG=new THREE.CylinderGeometry(.25,.25,.2,16).rotateX(Math.PI/2);
const hubG=new THREE.CylinderGeometry(.13,.13,.215,10).rotateX(Math.PI/2);
const lightG=new THREE.BoxGeometry(.05,.1,.22);const blinkG=new THREE.BoxGeometry(.08,.07,.07);
const matTire=M({color:'#22252a',roughness:.85});const matHub=M({color:'#cfd5dc',roughness:.3,metalness:.8});
const matGlass=M({color:'#1d2a38',roughness:.08,metalness:.6,envMapIntensity:1.4});
const matHead=M({color:'#fffbe8',emissive:'#fff2c0',emissiveIntensity:.6,roughness:.2});
const matBlob=new THREE.MeshBasicMaterial({map:texBlob,transparent:true,depthWrite:false,color:'#000',opacity:.8});
const blobG=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
const bodyMats={};
function bodyMat(c){return bodyMats[c]||(bodyMats[c]=M({color:c,roughness:.38,metalness:.15,envMapIntensity:1.1}));}
function buildCar(name,color){
  const T=TYPES[name],G=typeGeo(name);const g=new THREE.Group(),body=new THREE.Group();g.add(body);
  const bm=bodyMat(color);const tail=M({color:'#b3141a',emissive:'#ff2a1a',emissiveIntensity:.25,roughness:.3});const blink=M({color:'#c96a00',emissive:'#ffa31a',emissiveIntensity:0,roughness:.3});
  const add=(geo,mat,x,y,z,parent)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x||0,y||0,z||0);m.castShadow=true;(parent||body).add(m);return m;};
  add(G.body,bm);
  if(name==='bus'){add(G.glass,matGlass,0,1.08,0);add(G.roof,M({color:'#f4f4f4',roughness:.5}),0,1.6,0);}
  else{add(G.cab,matGlass);add(G.roof,bm);}
  const hL=T.L/2+.02,hz=T.W/2-.2;
  [-1,1].forEach(s=>{add(lightG,matHead,hL,name==='sports'?.33:.43,s*hz);add(lightG,tail,-hL,name==='sports'?.36:.45,s*hz);});
  // right-side blinkers (exiting = right turn, right is +z locally)
  add(blinkG,blink,hL-.06,.5,T.W/2+.02);add(blinkG,blink,-hL+.06,.5,T.W/2+.02);
  if(name==='taxi'){add(new THREE.BoxGeometry(.32,.14,.5),M({color:'#fff',emissive:'#fff6c0',emissiveIntensity:.3}),-.2,1.07,0);}
  if(name==='sports'){add(new THREE.BoxGeometry(.18,.04,T.W-.1),bm,-T.L/2+.12,.68,0);[-1,1].forEach(s=>add(new THREE.BoxGeometry(.05,.14,.05),matDark,-T.L/2+.14,.6,s*(T.W/2-.2)));}
  if(name!=='bus'){[-1,1].forEach(s=>add(new THREE.BoxGeometry(.08,.07,.16),bm,.28*T.L/2,.68,s*(T.W/2+.04)));}
  const wheels=[];const wx=T.wx*T.L/2,wz=T.W/2-.06;
  const wpos=name==='bus'?[[wx+.25,1],[wx+.25,-1],[-wx,1],[-wx,-1]]:[[wx,1],[wx,-1],[-wx,1],[-wx,-1]];
  wpos.forEach(p=>{const w=new THREE.Group();w.position.set(p[0],.25,p[1]*wz);const t=new THREE.Mesh(wheelG,matTire);t.castShadow=true;w.add(t);w.add(new THREE.Mesh(hubG,matHub));g.add(w);wheels.push(w);});
  const blob=new THREE.Mesh(blobG,matBlob);blob.scale.set(T.L+.7,1,T.W+.8);blob.position.y=.045;blob.renderOrder=1;g.add(blob);
  return {g,body,wheels,tail,blink,L:T.L,W:T.W};
}
function carType(allowBus){
  const r=Math.random();
  const busChance=game.lv?Math.min(0.14+game.lv.n*0.008,0.24):0.15;
  if(allowBus&&r<busChance)return 'bus';
  const l=['sedan','sedan','hatch','van','sports','taxi','hatch'];
  return l[(Math.random()*l.length)|0];
}

let cars=[];const armQ=[];const armCool=[];let carsNeedCleanup=false;
function newCar(type,player){const color=type==='taxi'?'#ffcf1f':type==='bus'?(Math.random()<.5?'#ffb020':'#3fa9f5'):CAR_COLORS[(Math.random()*CAR_COLORS.length)|0];
  const v=buildCar(type,color);scene.add(v.g);
  const L=v.L;const k=Math.max(2,Math.ceil(L/1.12));const offs=[];for(let i=0;i<k;i++)offs.push(lerp(-(L/2-.56),L/2-.56,i/(k-1)));
  const c={v,L,offs,player:!!player,state:'queue',arm:0,q:0,qv:0,s:0,sp:0,theta:0,exitTheta:-1e9,joinT:0,x:0,z:0,hx:1,hz:0,y:0,vy:0,yaw:0,lastYaw:null,roll:0,pitch:0,wr:0,dist:0,brake:true,vx:0,vz:0,spin:0,acc:0};
  cars.push(c);return c;}
function removeCar(c){scene.remove(c.v.g);c.v.tail.dispose();c.v.blink.dispose();c.dead=true;carsNeedCleanup=true;}
function clearAll(){clearConfetti();tapBuf=0;cars.forEach(removeCar);cars=[];carsNeedCleanup=false;for(let i=0;i<ARMS.length;i++){if(armQ[i])armQ[i].length=0;armCool[i]=rnd(0.3,1.5);}parts.forEach(p=>{p.life=0;p.m.visible=false;});}

/* ============================== STORAGE ============================== */
function loadStorage(){
  try{
    const d=JSON.parse(localStorage.getItem('cc_data')||'null');
    if(d&&typeof d==='object')return{level:parseInt(d.level,10)||1,sound:d.sound!==false};
  }catch(e){}
  const legacyLevel=parseInt(localStorage.getItem('cc_level')||'1',10)||1;
  const legacySound=localStorage.getItem('cc_sound')!=='0';
  return{level:legacyLevel,sound:legacySound};
}
function saveStorage(patch){
  try{
    const cur=loadStorage();
    const updated=Object.assign(cur,patch);
    localStorage.setItem('cc_data',JSON.stringify(updated));
  }catch(e){}
}
const savedData=loadStorage();

/* ============================== GAME STATE ============================== */
const game={state:'loading',level:savedData.level,themeIndex:-1,lv:null,time:0,timerOn:false,merged:0,slow:1,shake:0,focus:null,crashT:0,tapped:false,prev:null,lastTick:0,sound:savedData.sound,hintT:0,camK:0};
function levelParams(n){
  const queue=Math.min(4+n,14);
  const v=Math.min(5.8+0.42*(n-1),11.5);
  const density=Math.min(2+Math.ceil(n*0.55),8);
  const time=Math.round(queue*1.8+4.5+Math.max(0,density-3)*0.6);
  return {n,queue,v,density,time,bus:n>=3};
}
const menuLV={n:0,queue:0,v:6,density:6,time:0,bus:true};
function ringSpeed(){return game.lv?game.lv.v:6;}
function assignExit(c,entry){
  const N=ARMS.length;let ch=[];for(let i=0;i<N;i++)if(i!==entry)ch.push(i);
  if(c.player)ch=ch.filter(a=>a!==0);
  if(!ch.length)ch=[0];
  const a=ch[(Math.random()*ch.length)|0];const tx=ARMS[a].exitT;
  const k=Math.floor((c.theta-0.3-tx)/TAU);c.exitTheta=tx+TAU*k;
  if(c.player&&Math.random()<0.3)c.exitTheta-=TAU;
}
function seedRing(n){
  const placed=[];let tries=0;
  while(placed.length<n&&tries<400){tries++;const t=Math.random()*TAU;const type=carType(game.lv.bus);const L=TYPES[type].L;
    // keep the player's merge zone clear at the very start
    if(game.state!=='menu'){const dm=mod(t-ARMS[0].mergeT,TAU);if(dm<0.9||dm>TAU-0.5)continue;}
    if(placed.some(p=>{const d=Math.abs(mod(p.t-t+Math.PI,TAU)-Math.PI)*R;return d<(p.L+L)/2+3.2;}))continue;
    placed.push({t,L,type});}
  placed.forEach(p=>{const c=newCar(p.type,false);c.state='ring';c.theta=p.t;c.sp=game.lv.v;c.brake=false;c.joinT=9;assignExit(c,-1);});
}
function ringLoad(){let n=0;for(const c of cars)if(c.state==='ring'||c.state==='enter')n++;return n;}
function isSafe(ai,L){
  const v=ringSpeed(),w=v/R,A=ARMS[ai],m=A.mergeT;const Te=timeToMerge(A.entry.len,v,0);const P=TAU/w;
  for(const c of cars){
    let t;
    if(c.state==='ring'){t=mod(c.theta-m,TAU)/w;}
    else if(c.state==='enter'){if(c.arm===ai)return false;t=Math.max(0,ARMS[c.arm].entry.len-c.s)/v+(c.sp<v?.35:0)+mod(ARMS[c.arm].mergeT-m,TAU)/w;}
    else continue;
    const gap=((c.L+L)/2+2.4)/v;
    if(Math.abs(t-Te)<gap||Math.abs(t-P-Te)<gap||Math.abs(t+P-Te)<gap)return false;
  }
  return true;
}
function queueSpawn(ai,far){
  const c=newCar(carType(game.lv.bus&&ai!==0),false);c.arm=ai;
  const q=armQ[ai];let spawnQ=0;
  if(q&&q.length>0){const last=q[q.length-1];spawnQ=last.q+(last.L+c.L)*0.5+0.65;}
  c.q=spawnQ+(far?42:0);c.qv=far?8:0;armQ[ai].push(c);placeQueue(c);return c;
}
function placeQueue(c){const A=ARMS[c.arm];c.x=A.stop[0]+A.out[0]*c.q;c.z=A.stop[1]+A.out[1]*c.q;c.hx=-A.out[0];c.hz=-A.out[1];}
function startEnter(c,ai){c.state='enter';c.arm=ai;c.s=-c.q;c.sp=c.qv;c.brake=false;}

function startLevel(n){
  game.level=n;game.lv=levelParams(n);
  const th=getThemeForLevel(n);
  if(game.themeIndex!==th.index){game.themeIndex=th.index;buildWorld(th.index);}
  Snd.setTheme(th.id);
  clearAll();
  hudLastTime=-1;hudLastMerged=-1;hudLastLow=null;
  game.state='play';game.time=game.lv.time;game.timerOn=false;game.merged=0;game.slow=1;game.focus=null;game.crashT=0;game.tapped=false;game.hintT=0;
  seedRing(Math.max(1,game.lv.density-1));
  let pQ=0;
  for(let k=0;k<game.lv.queue;k++){
    const c=newCar(carType(false),true);c.arm=0;
    if(k>0){const prev=armQ[0][k-1];pQ+=(prev.L+c.L)*0.5+0.65;}
    c.q=pQ;armQ[0].push(c);placeQueue(c);
  }
  for(let i=1;i<ARMS.length;i++){const nq=1+(Math.random()<.5?1:0);for(let k=0;k<nq;k++)queueSpawn(i,false);}
  buildCarsRow();updateHUD(true);
  showOnly('hud');setHint(true);
}
function startMenu(){
  const th=getThemeForLevel(game.level);
  if(game.themeIndex!==th.index){game.themeIndex=th.index;buildWorld(th.index);}
  Snd.setTheme(th.id);
  game.lv=menuLV;clearAll();game.state='menu';game.slow=1;game.focus=null;
  seedRing(4);for(let i=0;i<ARMS.length;i++)queueSpawn(i,false);
  document.getElementById('menuLevel').textContent='LEVEL '+game.level;
  const mt=document.getElementById('menuTheme');if(mt){mt.textContent=th.icon+' '+th.name.toUpperCase();mt.style.background=th.badgeBg;}
  showOnly('menu');setHint(false);Snd.amb(0.5);
}

let tapBuf=0;
function tap(){
  if(game.state!=='play')return;
  const q=armQ[0];const c=q[0];
  if(!c)return;
  if(c.q<=0.75){
    tapBuf=0;q.shift();startEnter(c,0);
    game.tapped=true;game.timerOn=true;setHint(false);
  }else if(c.q<=1.6){
    tapBuf=0.22;
  }
}
function onJoin(c){
  c.state='ring';c.joinT=0;assignExit(c,c.arm);
  if(!c.player)return;
  game.merged++;updateHUD();
  let ah=1e9,bh=1e9;for(const o of cars){if(o===c||o.state!=='ring')continue;const d1=mod(c.theta-o.theta,TAU)*R-(c.L+o.L)/2;const d2=mod(o.theta-c.theta,TAU)*R-(c.L+o.L)/2;ah=Math.min(ah,d1);bh=Math.min(bh,d2);}
  const g=Math.min(ah,bh);
  if(g<1.1){Snd.whoosh();}
  else if(g>5.5){Snd.sparkle(1.2);Snd.pop(1.2,game.merged);}
  else{Snd.pop(1,game.merged);}
}
function crash(a,b){
  if(game.state!=='play')return;
  game.state='crash';game.timerOn=false;game.crashT=0;setHint(false);
  const ax=a.hx*a.sp,az=a.hz*a.sp,bx=b.hx*b.sp,bz=b.hz*b.sp;
  let nx=b.x-a.x,nz=b.z-a.z;const nl=Math.hypot(nx,nz)||1;nx/=nl;nz/=nl;
  const mx=(ax+bx)/2,mz=(az+bz)/2;
  [[a,-1],[b,1]].forEach(([c,s])=>{c.yaw=Math.atan2(-c.hz,c.hx);c.state='crashed';c.vx=mx+nx*s*3.2;c.vz=mz+nz*s*3.2;c.spin=(Math.random()<.5?-1:1)*rnd(3,6);c.vy=rnd(2.2,3.4);c.brake=true;});
  const px=(a.x+b.x)/2,pz=(a.z+b.z)/2;game.focus=[px,pz];game.shake=0.9;
  burst(px,pz);Snd.crash();setTimeout(()=>{if(game.state==='crash'||game.state==='fail')Snd.horn();},650);
  const f=document.getElementById('flash');f.classList.add('on');setTimeout(()=>f.classList.remove('on'),60);
  if(navigator.vibrate)try{navigator.vibrate(120);}catch(e){}
}
function win(){
  game.state='win';game.timerOn=false;setHint(false);
  const th=getThemeForLevel(game.level);
  const frac=game.time/game.lv.time;const stars=frac>0.45?3:frac>0.2?2:1;
  game.level=game.lv.n+1;saveStorage({level:game.level});
  document.getElementById('winTitle').textContent='LEVEL '+game.lv.n;
  const wt=document.getElementById('winTheme');if(wt){wt.textContent=th.icon+' '+th.name.toUpperCase();wt.style.background=th.badgeBg;}
  document.getElementById('winSub').textContent='Time left '+fmt(game.time);
  const ss=document.querySelectorAll('#stars svg');ss.forEach(s=>s.classList.remove('on'));
  Snd.win();confetti();
  if(confTimer)clearTimeout(confTimer);
  confTimer=setTimeout(()=>{if(game.state==='win')confetti(true);},340);
  setTimeout(()=>{if(game.state==='win'){showOnly('win');ss.forEach((s,i)=>{if(i<stars)setTimeout(()=>{if(game.state==='win'){s.classList.add('on');Snd.star(i);}},250+i*260);});}},900);
}
function fail(kind){
  if(kind==='time'){game.state='fail';game.timerOn=false;Snd.fail();
    document.getElementById('failTitle').textContent="TIME'S UP!";document.getElementById('failSub').textContent='Keep the cars moving – be quicker!';setTimeout(()=>{if(game.state==='fail')showOnly('fail');},900);}
  else{game.state='fail';document.getElementById('failTitle').textContent='CRASH!';document.getElementById('failSub').textContent=['Wait for a clear gap!','Watch the cars coming round!','Timing is everything!'][(Math.random()*3)|0];showOnly('fail');Snd.fail();}
}

/* ============================== SIMULATION ============================== */
const tmpS={x:0,z:0,hx:0,hz:0};
function step(dt){
  const lv=game.lv;if(!lv)return;
  const st=game.state;
  if(st==='crash'||st==='fail')game.slow=Math.max(0,game.slow-dt*1.6);
  const sdt=dt*game.slow;const v=lv.v,w=v/R;
  // tap buffer check (grace window for responsive taps)
  if(tapBuf>0&&st==='play'){
    tapBuf-=dt;
    const q0=armQ[0];const c0=q0&&q0[0];
    if(c0&&c0.q<=0.75){
      tapBuf=0;q0.shift();startEnter(c0,0);
      game.tapped=true;game.timerOn=true;setHint(false);
    }
  }
  // queues
  for(let i=0;i<ARMS.length;i++){const q=armQ[i];if(!q)continue;let tgt=0;for(let k=0;k<q.length;k++){const c=q[k];
    if(k>0){tgt+=(q[k-1].L+c.L)*0.5+0.65;}
    if(c.q>tgt+0.001){
      const need=c.q-tgt;
      const taper=Math.min(1,need/0.65);
      const vmax=Math.min(9,Math.sqrt(2*11*need)*taper+0.12*taper);
      c.qv=Math.min(vmax,c.qv+14*sdt);
      c.q=Math.max(tgt,c.q-c.qv*sdt);
      if(c.q<=tgt+0.002){c.q=tgt;c.qv=0;}
      c.acc=0;
    }else{c.qv=0;c.q=tgt;}
    c.brake=c.qv<2.5;placeQueue(c);c.sp=c.qv;}}
  // NPC arms
  if(st==='menu'||st==='play'||st==='win'){
    const startArm=st==='menu'?0:1;
    for(let i=startArm;i<ARMS.length;i++){
      armCool[i]-=sdt;const q=armQ[i];if(!q)continue;
      if(q.length<2&&Math.random()<sdt*0.7)queueSpawn(i,true);
      const f=q[0];if(f&&f.q<0.05&&armCool[i]<=0){
        if(ringLoad()<lv.density&&isSafe(i,f.L)){q.shift();startEnter(f,i);armCool[i]=rnd(0.9,2.6);}else armCool[i]=0.12;}
    }
  }
  // moving cars
  for(const c of cars){
    if(c.state==='enter'){
      const A=ARMS[c.arm];const ps=c.sp;
      const rem=Math.max(0,(v-c.sp)/v);
      const effAcc=ACC*(0.3+0.7*Math.min(1,rem*2.2));
      c.sp=Math.min(v,c.sp+effAcc*sdt);
      c.acc=(c.sp-ps)/(sdt||1);
      c.s+=c.sp*sdt;
      if(c.s>=A.entry.len){
        c.theta=A.mergeT-(c.s-A.entry.len)/R;
        onJoin(c);
        c.x=R*Math.cos(c.theta);c.z=R*Math.sin(c.theta);
        c.hx=Math.sin(c.theta);c.hz=-Math.cos(c.theta);
      }else{
        sampleP(A.entry,c.s,tmpS);
        c.x=tmpS.x;c.z=tmpS.z;c.hx=tmpS.hx;c.hz=tmpS.hz;
      }
    }
    else if(c.state==='ring'){
      c.joinT+=sdt;
      let leadGap=1e9,leadCar=null;
      for(const o of cars){
        if(o===c||o.state!=='ring')continue;
        const arc=mod(c.theta-o.theta,TAU)*R;
        if(arc>0.05&&arc<leadGap){leadGap=arc;leadCar=o;}
      }
      let effW=w;
      if(leadCar){
        const minGap=(c.L+leadCar.L)*0.5+0.85;
        if(leadGap<minGap){effW=w*Math.max(0.15,leadGap/minGap);c.brake=true;}
      }
      c.theta-=effW*sdt;c.sp=effW*R;c.acc=0;
      if(c.theta<=c.exitTheta){c.state='exit';c.s=(c.exitTheta-c.theta)*R;c.arm=ARMS.findIndex(A=>Math.abs(mod(A.exitT-c.exitTheta+Math.PI,TAU)-Math.PI)<1e-3);if(c.arm<0)c.arm=0;}
      else{c.x=R*Math.cos(c.theta);c.z=R*Math.sin(c.theta);c.hx=Math.sin(c.theta);c.hz=-Math.cos(c.theta);}}
    if(c.state==='exit'){
      const A=ARMS[c.arm];const ps=c.sp;
      let desiredSp=Math.min(v*1.3,c.sp+5*sdt);
      let leadDist=1e9,leadSp=desiredSp,leadCar=null;
      for(const o of cars){
        if(o===c||o.state!=='exit'||o.arm!==c.arm)continue;
        if(o.s>c.s){const d=o.s-c.s;if(d<leadDist){leadDist=d;leadSp=o.sp;leadCar=o;}}
      }
      const safeDist=(c.L+(leadCar?leadCar.L:2.3))*0.5+0.85;
      if(leadDist<safeDist+2.5){
        if(leadDist<=safeDist){desiredSp=Math.min(desiredSp,Math.max(0,leadSp-2.0));c.brake=true;}
        else{desiredSp=Math.min(desiredSp,leadSp);}
      }
      c.sp=desiredSp;c.acc=(c.sp-ps)/(sdt||1);c.s+=c.sp*sdt;
      if(leadDist<1e8){const maxS=c.s+(leadDist-safeDist);if(c.s>maxS)c.s=Math.max(0,maxS);}
      sampleP(A.exit,c.s,tmpS);c.x=tmpS.x;c.z=tmpS.z;c.hx=tmpS.hx;c.hz=tmpS.hz;if(c.s>A.exit.len+2)removeCar(c);
    }
    else if(c.state==='crashed'){c.x+=c.vx*dt;c.z+=c.vz*dt;const f=Math.exp(-2.6*dt);c.vx*=f;c.vz*=f;c.yaw+=c.spin*dt;c.spin*=Math.exp(-2.2*dt);c.vy-=22*dt;c.y+=c.vy*dt;if(c.y<0){c.y=0;c.vy=Math.abs(c.vy)>1.5?-c.vy*0.3:0;}c.sp=Math.hypot(c.vx,c.vz);
      if(Math.random()<dt*6)spawnSmoke(c.x,0.8,c.z);}
    c.brake=c.brake&&c.state!=='ring'&&c.state!=='exit'&&c.state!=='enter'||c.state==='crashed'||(game.slow<0.95&&c.state!=='queue');
  }
  if(carsNeedCleanup){let w=0;for(let i=0;i<cars.length;i++){if(!cars[i].dead)cars[w++]=cars[i];}cars.length=w;carsNeedCleanup=false;}
  // collisions (player cars entering / just merged)
  if(st==='play'){
    outer:for(const p of cars){
      if(!p.player)continue;if(!(p.state==='enter'||(p.state==='ring'&&p.joinT<0.4)))continue;
      for(const o of cars){if(o===p||!(o.state==='ring'||o.state==='enter'||o.state==='exit'))continue;
        if(collide(p,o)){crash(p,o);break outer;}}
    }
  }
  if(game.state==='play'){
    if(game.timerOn){const before=Math.ceil(game.time);game.time-=dt;const after=Math.ceil(game.time);if(after<before&&after<=5&&after>0)Snd.tick(after);if(game.time<=0){game.time=0;updateHUD(true);fail('time');}}
    if(game.state==='play'&&armQ[0].length===0){
      let playerPending=false;
      for(let i=0;i<cars.length;i++){
        const c=cars[i];if(c.player&&(c.state==='enter'||(c.state==='ring'&&c.joinT<0.45))){playerPending=true;break;}
      }
      if(!playerPending)win();
    }
    if(!game.tapped){game.hintT+=dt;}
  }
  if(game.state==='crash'){game.crashT+=dt;if(game.crashT>1.5)fail('crash');}
}
function collide(a,b){
  const dx=a.x-b.x,dz=a.z-b.z,lim=(a.L+b.L)/2+0.4;if(dx*dx+dz*dz>lim*lim)return false;
  for(const oa of a.offs){const ax=a.x+a.hx*oa,az=a.z+a.hz*oa;for(const ob of b.offs){const bx=b.x+b.hx*ob,bz=b.z+b.hz*ob;const ex=ax-bx,ez=az-bz;if(ex*ex+ez*ez<1.1*1.1)return true;}}
  return false;
}

/* ============================== PARTICLES ============================== */
const parts=[];const pGeo=new THREE.IcosahedronGeometry(1,0);
for(let i=0;i<140;i++){const m=new THREE.Mesh(pGeo,new THREE.MeshStandardMaterial({color:'#fff',transparent:true,roughness:1,flatShading:true}));m.visible=false;scene.add(m);parts.push({m,life:0});}
let pIdx=0;
function spawnP(o){const p=parts[pIdx=(pIdx+1)%parts.length];p.m.visible=true;p.m.position.set(o.x,o.y,o.z);p.vx=o.vx||0;p.vy=o.vy||0;p.vz=o.vz||0;p.life=p.max=o.life;p.s0=o.s;p.s1=o.s1;p.g=o.g||0;p.m.material.color.set(o.c);p.m.material.emissive.set(o.e||'#000');p.m.material.emissiveIntensity=o.e?1.5:0;p.m.material.opacity=1;p.drag=o.drag||1;p.m.rotation.set(Math.random()*6,Math.random()*6,0);p.fade=o.fade!==false;return p;}
function spawnSmoke(x,y,z){spawnP({x:x+rnd(-.3,.3),y,z:z+rnd(-.3,.3),vx:rnd(-.3,.3),vy:rnd(1,1.8),vz:rnd(-.3,.3),life:rnd(1,1.6),s:.25,s1:rnd(.8,1.2),c:Math.random()<.5?'#8c8c8c':'#b5b5b5',drag:.6});}
function burst(x,z){
  for(let i=0;i<26;i++){const a=Math.random()*TAU,s=rnd(4,11);spawnP({x,y:.6,z,vx:Math.cos(a)*s,vy:rnd(2,7),vz:Math.sin(a)*s,life:rnd(.35,.7),s:.08,s1:.02,c:'#ffd27a',e:'#ffaa22',g:20});}
  for(let i=0;i<14;i++){const a=Math.random()*TAU,s=rnd(2,5);spawnP({x,y:.7,z,vx:Math.cos(a)*s,vy:rnd(3,6),vz:Math.sin(a)*s,life:rnd(1,1.6),s:.12,s1:.12,c:['#cfe9ff','#e8e8e8','#5a5a5a'][i%3],g:18,fade:false});}
  for(let i=0;i<12;i++)spawnSmoke(x,0.6,z);
  spawnP({x,y:.8,z,life:.25,s:.5,s1:3,c:'#fff3c0',e:'#ffcc55'});
}
function updParts(dt){for(const p of parts){if(p.life<=0)continue;p.life-=dt;if(p.life<=0){p.m.visible=false;continue;}
  const t=1-p.life/p.max;p.vy-=p.g*dt;const d=Math.pow(p.drag,dt);p.vx*=d;p.vz*=d;p.m.position.x+=p.vx*dt;p.m.position.y+=p.vy*dt;p.m.position.z+=p.vz*dt;
  if(p.m.position.y<0.05){p.m.position.y=0.05;p.vy*=-0.3;p.vx*=.6;p.vz*=.6;}
  p.m.scale.setScalar(lerp(p.s0,p.s1,t));p.m.material.opacity=p.fade?1-t:Math.min(1,p.life*3);}}

/* ============================== RENDER SYNC ============================== */
function syncCars(dt,time){
  const blinkOn=Math.floor(time*3.2)%2===0;
  for(const c of cars){const g=c.v.g;
    const targetYaw=c.state==='crashed'?c.yaw:Math.atan2(-c.hz,c.hx);
    if(c.curYaw===undefined||c.lastYaw===null)c.curYaw=targetYaw;
    let dy=mod(targetYaw-c.curYaw+Math.PI,TAU)-Math.PI;
    c.curYaw+=dy*Math.min(1,1-Math.exp(-32*dt));
    let yaw=c.state==='crashed'?c.yaw:c.curYaw;
    if(c.lastYaw===null)c.lastYaw=yaw;let dYr=yaw-c.lastYaw;dYr=mod(dYr+Math.PI,TAU)-Math.PI;c.lastYaw=yaw;
    const yr=dt>0?dYr/dt:0;
    g.position.set(c.x,c.y+0.03,c.z);g.rotation.y=yaw;
    const tRoll=c.state==='crashed'?0:clamp(yr*c.sp*0.012,-.09,.09);const tPitch=clamp(c.acc*0.006,-.06,.06)+(c.brake&&c.qv>0.5?-0.03:0);
    c.roll=lerp(c.roll,tRoll,1-Math.exp(-9*dt));c.pitch=lerp(c.pitch,tPitch,1-Math.exp(-8*dt));
    c.v.body.rotation.x=c.roll;c.v.body.rotation.z=c.pitch;
    c.v.body.position.y=c.state==='queue'&&c.qv<0.1&&c.player&&armQ[0][0]===c?Math.abs(Math.sin(time*28))*0.012:0;
    const dd=c.sp*dt;c.wr-=dd/0.25;for(const w of c.v.wheels)w.rotation.z=c.wr;
    c.v.tail.emissiveIntensity=c.brake?1.6:0.25;
    const bl=(c.state==='ring'&&c.theta-c.exitTheta<1.15)||(c.state==='exit'&&c.s<6);c.v.blink.emissiveIntensity=bl&&blinkOn?2.2:0;
  }
}
let baseDist=50;const camDir=new THREE.Vector3(0,1,0.66).normalize();const camT=new THREE.Vector3();
const tmpCamP=new THREE.Vector3();const camRotAxis=new THREE.Vector3(0,1,0);
function resize(){const w=window.innerWidth,h=window.innerHeight;
  isMobile=checkIsMobile();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,isMobile?1.5:2));
  renderer.setSize(w,h,false);camera.aspect=w/h;
  const th=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  const dHoriz=37/(2*th*camera.aspect);
  const dVert=41/(2*th);
  baseDist=Math.max(dVert,dHoriz);
  camera.updateProjectionMatrix();
  updateFogDistance();
  const fx=document.getElementById('fx');fx.width=w*Math.min(isMobile?1.5:2,devicePixelRatio||1);fx.height=h*Math.min(isMobile?1.5:2,devicePixelRatio||1);}
window.addEventListener('resize',resize);
function updCamera(dt,time){
  const focusOn=game.focus&&(game.state==='crash'||game.state==='fail');
  game.camK=lerp(game.camK,focusOn?1:0,1-Math.exp(-3.2*dt));
  const fx=game.focus?game.focus[0]:0,fz=game.focus?game.focus[1]:0;
  const portrait=camera.aspect<0.85;
  const targetX=lerp(0,fx*0.45,game.camK);
  const targetZ=lerp(portrait?4.5:4.8,fz*0.45+2,game.camK);
  camT.x=lerp(camT.x,targetX,1-Math.exp(-14*dt));
  camT.z=lerp(camT.z,targetZ,1-Math.exp(-14*dt));
  let d=baseDist*lerp(1,0.8,game.camK);
  if(game.state==='menu')d*=1.0+Math.sin(time*0.2)*0.015;
  camera.position.copy(camT).addScaledVector(camDir,d);
  if(game.state==='menu'){
    const a=Math.sin(time*0.12)*0.08;
    tmpCamP.copy(camera.position).sub(camT);
    tmpCamP.applyAxisAngle(camRotAxis,a);
    camera.position.copy(camT).add(tmpCamP);
  }
  if(game.shake>0){game.shake=Math.max(0,game.shake-dt*1.8);const s=game.shake*game.shake*0.9;camera.position.x+=(Math.random()-.5)*s;camera.position.y+=(Math.random()-.5)*s;camera.position.z+=(Math.random()-.5)*s;}
  camera.lookAt(camT);
}

/* ============================== UI ============================== */
const $=id=>document.getElementById(id);
const SCREENS=['menu','pause','win','fail'];
function showOnly(name){SCREENS.forEach(s=>$(s).classList.toggle('show',s===name));$('hud').classList.toggle('show',name==='hud'||name==='pause');}
function fmt(t){t=Math.max(0,Math.ceil(t));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');}
const carIcon=(c)=>`<svg viewBox="0 0 16 22"><rect x="1.5" y="1" width="13" height="20" rx="4.5" fill="${c}" stroke="#173b63" stroke-width="1.6"/><rect x="4" y="5" width="8" height="4.5" rx="1.2" fill="#cfe9ff"/><rect x="4" y="14" width="8" height="3" rx="1" fill="#cfe9ff"/></svg>`;
function buildCarsRow(){const r=$('carsRow');r.innerHTML='';for(let i=0;i<game.lv.queue;i++){const e=document.createElement('i');e.innerHTML=carIcon('#9fb2c6');r.appendChild(e);}}
let hudLastTime=-1,hudLastMerged=-1,hudLastLow=null;
function updateHUD(force){
  if(!game.lv)return;
  const curSec=Math.max(0,Math.ceil(game.time));
  if(force||curSec!==hudLastTime){
    hudLastTime=curSec;
    $('timeTxt').textContent=fmt(game.time);
    const isLow=game.timerOn&&curSec<=5;
    if(isLow!==hudLastLow){
      hudLastLow=isLow;
      $('timer').classList.toggle('low',isLow);
    }
  }
  if(force||game.merged!==hudLastMerged){
    hudLastMerged=game.merged;
    const icons=$('carsRow').children;
    for(let i=0;i<icons.length;i++){
      const d=i<game.merged;
      if(icons[i].classList.contains('done')!==d){
        icons[i].classList.toggle('done',d);
        icons[i].innerHTML=carIcon(d?'#44d17a':'#9fb2c6');
      }
    }
  }
  if(force){
    const th=getThemeForLevel(game.level);
    $('levelTxt').textContent='LEVEL '+game.lv.n;
    const tb=$('themeBadge');
    if(tb){tb.textContent=th.icon+' '+th.name.toUpperCase();tb.style.background=th.badgeBg;}
  }
}
function setHint(on){$('hint').classList.toggle('show',on);}
const vproj=new THREE.Vector3();
function floatText(txt,x,z,cls){vproj.set(x,1.6,z).project(camera);const e=document.createElement('div');e.className='float ol '+cls;e.textContent=txt;e.style.left=((vproj.x+1)/2*innerWidth)+'px';e.style.top=((1-vproj.y)/2*innerHeight)+'px';document.body.appendChild(e);setTimeout(()=>e.remove(),1050);}
function fadeTo(fn){
  clearConfetti();
  const f=$('fade');f.classList.add('on');
  setTimeout(()=>{clearConfetti();fn();requestAnimationFrame(()=>f.classList.remove('on'));},230);
}
// confetti
const fxc=$('fx'),fxg=fxc.getContext('2d');let conf=[];let confTimer=null;
const CONF_COLS=['#ff2a6d','#ff9f1c','#ffe600','#05d550','#00d4ff','#9d4edd','#ff4081','#ffffff','#ffd700','#38b6ff'];
function clearConfetti(){
  if(confTimer){clearTimeout(confTimer);confTimer=null;}
  conf.length=0;
  if(fxc&&fxg)fxg.clearRect(0,0,fxc.width,fxc.height);
}
function confetti(secondary){
  const W=fxc.width,H=fxc.height;const sf=Math.min(W,H)/900;
  const count=secondary?40:85;
  for(let i=0;i<count;i++){
    const mode=i%4;let x,y,vx,vy,gravity,termV;
    const type=Math.random()<0.2?'star':(Math.random()<0.25?'circle':'rect');
    if(mode===0){
      x=rnd(-20,W*0.14);y=rnd(H*0.72,H*0.96);
      const angle=rnd(-1.38,-0.92);const spd=rnd(20,38)*sf;
      vx=Math.cos(angle)*spd;vy=Math.sin(angle)*spd;
      gravity=rnd(18,30)*sf;termV=rnd(2.5,5.5)*sf;
    }else if(mode===1){
      x=rnd(W*0.86,W+20);y=rnd(H*0.72,H*0.96);
      const angle=rnd(-2.22,-1.76);const spd=rnd(20,38)*sf;
      vx=Math.cos(angle)*spd;vy=Math.sin(angle)*spd;
      gravity=rnd(18,30)*sf;termV=rnd(2.5,5.5)*sf;
    }else if(mode===2){
      x=rnd(0,W);y=rnd(-80,H*0.25);
      vx=rnd(-3.5,3.5)*sf;vy=rnd(1.5,6.5)*sf;
      gravity=rnd(12,22)*sf;termV=rnd(2.2,4.8)*sf;
    }else{
      x=W*0.5+rnd(-W*0.15,W*0.15);y=H*0.45+rnd(-H*0.1,H*0.1);
      const a=Math.random()*TAU;const spd=rnd(7,20)*sf;
      vx=Math.cos(a)*spd;vy=Math.sin(a)*spd-rnd(2,6)*sf;
      gravity=rnd(14,24)*sf;termV=rnd(2.5,5.0)*sf;
    }
    conf.push({
      type,x,y,vx,vy,gravity,termV,
      drag:rnd(0.982,0.992),
      w:rnd(9,16)*sf,h:rnd(5,10)*sf,
      r:Math.random()*TAU,vr:rnd(-0.2,0.2),
      tilt:Math.random()*TAU,vtilt:rnd(0.08,0.22),
      sway:Math.random()*TAU,swaySpd:rnd(2.2,5.2),swayAmp:rnd(0.8,1.8)*sf,
      c:CONF_COLS[i%CONF_COLS.length],
      life:rnd(3.0,4.2)
    });
  }
}
function updConfetti(dt){
  if(!conf.length)return;const W=fxc.width,H=fxc.height;fxg.clearRect(0,0,W,H);
  for(let i=0;i<conf.length;i++){
    const p=conf[i];
    p.vy+=p.gravity*dt;if(p.vy>p.termV)p.vy=p.termV;
    p.vx*=Math.pow(p.drag,60*dt);
    p.sway+=p.swaySpd*dt;const swayX=Math.sin(p.sway)*p.swayAmp;
    p.x+=(p.vx+swayX)*60*dt;p.y+=p.vy*60*dt;
    p.r+=p.vr;p.tilt+=p.vtilt;p.life-=dt;
    const alpha=Math.min(1,p.life*1.8);if(alpha<=0)continue;
    fxg.save();fxg.translate(p.x,p.y);fxg.rotate(p.r);fxg.scale(1,Math.cos(p.tilt));
    fxg.fillStyle=p.c;fxg.globalAlpha=alpha;
    if(p.type==='circle'){
      fxg.beginPath();fxg.arc(0,0,p.w*0.4,0,TAU);fxg.fill();
    }else if(p.type==='star'){
      const sp=p.w*0.55;fxg.beginPath();
      fxg.moveTo(0,-sp);fxg.lineTo(sp*0.4,0);fxg.lineTo(0,sp);fxg.lineTo(-sp*0.4,0);
      fxg.closePath();fxg.fill();
    }else{
      fxg.fillRect(-p.w*0.5,-p.h*0.5,p.w,p.h);
    }
    fxg.restore();
  }
  let w=0;
  for(let i=0;i<conf.length;i++){
    if(conf[i].life>0&&conf[i].y<H+60)conf[w++]=conf[i];
  }
  conf.length=w;
  if(!conf.length)fxg.clearRect(0,0,W,H);
}

/* ============================== AUDIO (procedural) ============================== */
const Snd={ctx:null,out:null,ambG:null,ambFilter:null,droneG:null,droneOsc1:null,droneOsc2:null,nb:null,curTheme:null,
  init(){
    if(this.ctx){if(this.ctx.state==='suspended')this.ctx.resume();return;}
    const C=window.AudioContext||window.webkitAudioContext;if(!C)return;this.ctx=new C();
    const comp=this.ctx.createDynamicsCompressor();comp.threshold.value=-18;comp.knee.value=12;comp.ratio.value=4;
    comp.connect(this.ctx.destination);
    this.out=this.ctx.createGain();this.out.gain.value=game.sound?0.8:0;this.out.connect(comp);
    const len=this.ctx.sampleRate*2;const b=this.ctx.createBuffer(1,len,this.ctx.sampleRate);
    const d=b.getChannelData(0);for(let i=0;i<len;i++)d[i]=Math.random()*2-1;this.nb=b;
    const bb=this.ctx.createBuffer(1,len,this.ctx.sampleRate);const bd=bb.getChannelData(0);
    let last=0;for(let i=0;i<len;i++){last=(last+0.02*(Math.random()*2-1))/1.02;bd[i]=last*3.5;}
    const src=this.ctx.createBufferSource();src.buffer=bb;src.loop=true;
    this.ambFilter=this.ctx.createBiquadFilter();this.ambFilter.type='lowpass';this.ambFilter.frequency.value=420;
    this.ambG=this.ctx.createGain();this.ambG.gain.value=0;
    src.connect(this.ambFilter);this.ambFilter.connect(this.ambG);this.ambG.connect(this.out);
    src.start();
    this.droneG=this.ctx.createGain();this.droneG.gain.value=0;
    this.droneOsc1=this.ctx.createOscillator();this.droneOsc1.type='sine';this.droneOsc1.frequency.value=65.4;
    this.droneOsc2=this.ctx.createOscillator();this.droneOsc2.type='triangle';this.droneOsc2.frequency.value=98.0;
    const df=this.ctx.createBiquadFilter();df.type='lowpass';df.frequency.value=220;
    this.droneOsc1.connect(df);this.droneOsc2.connect(df);df.connect(this.droneG);this.droneG.connect(this.out);
    this.droneOsc1.start();this.droneOsc2.start();
    this.amb(0.5);
  },
  setOn(on){if(this.out)this.out.gain.setTargetAtTime(on?0.8:0,this.ctx.currentTime,0.05);},
  amb(v){if(this.ambG)this.ambG.gain.setTargetAtTime(v*0.22,this.ctx.currentTime,0.4);},
  setTheme(id){
    if(!this.ctx||!this.ambFilter)return;
    const t=this.ctx.currentTime;
    this.curTheme=id;
    if(id==='cyber'){
      this.ambFilter.type='bandpass';this.ambFilter.frequency.setTargetAtTime(320,t,0.5);this.ambFilter.Q.setTargetAtTime(1.2,t,0.5);
      if(this.droneG)this.droneG.gain.setTargetAtTime(0.07,t,0.8);
    }else if(id==='canyon'){
      this.ambFilter.type='bandpass';this.ambFilter.frequency.setTargetAtTime(450,t,0.5);this.ambFilter.Q.setTargetAtTime(2.0,t,0.5);
      if(this.droneG)this.droneG.gain.setTargetAtTime(0,t,0.3);
    }else if(id==='winter'){
      this.ambFilter.type='bandpass';this.ambFilter.frequency.setTargetAtTime(1100,t,0.5);this.ambFilter.Q.setTargetAtTime(1.6,t,0.5);
      if(this.droneG)this.droneG.gain.setTargetAtTime(0,t,0.3);
    }else{
      this.ambFilter.type='lowpass';this.ambFilter.frequency.setTargetAtTime(420,t,0.5);this.ambFilter.Q.setTargetAtTime(0.7,t,0.5);
      if(this.droneG)this.droneG.gain.setTargetAtTime(0,t,0.3);
    }
  },
  env(g,t,a,peak,dec){g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+a);g.gain.exponentialRampToValueAtTime(0.0001,t+a+dec);},
  osc(type,f0,f1,t,dur,peak,filt){
    if(!this.ctx)return;const o=this.ctx.createOscillator(),g=this.ctx.createGain();
    o.type=type;o.frequency.setValueAtTime(f0,t);
    if(f1)o.frequency.exponentialRampToValueAtTime(Math.max(10,f1),t+dur);
    let n=o;if(filt){const f=this.ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=filt;o.connect(f);n=f;}
    n.connect(g);g.connect(this.out);this.env(g,t,0.008,peak,dur);o.start(t);o.stop(t+dur+0.05);
  },
  noise(t,dur,peak,type,f0,f1,q){
    if(!this.ctx)return;const s=this.ctx.createBufferSource();s.buffer=this.nb;
    const f=this.ctx.createBiquadFilter();f.type=type;f.Q.value=q||1;f.frequency.setValueAtTime(f0,t);
    if(f1)f.frequency.exponentialRampToValueAtTime(Math.max(10,f1),t+dur);
    const g=this.ctx.createGain();s.connect(f);f.connect(g);g.connect(this.out);
    this.env(g,t,0.005,peak,dur);s.start(t,Math.random());s.stop(t+dur+0.08);
  },
  rev(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    const o=this.ctx.createOscillator(),o2=this.ctx.createOscillator(),f=this.ctx.createBiquadFilter(),g=this.ctx.createGain();
    o.type='sawtooth';o2.type='triangle';
    o.frequency.setValueAtTime(65,t);o.frequency.exponentialRampToValueAtTime(180,t+0.24);o.frequency.exponentialRampToValueAtTime(110,t+0.55);
    o2.frequency.setValueAtTime(32,t);o2.frequency.exponentialRampToValueAtTime(90,t+0.24);o2.frequency.exponentialRampToValueAtTime(55,t+0.55);
    f.type='lowpass';f.frequency.setValueAtTime(350,t);f.frequency.linearRampToValueAtTime(1200,t+0.22);f.frequency.linearRampToValueAtTime(450,t+0.55);
    o.connect(f);o2.connect(f);f.connect(g);g.connect(this.out);
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.24,t+0.03);g.gain.setValueAtTime(0.24,t+0.26);g.gain.exponentialRampToValueAtTime(0.0001,t+0.62);
    o.start(t);o2.start(t);o.stop(t+0.65);o2.stop(t+0.65);
    this.noise(t,0.12,0.1,'bandpass',2800,900,2.5);
  },
  pop(p,combo){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    const PENT=[523.25,587.33,659.25,783.99,880.0,1046.5];
    const baseFreq=PENT[Math.min(PENT.length-1,Math.max(0,(combo||0)%PENT.length))]*(p||1);
    this.osc('sine',baseFreq,baseFreq*1.08,t,0.13,0.22);
    this.osc('triangle',baseFreq*2,baseFreq*1.9,t+0.02,0.14,0.12);
    this.osc('sine',baseFreq*3,baseFreq*3,t+0.03,0.08,0.06);
    this.noise(t,0.04,0.05,'highpass',4000,0,1);
  },
  sparkle(p){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    [1046.5,1318.5,1567.98].forEach((f,i)=>{
      this.osc('sine',f*(p||1),f*(p||1)*1.02,t+i*0.04,0.16,0.18);
      this.osc('triangle',f*1.5*(p||1),f*1.5*(p||1),t+i*0.04,0.12,0.08);
    });
    this.noise(t,0.18,0.1,'highpass',5000,0,2);
  },
  whoosh(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    this.noise(t,0.25,0.32,'bandpass',2400,1200,4);
    this.noise(t+0.02,0.36,0.25,'bandpass',500,2200,2);
    this.osc('sawtooth',950,420,t,0.18,0.09,1600);
    this.osc('sine',180,60,t,0.25,0.2);
  },
  skid(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    this.noise(t,0.2,0.22,'bandpass',2200,1400,3.5);
    this.osc('sawtooth',820,500,t,0.14,0.07,1400);
  },
  crash(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    this.noise(t,0.7,0.95,'lowpass',2800,200,0.8);
    this.osc('sine',150,30,t,0.45,0.95);
    this.osc('square',1100,900,t+0.01,0.25,0.08,3500);
    this.osc('sawtooth',680,220,t+0.02,0.3,0.12,2400);
    for(let i=0;i<7;i++)this.osc('sine',2800+Math.random()*2800,0,t+0.06+Math.random()*0.32,0.1,0.06);
    this.noise(t+0.04,0.45,0.3,'highpass',4500,0,1);
  },
  horn(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    [0,0.42].forEach(d=>{
      this.osc('square',392,0,t+d,0.26,0.07,1700);
      this.osc('square',494,0,t+d,0.26,0.06,1700);
    });
  },
  tick(rem){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    const f=1100+(rem!==undefined?Math.max(0,5-rem)*120:0);
    this.osc('sine',f,f*0.9,t,0.06,0.25);
    this.osc('triangle',f*2,0,t+0.01,0.04,0.08);
  },
  click(){if(!this.ctx)return;const t=this.ctx.currentTime;this.osc('sine',750,1200,t,0.05,0.2);},
  star(i){if(!this.ctx)return;const t=this.ctx.currentTime;const f=880*Math.pow(1.26,i);this.osc('triangle',f,f*1.02,t,0.3,0.25);this.osc('sine',f*2,f*2,t+0.02,0.2,0.1);},
  win(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    [523.25,659.25,783.99,1046.5].forEach((f,i)=>{
      this.osc('triangle',f,f,t+i*0.1,0.32,0.25);
      this.osc('sine',f*2,f*2,t+i*0.1,0.22,0.08);
    });
    [523.25,659.25,783.99,1046.5].forEach(f=>{
      this.osc('triangle',f,f,t+0.46,0.85,0.15);
      this.osc('sine',f*1.5,f*1.5,t+0.48,0.7,0.06);
    });
  },
  fail(){
    if(!this.ctx)return;const t=this.ctx.currentTime;
    [392,330,261.6].forEach((f,i)=>{
      this.osc('triangle',f,f*0.96,t+i*0.18,0.35,0.22);
      this.osc('sine',f*0.5,f*0.48,t+i*0.18,0.25,0.1);
    });
  }
};
function sndIcon(){const on=game.sound;document.querySelectorAll('.sndBtn').forEach(b=>b.innerHTML=`<svg viewBox="0 0 30 30"><path d="M4 11h5l7-6v20l-7-6H4z" fill="#24456b"/>${on?'<path d="M20 10a6 6 0 0 1 0 10M23 7a10 10 0 0 1 0 16" stroke="#24456b" stroke-width="2.6" fill="none" stroke-linecap="round"/>':'<path d="M20 11l7 8M27 11l-7 8" stroke="#e8413a" stroke-width="3" stroke-linecap="round"/>'}</svg>`);}

/* ============================== INPUT ============================== */
canvas.addEventListener('pointerdown',e=>{e.preventDefault();Snd.init();tap();});
window.addEventListener('keydown',e=>{
  if(e.repeat)return;
  if(e.code==='Space'||e.code==='Enter'||e.code==='ArrowUp'){Snd.init();if(game.state==='play'){e.preventDefault();tap();}else if(game.state==='menu'&&e.code!=='ArrowUp'){$('playBtn').click();}}
  if(e.code==='Escape'||e.code==='KeyP'){if(game.state==='play')pause();else if(game.state==='paused')resume();}
});
const btn=(id,fn)=>$(id).addEventListener('click',e=>{e.stopPropagation();Snd.init();Snd.click();fn();});
btn('playBtn',()=>fadeTo(()=>{startLevel(game.level);Snd.amb(0.35);}));
btn('pauseBtn',()=>pause());
btn('resumeBtn',()=>resume());
btn('restartBtn',()=>fadeTo(()=>startLevel(game.lv.n)));
btn('retryBtn',()=>fadeTo(()=>startLevel(game.lv.n)));
btn('nextBtn',()=>fadeTo(()=>startLevel(game.level)));
['homeBtn1','homeBtn2','homeBtn3'].forEach(id=>btn(id,()=>fadeTo(startMenu)));
document.querySelectorAll('.sndBtn').forEach(b=>b.addEventListener('click',e=>{e.stopPropagation();game.sound=!game.sound;saveStorage({sound:game.sound});Snd.init();Snd.setOn(game.sound);sndIcon();Snd.click();}));
function pause(){if(game.state!=='play')return;game.prev='play';game.state='paused';const th=getThemeForLevel(game.level);const ps=document.getElementById('pauseSub');if(ps){ps.textContent='LEVEL '+(game.lv?game.lv.n:game.level)+' • '+th.icon+' '+th.name.toUpperCase();}showOnly('pause');setHint(false);Snd.amb(0.1);}
function resume(){if(game.state!=='paused')return;game.state='play';showOnly('hud');if(!game.tapped)setHint(true);Snd.amb(0.35);}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});

/* ============================== LOOP ============================== */
let last=performance.now(),clock=0;
function frame(now){
  requestAnimationFrame(frame);
  let dt=Math.min(0.05,(now-last)/1000);last=now;clock+=dt;
  if(game.state!=='paused'&&game.state!=='loading'){
    const n=2;for(let i=0;i<n;i++)step(dt/n);
    if(game.state==='play'||game.state==='crash'||game.state==='fail')updateHUD();
  }
  if(game.state!=='paused'){syncCars(dt,clock);updParts(dt);
    // theme animations
    if(world.userData.drops){
      const drops=world.userData.drops, ph=world.userData.dropPh;
      for(let i=0;i<drops.count;i++){const p=ph[i];const t=mod(clock*0.75*p[2]+p[0],1);const r=0.15+t*1.9;const y=2.35+3.0*t-3.9*t*t*1.15;tmpO.position.set(r*Math.cos(p[1]),Math.max(0.75,y),r*Math.sin(p[1]));tmpO.rotation.set(0,0,0);tmpO.scale.setScalar(1-t*0.4);tmpO.updateMatrix();drops.setMatrixAt(i,tmpO.matrix);}
      drops.instanceMatrix.needsUpdate=true;
    }
    if(world.userData.water){
      world.userData.water.forEach((w,i)=>{w.material.emissive.setRGB(0.05,0.12,0.2);w.material.emissiveIntensity=0.6+Math.sin(clock*3+i)*0.25;});
    }
    if(world.userData.cyberRings){
      world.userData.cyberRings[0].rotation.z=clock*0.9;
      world.userData.cyberRings[1].rotation.z=-clock*0.7;
      world.userData.cyberRings[1].rotation.x=Math.sin(clock)*0.25;
      if(world.userData.cyberBeacon){
        world.userData.cyberBeacon.material.emissiveIntensity=1.2+Math.sin(clock*6)*0.8;
      }
    }
    if(world.userData.runeLight){
      world.userData.runeLight.material.emissiveIntensity=1.0+Math.sin(clock*2.5)*0.5;
    }
    if(world.userData.snowIM){
      const sim=world.userData.snowIM, ph=world.userData.snowPh;
      for(let i=0;i<ph.length;i++){
        const p=ph[i];
        const y=mod(p.y0 - clock*p.vy, 25) + 0.5;
        const x=p.x0 + Math.sin(clock*p.swaySpd + p.ph)*p.swayAmp + Math.sin(clock*0.35)*1.2;
        const z=p.z0 + Math.cos(clock*(p.swaySpd*0.75) + p.ph)*(p.swayAmp*0.6);
        tmpO.position.set(x,y,z);
        tmpO.rotation.set(clock*p.rotSpd + p.ph, clock*(p.rotSpd*0.8), clock*(p.rotSpd*0.5));
        tmpO.scale.setScalar(p.s);
        tmpO.updateMatrix();
        sim.setMatrixAt(i,tmpO.matrix);
      }
      sim.instanceMatrix.needsUpdate=true;
    }
  }
  updCamera(dt,clock);updConfetti(dt);
  renderer.render(scene,camera);
}
window.setTheme=(idx)=>{game.themeIndex=idx;buildWorld(idx);};
window.startLevel=startLevel;
window.win=win;
window.getGame=()=>game;
window.getCars=()=>cars;
window.getArmQ=()=>armQ;
window.startMenu=startMenu;
window.pause=pause;
window.Snd=Snd;
window.scene=scene;
window.renderer=renderer;
window.sunL=sunL;
window.isMobile=()=>isMobile;
window.loadStorage=loadStorage;
window.saveStorage=saveStorage;
resize();sndIcon();
game.lv=menuLV;startMenu();
requestAnimationFrame(frame);
const ld=$('loading');ld.style.opacity=0;setTimeout(()=>ld.remove(),450);
})();
