/** Offline patch: personal pins shared by the 3D roam map and the exploration map.
 *  There is ONE store: the tactical page's `bagel-atlas-local-v1.custom` list
 *  (source-image-normalized coordinates per minimap slice). The old
 *  `duke-darkwater-roadmarks-v1` markers are migrated once and shown as the same
 *  custom pins. 3D pins use the same dark label-chip + colored dot style as the
 *  tactical `.personal-map-pin`s, and follow label/color/note/delete edits made
 *  on either side (storage events + refresh). */
import * as THREE from 'three';

const STORE_KEY='bagel-atlas-local-v1';
const LEGACY_KEY='duke-darkwater-roadmarks-v1';
const LEGACY_BACKUP=LEGACY_KEY+'.backup';
const DEFAULT_COLOR='#ffb65e';
const ATLAS_URL='research/darkwater-minimap-3.4.json';

function readStore(){
  try{
    const data=JSON.parse(localStorage.getItem(STORE_KEY)||'{}');
    return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  }catch{return {};}
}
function writeStore(data){try{localStorage.setItem(STORE_KEY,JSON.stringify(data));}catch{/* private mode/quota */}}
function colorOf(marker){return /^#[\da-f]{6}$/i.test(marker.color||'')?marker.color:DEFAULT_COLOR;}
function textOf(marker){
  const raw=String(marker.label||marker.n||'个人标记').replace(/\s+/g,' ').trim()||'个人标记';
  const chars=Array.from(raw);return chars.length>22?chars.slice(0,21).join('')+'…':raw;
}
let atlasRequest;
function atlasLayers(){
  atlasRequest??=fetch(ATLAS_URL).then(r=>{if(!r.ok)throw Error('atlas '+r.status);return r.json();})
    .then(data=>Array.isArray(data.layers)?data.layers:[]).catch(error=>{atlasRequest=null;throw error;});
  return atlasRequest;
}

export function createRoadmarkTool({canvas,getCamera,getScene,requestRender=()=>{},getRoots=()=>[],getLayerOf=()=>null,getStandPoint=null,focusPoint=null,toast=()=>{},getNavigation=null,teleportNear=null}={}){
  const english=document.documentElement.lang==='en';
  let marks=[],layers=[],sprites=new Map(),worldById=new Map(),atlasError='';
  const worldCache=new Map();
  let disposed=false,refreshToken=0;
  let downX=0,downY=0;
  const raycaster=new THREE.Raycaster();
  const ndc=new THREE.Vector2();
  const root=new THREE.Group();root.name='roadmarks';
  getScene().add(root);

  // ---- shared store helpers ----
  const isShown=p=>p&&p.map==='darkwater'&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&typeof p.layer==='string';
  function layerMeta(id){return layers.find(layer=>layer.id===id)||null;}
  function normalizedFromWorld(layer,x,z){
    const meta=layerMeta(layer);if(!meta)return null;
    const nx=.5+(-x-meta.centerX)*meta.scale/meta.width;
    const ny=.5-(z-meta.centerZ)*meta.scale/meta.height;
    return Number.isFinite(nx)&&Number.isFinite(ny)?{x:nx,y:ny}:null;
  }
  function pickLayer(layer,x,y,z){
    let meta=layerMeta(layer);
    if(meta&&y>=meta.minY-1&&y<=meta.maxY+1)return layer;
    let best=null,bestDistance=Infinity;
    for(const candidate of layers){
      const point=normalizedFromWorld(candidate.id,x,z);
      const dy=Math.max(candidate.minY-y,0,y-candidate.maxY);
      const inside=point&&point.x>=-.05&&point.x<=1.05&&point.y>=-.05&&point.y<=1.05;
      const score=dy+(inside?0:8);
      if(score<bestDistance){bestDistance=score;best=candidate.id;}
    }
    return bestDistance<=9?best:null;
  }
  function worldFromMarker(marker){
    const meta=layerMeta(marker.layer);if(!meta)return null;
    const x=-(meta.centerX+(marker.x-.5)*meta.width/meta.scale);
    const z=meta.centerZ-(marker.y-.5)*meta.height/meta.scale;
    return Number.isFinite(x)&&Number.isFinite(z)?{x,z,meta}:null;
  }
  async function resolveWorld(marker){
    const base=worldFromMarker(marker);if(!base)return null;
    const key=marker.layer+'/'+marker.x+'/'+marker.y;
    if(worldCache.has(key))return worldCache.get(key);
    let y=null;
    try{
      const nav=getNavigation?await getNavigation():null;
      if(nav?.getSpawn){
        const span=Math.max(2,base.meta.maxY-base.meta.minY+1);
        const spot=nav.getSpawn({x:base.x,y:base.meta.maxY,z:base.z},{maxDistance:14,maxVerticalDistance:span,radius:.15});
        if(spot&&Math.hypot(spot.position.x-base.x,spot.position.z-base.z)<=15)y=spot.position.y;
      }
    }catch{/* Keep a visible fallback if navigation is not ready yet. */}
    if(!Number.isFinite(y))y=(base.meta.minY+base.meta.maxY)/2;
    const result={x:base.x,y,z:base.z};
    worldCache.set(key,result);return result;
  }
  function nextLabel(list){
    const prefix=english?'Pin ':'标点 ',used=new Set(list.map(item=>String(item.label||'')));
    let n=1;while(used.has(prefix+n))n++;return prefix+n;
  }
  function newId(){
    try{if(crypto.randomUUID)return 'U-'+crypto.randomUUID();}catch{/* fallback below */}
    return 'U-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
  }
  function removeCustom(data,id){
    data.custom=(data.custom||[]).filter(item=>String(item.id)!==String(id));
    if(data.notes)delete data.notes[id];
    if(data.observations)delete data.observations[id];
    if(data.routes?.darkwater)data.routes.darkwater=data.routes.darkwater.filter(item=>item!==id);
  }

  // ---- label-chip texture: mirrors .personal-map-pin (dark pill, marker-color
  // border + dot, white label) instead of a numbered red teardrop. ----
  function roundRect(context,x,y,w,h,r){
    context.beginPath();context.moveTo(x+r,y);context.arcTo(x+w,y,x+w,y+h,r);
    context.arcTo(x+w,y+h,x,y+h,r);context.arcTo(x,y+h,x,y,r);context.arcTo(x,y,x+w,y,r);context.closePath();
  }
  function pinTexture(marker){
    const label=textOf(marker),color=colorOf(marker);
    const font='600 26px "Segoe UI","Microsoft YaHei",system-ui,sans-serif';
    const probe=document.createElement('canvas').getContext('2d');probe.font=font;
    const textWidth=Math.ceil(probe.measureText(label).width);
    const w=Math.max(84,52+textWidth+20),h=58,scale=2;
    const canvas=document.createElement('canvas');canvas.width=w*scale;canvas.height=h*scale;
    const g=canvas.getContext('2d');g.scale(scale,scale);
    g.fillStyle='#272933';g.strokeStyle=color;g.lineWidth=1.5;
    roundRect(g,.75,.75,w-1.5,h-1.5,7);g.fill();g.stroke();
    g.fillStyle=color;g.beginPath();g.arc(27,h/2,5.2,0,Math.PI*2);g.fill();
    g.fillStyle='#fff';g.font=font;g.textBaseline='middle';g.textAlign='left';g.fillText(label,43,h/2+1);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=2;
    return {texture,aspect:w/h};
  }
  function dropSprite(s){root.remove(s);s.material.map?.dispose();s.material.dispose();}
  function syncSprites(){
    const ids=new Set(marks.map(m=>String(m.id)));
    for(const [id,sprite] of [...sprites]){if(!ids.has(id)){dropSprite(sprite);sprites.delete(id);}}
    for(const marker of marks){
      const world=worldById.get(String(marker.id));if(!world)continue;
      const signature=[textOf(marker),colorOf(marker)].join('|');
      let sprite=sprites.get(String(marker.id));
      if(sprite&&sprite.userData.signature!==signature){dropSprite(sprite);sprite=null;}
      if(!sprite){
        const pin=pinTexture(marker);
        sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:pin.texture,depthTest:false,transparent:true}));
        sprite.center.set(.5,.02);sprite.scale.set(.5*pin.aspect,.5,1);sprite.renderOrder=9999;
        sprite.userData.pinId=String(marker.id);sprite.userData.aspect=pin.aspect;sprite.userData.signature=signature;sprite.userData.born=performance.now();
        root.add(sprite);sprites.set(String(marker.id),sprite);
      }
      sprite.position.set(world.x,world.y+1.55,world.z);
    }
    requestRender();
  }

  // Screen-size-stable chips: world scale follows camera distance; keep the same
  // clamp as the old numbered pins but preserve the new label-chip aspect ratio.
  function fitScales(){
    const camera=getCamera();if(!camera)return;
    const now=performance.now();
    for(const [,sprite]of sprites){
      const d=camera.position.distanceTo(sprite.position);
      let k=d*0.011;if(k<0.16)k=0.16;else if(k>4)k=4;
      const age=now-(sprite.userData.born||0);
      if(age<260)k*=0.25+0.75*(age/260);
      sprite.scale.set(k*(sprite.userData.aspect||1),k,1);
    }
    requestRender();
  }
  const fitTimer=setInterval(fitScales,200);

  async function refreshFromStorage(){
    const token=++refreshToken;
    try{layers=await atlasLayers();}catch(error){atlasError=String(error);layers=[];return;}
    if(token!==refreshToken||disposed)return;
    const data=readStore();
    let migrated=false;
    // One-time migration of the old roadmark-only store. Keep a backup key so
    // nothing is lost, but stop reading the legacy list afterwards.
    try{
      const raw=localStorage.getItem(LEGACY_KEY);
      if(raw){
        const legacy=JSON.parse(raw),old=Array.isArray(legacy?.marks)?legacy.marks:[];
        if(old.length){
          data.custom=Array.isArray(data.custom)?data.custom:[];
          for(const mark of old){
            const id='U-roadmark-'+mark.id;
            if(data.custom.some(item=>item.id===id))continue;
            const layer=pickLayer(mark.layer,mark.x,mark.y,mark.z);
            const point=layer&&normalizedFromWorld(layer,mark.x,mark.z);
            if(!point)continue;
            data.custom.push({id,map:'darkwater',personal:true,status:'unknown',type:'custom',floors:[],floorEvidence:'user',
              label:`标点 ${mark.n||data.custom.length+1}`,note:mark.note||'',color:DEFAULT_COLOR,layer,
              coordinateSpace:'source-image-normalized',x:point.x,y:point.y});
            migrated=true;
          }
          writeStore(data);
          localStorage.setItem(LEGACY_BACKUP,raw);
        }
        localStorage.removeItem(LEGACY_KEY);
      }
    }catch{/* A damaged legacy record must not break the shared pin list. */}
    const list=(Array.isArray(data.custom)?data.custom:[]).filter(marker=>isShown(marker)&&layerMeta(marker.layer));
    const world=new Map();
    await Promise.all(list.map(async marker=>{world.set(String(marker.id),await resolveWorld(marker));}));
    if(token!==refreshToken||disposed)return;
    marks=list;worldById=world;
    syncSprites();fitScales();renderPanel();
    if(marks.length)panel.hidden=false;
    if(migrated)toast(english?'Imported your old 3D pins as editable exploration-map markers.':'已把旧的漫游标点导入探索地图「我的标记与手绘」，两边现在是同一份。');
  }

  // ---- placement ----
  function onPointerDown(event){downX=event.clientX;downY=event.clientY;}
  function onPointerUp(event){
    if(disposed)return;
    if(!event.altKey)return;
    if(event.pointerType!=='touch'&&event.button!==0)return;
    if(Math.hypot(event.clientX-downX,event.clientY-downY)>6)return;
    void placeAt(event.clientX,event.clientY);
  }
  function pointAt(cx,cy){
    const camera=getCamera();if(!camera)return null;
    const rect=canvas.getBoundingClientRect();
    if(document.pointerLockElement===canvas)ndc.set(0,0);
    else ndc.set((cx-rect.left)/rect.width*2-1,-(cy-rect.top)/rect.height*2+1);
    raycaster.setFromCamera(ndc,camera);
    const hits=raycaster.intersectObjects(getRoots(),true);
    return hits.find(hit=>hit.object.isMesh&&hit.object.visible)||null;
  }
  async function placeAt(cx,cy){
    const hit=pointAt(cx,cy);
    if(!hit){toast('没有命中表面——把镜头移近目标位置再点');return null;}
    const marker=await add(hit.point.x,hit.point.y,hit.point.z,'',getLayerOf(hit.object));
    if(marker?.world)toast(`已标点 ${textOf(marker)} · x ${marker.world.x.toFixed(2)} / y ${marker.world.y.toFixed(2)} / z ${marker.world.z.toFixed(2)}`);
    return marker;
  }
  async function markAtStand(){
    const p=getStandPoint&&getStandPoint();
    if(!p){toast(english?'No standing position yet — enter roam first':'还没有站立位置——先进漫游再标点');return null;}
    const marker=await add(p.x,p.y,p.z,'',p.layer||null);
    if(marker){
      panel.hidden=false;
      if(marker.world)toast(`已标点 ${textOf(marker)} · x ${marker.world.x.toFixed(2)} / y ${marker.world.y.toFixed(2)} / z ${marker.world.z.toFixed(2)}`);
    }
    return marker;
  }
  async function add(x,y,z,note='',layer=null){
    try{layers=await atlasLayers();}catch{toast(english?'Could not load exploration-map coordinates':'无法读取探索地图坐标，稍后再试');return null;}
    const chosen=pickLayer(layer,x,y,z),point=chosen&&normalizedFromWorld(chosen,x,z);
    if(!point){toast(english?'This spot is outside the exploration map':'这个位置不在探索地图范围内');return null;}
    const data=readStore();data.custom=Array.isArray(data.custom)?data.custom:[];
    const marker={id:newId(),map:'darkwater',personal:true,status:'unknown',type:'custom',floors:[],floorEvidence:'user',
      label:nextLabel(data.custom),note,color:DEFAULT_COLOR,layer:chosen,coordinateSpace:'source-image-normalized',x:point.x,y:point.y};
    data.custom.push(marker);if(note)(data.notes||={})[marker.id]=note;
    writeStore(data);
    await refreshFromStorage();
    const stored=marks.find(item=>item.id===marker.id)||marker;
    const world=worldById.get(String(marker.id));
    return world?{...stored,world:{...world}}:stored;
  }
  function remove(id){
    const data=readStore(),mark=marks.find(item=>String(item.id)===String(id));
    removeCustom(data,id);writeStore(data);
    void refreshFromStorage();
    if(mark)toast(`已删除标点 ${textOf(mark)}`);
  }
  function clearAll(){
    const data=readStore(),ids=new Set(marks.map(m=>String(m.id)));
    data.custom=(data.custom||[]).filter(item=>!ids.has(String(item.id)));
    for(const id of ids){if(data.notes)delete data.notes[id];if(data.observations)delete data.observations[id];if(data.routes?.darkwater)data.routes.darkwater=data.routes.darkwater.filter(item=>item!==id);}
    writeStore(data);void refreshFromStorage();
  }
  function setNote(id,note){
    const data=readStore(),mark=(data.custom||[]).find(item=>String(item.id)===String(id));
    if(!mark)return;
    mark.note=note;(data.notes||={})[id]=note;writeStore(data);
    const current=marks.find(item=>String(item.id)===String(id));if(current)current.note=note;
  }
  canvas.addEventListener('pointerdown',onPointerDown);
  canvas.addEventListener('pointerup',onPointerUp);

  // ---- toolbar button ----
  const btn=document.createElement('button');
  btn.id='roadmark-toggle';btn.type='button';
  btn.textContent=english?'Pin':'标点';
  btn.title=english?'Drop a personal pin at your standing position (Alt+click a surface for a precise point). Shared with the exploration map\'s “My markers”.':'在站立位置落个人标点；Alt+点击地图表面可精确落点。与探索地图「我的标记与手绘」共用同一份。';
  Object.assign(btn.style,{whiteSpace:'nowrap'});
  btn.addEventListener('click',()=>{void markAtStand().then(marker=>{if(marker)flashBtn();});});
  function flashBtn(){
    btn.style.background='rgba(255,182,94,0.55)';
    setTimeout(()=>{btn.style.background='';},450);
  }
  document.querySelector('.view-actions')?.prepend(btn);

  // ---- panel ----
  const panel=document.createElement('div');
  panel.id='roadmark-panel';panel.hidden=true;
  Object.assign(panel.style,{position:'fixed',right:'12px',top:'64px',width:'302px',maxHeight:'70vh',overflow:'auto',zIndex:'60',background:'rgba(16,20,26,0.9)',border:'1px solid rgba(140,150,160,0.3)',borderRadius:'12px',backdropFilter:'blur(10px)',color:'#dfe5ec',fontSize:'0.8rem',padding:'10px 12px',boxShadow:'0 8px 30px rgba(0,0,0,0.35)'});
  document.body.append(panel);

  const smallBtn=text=>{
    const b=document.createElement('button');
    b.type='button';b.textContent=text;
    Object.assign(b.style,{cursor:'pointer',border:'1px solid rgba(140,150,160,0.3)',borderRadius:'6px',background:'rgba(255,255,255,0.06)',color:'inherit',fontSize:'0.72rem',padding:'1px 7px',lineHeight:'1.5'});
    return b;
  };

  function renderPanel(){
    panel.replaceChildren();
    const head=document.createElement('div');
    Object.assign(head.style,{display:'flex',alignItems:'center',gap:'6px',marginBottom:'6px'});
    const title=document.createElement('strong');
    title.textContent=english?`My pins · ${marks.length}`:`我的标点 · ${marks.length}`;
    const spacer=document.createElement('span');spacer.style.flex='1';
    const clr=smallBtn(english?'Clear all':'清空');
    clr.addEventListener('click',()=>{if(!marks.length||confirm(`清空全部 ${marks.length} 个标点？（探索地图里也会同步删除）`))clearAll();});
    const close=smallBtn('✕');
    close.addEventListener('click',()=>{panel.hidden=true;});
    head.append(title,spacer,clr,close);
    panel.append(head);

    if(!marks.length){
      const hint=document.createElement('p');
      Object.assign(hint.style,{margin:'4px 0 2px',opacity:'0.75',lineHeight:'1.5'});
      hint.textContent=english?'The toolbar pin drops a personal marker at your standing position; Alt+click a surface for a precise point. It is the same list as “My markers & drawings” on the exploration map — add, rename, recolor or delete on either side.':
        '工具栏「标点」在站立位置落个人标点；Alt+点击地图表面可精确落点。它和探索地图「我的标记与手绘」是同一份：在任一边新增、改名、改色、删除都会同步。';
      panel.append(hint);
      return;
    }

    const sync=document.createElement('p');
    Object.assign(sync.style,{margin:'0 0 5px',opacity:'0.65',fontSize:'0.7rem',lineHeight:'1.4'});
    sync.textContent=english?'Shared with the exploration map · label / color / note edited there sync here.':'与探索地图「我的标记与手绘」共用 · 在那边改名、改色、写备注会同步到这里。';
    panel.append(sync);

    for(const m of marks){
      const world=worldById.get(String(m.id));
      const item=document.createElement('div');
      Object.assign(item.style,{borderTop:'1px solid rgba(140,150,160,0.18)',padding:'7px 0 8px'});

      const row1=document.createElement('div');
      Object.assign(row1.style,{display:'flex',alignItems:'center',flexWrap:'wrap',gap:'6px',marginBottom:'3px'});
      const label=document.createElement('span');
      label.textContent=textOf(m);
      Object.assign(label.style,{fontWeight:'700',color:'#fff',display:'inline-flex',alignItems:'center',gap:'5px'});
      const dot=document.createElement('span');
      Object.assign(dot.style,{width:'7px',height:'7px',borderRadius:'50%',background:colorOf(m),flex:'none'});
      label.prepend(dot);
      const chip=document.createElement('span');
      chip.textContent=m.layer||'?';
      Object.assign(chip.style,{fontSize:'0.68rem',opacity:'0.8',border:'1px solid rgba(140,150,160,0.3)',borderRadius:'5px',padding:'0 5px'});
      const spacer2=document.createElement('span');spacer2.style.flex='1';
      const go=smallBtn(english?'Go':'前往');
      go.title=teleportNear?(english?'Teleport the rover to a safe walkable spot near this pin':'把角色传送到这个标点附近的安全落脚点'):(english?'Aim the view at this pin (does not teleport)':'把镜头转到这个标点（不传送）');
      go.addEventListener('click',()=>{
        if(!world)return;
        if(!teleportNear){if(focusPoint)focusPoint({position:[world.x,world.y,world.z]});return;}
        void(async()=>{
          if(go.disabled)return;
          go.disabled=true;const old=go.textContent;go.textContent='…';
          let result;
          try{result=await teleportNear({id:String(m.id),name:textOf(m),layer:m.layer,floor:layerMeta(m.layer)?.group,x:world.x,y:world.y,z:world.z});}
          catch{result={ok:false,reason:'error'};}
          if(result?.ok)return; // successful teleport already toasted and moved the rover
          go.disabled=false;go.textContent=old;
          toast(result?.reason==='inactive'?(english?'Roaming is not active':'角色当前不在漫游状态'):(english?'No safe landing spot nearby':'附近找不到安全落脚点'));
        })();
      });
      const copy=smallBtn(english?'Copy':'复制');
      copy.addEventListener('click',()=>{
        const text=world?`x ${world.x.toFixed(2)}, y ${world.y.toFixed(2)}, z ${world.z.toFixed(2)}`:'';
        if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>toast('坐标已复制')).catch(()=>toast('复制失败，请手动选择'));
        else toast('请手动选择坐标');
      });
      const del=smallBtn('×');
      del.addEventListener('click',()=>remove(m.id));
      row1.append(label,chip,spacer2,go,copy,del);

      const coords=document.createElement('div');
      coords.textContent=world?`x ${world.x.toFixed(2)}  y ${world.y.toFixed(2)}  z ${world.z.toFixed(2)}`:'—';
      Object.assign(coords.style,{fontFamily:'ui-monospace,Consolas,monospace',fontSize:'0.74rem',opacity:'0.9',marginBottom:'4px',userSelect:'all'});

      const note=document.createElement('input');
      note.type='text';note.placeholder=english?'Note (optional)':'备注（可选）';
      note.value=m.note||'';
      Object.assign(note.style,{width:'100%',boxSizing:'border-box',border:'1px solid rgba(140,150,160,0.25)',borderRadius:'6px',background:'rgba(255,255,255,0.05)',color:'inherit',fontSize:'0.74rem',padding:'2px 6px'});
      note.addEventListener('input',()=>setNote(m.id,note.value));

      item.append(row1,coords,note);
      panel.append(item);
    }
  }
  renderPanel();

  // Shared-store reactions: the tactical iframe/add/delete/edit writes trigger a
  // storage event here (and our writes trigger theirs), so both views stay live.
  function onStorage(event){if(event.key===STORE_KEY||event.key===null)void refreshFromStorage();}
  window.addEventListener('storage',onStorage);

  void refreshFromStorage().then(()=>{if(marks.length)panel.hidden=false;}).catch(error=>{console.warn('[roadmarks] shared pins unavailable',error);});
  if(!localStorage.getItem(LEGACY_KEY+'.hint')){
    setTimeout(()=>{
      if(disposed||marks.length)return;
      toast(english?'Toolbar "Pin" drops a personal marker at your standing position (Alt+click for a precise point). It is the same list as the exploration map\'s My markers.':'工具栏「标点」在站立位置落个人标点（Alt+点击地图精确落点），与探索地图「我的标记与手绘」是同一份，可互通改名/改色/删除。');
      try{localStorage.setItem(LEGACY_KEY+'.hint','1');}catch{/* private mode */}
    },12000);
  }

  function dispose(){
    if(disposed)return;disposed=true;
    clearInterval(fitTimer);
    window.removeEventListener('storage',onStorage);
    canvas.removeEventListener('pointerdown',onPointerDown);
    canvas.removeEventListener('pointerup',onPointerUp);
    for(const [,sprite]of sprites)dropSprite(sprite);
    getScene().remove(root);
    btn.remove();panel.remove();
  }

  return {get marks(){return marks;},list:()=>marks.map(m=>{const w=worldById.get(String(m.id));return {...m,...(w?{world:{...w}}:{})};}),add,remove,clear:clearAll,markAtStand,placeAt,scales:()=>[...sprites.values()].map(sprite=>+sprite.scale.x.toFixed(2)),dispose};
}
