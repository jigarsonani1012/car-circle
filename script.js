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


const game={state:'menu',level:1,themeIndex:0,lv:{n:0,queue:0,v:6,density:6,time:0,bus:true},sound:true,camK:0,shake:0,focus:null};
const parts=[];function clearConfetti(){}let tapBuf=0;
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
function frame(){requestAnimationFrame(frame);syncCars(0.016,performance.now()/1000);updCamera(0.016,performance.now()/1000);renderer.render(scene,camera);}
resize();buildWorld(0);requestAnimationFrame(frame);
})();