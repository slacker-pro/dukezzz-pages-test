import {mountRoutePlanner} from './darkwater-route-planner.js?v=20261219-beta353-1';
import * as THREE from 'three';
import {createRouteGuide} from './darkwater-tactical-routes.js?v=20261216-routes-1';
import {submapLabel} from './darkwater-tactical-slices.js?v=20261212-darkwater-1';
import {mountAuthorGuide} from './darkwater-author-guide.js?v=20261212-planner-1';
import {markerColor, pinBackground, mountColorPicker} from './darkwater-marker-colors.js?v=1b5ebb41e3aeab00';
import {bossGroups,battleEvidence,investmentCondition,shardDropStatus,rallyContainerHint} from './darkwater-boss-rewards.js?v=20261212-planner-1';

import {groups,filterSections,containerIcons,extraTypes,boxTypes,extraBoxes,facilityTypes,doorTypes,pointSubtype} from './darkwater-poi-types.js?v=20261212-planner-1';

const zoneColors = {alert:0x8055da,burn:0xeb742d};
const zoneKey = 'duke.darkwater.hazard-layers.v1', pointKey = 'duke.darkwater.tactical-point-types.v3';
const choose = (zh,en) => window.DUKE_I18N.language === 'en' ? en : zh;
function preference(key,fallback,allowed) {
  try {
    const list = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(list)) return new Set(list.filter(name => allowed.includes(name)));
  } catch { /* Local storage is optional. */ }
  return new Set(fallback);
}
function store(key,set) {
  try { localStorage.setItem(key,JSON.stringify([...set])); } catch { /* Keep the current tab's selection. */ }
}
async function read(name) {
  const url = name === 'darkwater' ? 'research/darkwater-3.4.json?v=20261210-map-update-1' : 'research/' + name + '-3.4.json';
  const response = await fetch(url);
  if (!response.ok) throw Error(name + ' ' + response.status);
  return response.json();
}
async function loadPoints() {
  const [config,atlas] = await Promise.all([read('darkwater'),read('darkwater-minimap')]);
  return config.points.map(point => {
    const {x,y,z} = point.world;
    const layer = atlas.layers.find(l => y >= l.minY && y <= l.maxY &&
      Math.abs(x-l.centerX)*2*l.scale <= l.width && Math.abs(z-l.centerZ)*2*l.scale <= l.height);
    if (!layer) throw Error('Unregistered Darkwater point ' + point.id);
    const type = point.kind === 'container' ? (point.containerSubtype || containerIcons[point.name] || 'container') : point.facilitySubtype || point.kind;
    return {...point,layer:layer.id,floor:layer.group,type};
  });
}
let pointRequest;
export function readPoints() {
  pointRequest ??= loadPoints().catch(error=>{pointRequest=null; throw error;});
  return pointRequest;
}
export async function resolvePointFloor(id) {
  if (!id) return null;
  return (await readPoints()).find(point=>point.id===id)?.floor ?? null;
}
function makeZone(shapes,kind,yOffset) {
  const triangles = [], edges = [];
  for (const shape of shapes) {
    const loop = shape.ring.map(([x,z]) => new THREE.Vector2(-x,z));
    const bottom = shape.base*1.5 + yOffset, top = shape.top*1.5 + yOffset;
    const corner = (i,y) => [loop[i].x,y,loop[i].y];
    for (const face of THREE.ShapeUtils.triangulateShape(loop,[])) {
      for (const i of face) triangles.push(...corner(i,top));
    }
    for (let i=0;i<loop.length;i++) {
      const j=(i+1)%loop.length;
      triangles.push(...corner(i,bottom),...corner(i,top),...corner(j,top),
        ...corner(i,bottom),...corner(j,top),...corner(j,bottom));
      edges.push(...corner(i,top),...corner(j,top),...corner(i,bottom),...corner(i,top));
    }
  }
  const fill = new THREE.BufferGeometry(), lines = new THREE.BufferGeometry();
  fill.setAttribute('position',new THREE.Float32BufferAttribute(triangles,3));
  lines.setAttribute('position',new THREE.Float32BufferAttribute(edges,3));
  const group = new THREE.Group();
  group.add(new THREE.Mesh(fill,new THREE.MeshBasicMaterial({
    color:zoneColors[kind],side:THREE.DoubleSide,transparent:true,opacity:.19,depthWrite:false
  })),new THREE.LineSegments(lines,new THREE.LineBasicMaterial({
    color:zoneColors[kind],transparent:true,opacity:.9,depthWrite:false
  })));
  return group;
}

function pointJournal(host) {
  const key = 'bagel-atlas-local-v1';
  const panel = document.createElement('details');
  panel.className='poi-journal';
  panel.innerHTML='<summary></summary><textarea rows="2"></textarea><button data-action="save"></button><div><button data-action="present"></button><button data-action="absent"></button><button data-action="undo"></button></div><span role="status"></span>';
  host.append(panel);
  const note=panel.querySelector('textarea'), feedback=panel.querySelector('[role=status]');
  const action=name=>panel.querySelector('[data-action="'+name+'"]');
  let id='', obs={};
  function readStore() {
    const value=JSON.parse(localStorage.getItem(key)||'{}');
    if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('Invalid personal records');
    return value;
  }
  function paint() {
    panel.querySelector('summary').textContent=choose('个人记录','Personal records');
    note.ariaLabel=note.placeholder=choose('点位备注','Marker note');
    action('save').textContent=choose('保存备注','Save note');
    action('present').textContent=choose('见到','Seen')+' '+(obs.present||0)+' +';
    action('absent').textContent=choose('未见','Absent')+' '+(obs.absent||0)+' +';
    action('undo').textContent=choose('撤销','Undo'); action('undo').disabled=!obs.history?.length;
  }
  panel.addEventListener('click',event=>{
    const kind=event.target.closest('button')?.dataset.action;
    if (!kind || !id) return;
    try {
      const data=readStore();
      if (kind==='save') {
        (data.notes??={})[id]=note.value;
      } else {
        const current=(data.observations??={})[id]??={present:0,absent:0,history:[]};
        const history=current.history??=[];
        if (kind==='undo') {
          const previous=history.pop();
          if (previous==='present'||previous==='absent') current[previous]=Math.max(0,(current[previous]||0)-1);
        } else {current[kind]=(current[kind]||0)+1; history.push(kind);}
      }
      localStorage.setItem(key,JSON.stringify(data));
      obs=data.observations?.[id] || {};
      feedback.textContent=choose('已保存','Saved'); paint();
    } catch {feedback.textContent=choose('保存失败','Could not save');}
  });
  return (pointId,refresh=false)=>{
    if (id!==pointId || refresh) {
      id=pointId; panel.open=false; feedback.textContent=''; note.value=''; obs={};
      try {const data=readStore(); obs=data.observations?.[id] || {}; note.value=data.notes?.[id] || '';}
      catch {feedback.textContent=choose('无法读取记录','Could not load records');}
    }
    paint();
  };
}

export function createTacticalPois({stage,scene,camera,invalidate,selectFloor,focusPosition,getLanguage,getFloorLabel,getFloorOffset,getLayer=()=>null,isMapPartVisible=()=>true,onLiftVisibilityChange,onSelectionChange,onTeleportNear=null}) {
  const tools = document.getElementById('tactical-tools');
  const filters = document.createElement('details');
  filters.id = 'tactical-filters';
  filters.setAttribute('name','darkwater-map-panels');
  const narrow = matchMedia('(max-width:640px)');
  filters.innerHTML = '<summary class="map-button"></summary><div class="poi-filter-panel"><div class="poi-search-wrap"><input type="search" class="poi-search"></div><div class="poi-results"></div><div class="poi-load-state" role="status" hidden></div><div class="poi-categories"></div><details class="poi-references"><summary></summary><div class="poi-guide-host"></div></details></div>';
  tools.append(filters);
  const summary = filters.querySelector('summary'), search = filters.querySelector('input[type=search]');
  const references=filters.querySelector('.poi-references'), guideHost=references.querySelector('.poi-guide-host');
  let guideLanguage;
  const results = filters.querySelector('.poi-results'), categories=filters.querySelector('.poi-categories');
  const sections={};
  for (const [id,section] of Object.entries(filterSections)) {
    const panel=document.createElement('details');
    panel.className='poi-category'; panel.dataset.category=id; panel.setAttribute('name','tactical-poi-category');
    panel.innerHTML='<summary><span></span><small></small></summary><div class="poi-options"></div>';
    categories.append(panel);
    sections[id]={...section,panel};
  }
  const loadState = filters.querySelector('.poi-load-state');
  function typePanel(kind) {
    const panel=document.createElement('details');
    panel.className='poi-subtypes poi-'+kind+'-types';
    panel.innerHTML='<summary></summary><div class="poi-options"></div>';
    return panel;
  }
  const doorPanel=typePanel('door'), facilityPanel=typePanel('facility'), boxPanel=typePanel('container');
  const hiddenPanel=document.createElement('details');
  hiddenPanel.className='poi-hidden-points';hiddenPanel.hidden=true;
  const rallyIssue=document.createElement('details');
  rallyIssue.className='poi-rally-notice';
  rallyIssue.innerHTML='<summary></summary><p></p><a target="_blank" rel="noopener noreferrer"></a>';
  references.before(hiddenPanel);references.append(rallyIssue);
  const pins = document.createElement('div'), detail = document.createElement('section');
  pins.id = 'tactical-pins'; stage.querySelector('canvas').after(pins);
  detail.id='tactical-poi-detail'; detail.hidden=true;
  detail.innerHTML='<strong></strong><button type="button">×</button><span class="poi-room"></span><small class="poi-coords"></small><p class="poi-note" hidden></p><section class="poi-boss-reward" hidden><p class="boss-investment"></p><b></b></section><div id="tactical-native-details-extra"></div>';
  const bossDetail=detail.querySelector('.poi-boss-reward');
  stage.append(detail);
  const extra=detail.querySelector('#tactical-native-details-extra');
  const journal=pointJournal(extra);
  const showTint=mountColorPicker(extra,choose,updateMarkers);
  const pair=document.createElement('button');
  pair.type='button'; pair.className='poi-pair'; pair.hidden=true;
  const neighbors=document.createElement('details');
  neighbors.className='poi-neighbors';
  extra.prepend(pair,neighbors);
  // Optional quick-travel action for the 3D-embedded map. Teleport happens only
  // after the user clicks this button; the parent chooses a walkable landing
  // with clearance, never the marker/prop coordinate itself.
  const teleportNear=document.createElement('button');
  teleportNear.type='button';teleportNear.id='tactical-teleport-near';teleportNear.className='poi-teleport';
  teleportNear.hidden=!onTeleportNear;
  teleportNear.title=choose('传送到这个地标附近的安全落脚点','Teleport near this landmark to a safe walkable spot');
  teleportNear.textContent=choose('传送到附近','Teleport nearby');
  let teleportSeq=0,teleportReset=0;
  function resetTeleportNear(){
    clearTimeout(teleportReset);
    teleportNear.disabled=false;
    teleportNear.textContent=choose('传送到附近','Teleport nearby');
    teleportNear.dataset.state='';
  }
  teleportNear.onclick=async()=>{
    if(!selected||!onTeleportNear||teleportNear.disabled)return;
    const seq=++teleportSeq,point=selected;
    clearTimeout(teleportReset);teleportNear.disabled=true;teleportNear.dataset.state='busy';
    teleportNear.textContent=choose('正在寻找安全落脚点…','Finding a safe spot…');
    const target={id:point.id,name:pointName(point),floor:point.floor,layer:point.layer,x:-point.world.x,y:point.world.y,z:point.world.z};
    let result;
    try{result=await onTeleportNear(target);}catch{result={ok:false,reason:'error'};}
    if(seq!==teleportSeq||selected?.id!==point.id)return;
    if(result?.ok)return; // the parent dismisses the overlay on success
    teleportNear.disabled=false;teleportNear.dataset.state='error';
    const messages={
      'no-safe-spot':choose('附近找不到安全的落脚点','No safe landing spot nearby'),
      'inactive':choose('角色现在不在漫游状态','Roaming is not active'),
      'invalid':choose('这个地标的位置无效','This landmark has no valid position'),
      'timeout':choose('传送超时，请重试','Teleport timed out. Try again'),
      'error':choose('传送失败，请重试','Teleport failed. Try again'),
    };
    teleportNear.textContent=messages[result?.reason]||choose('传送失败，请重试','Teleport failed. Try again');
    teleportReset=setTimeout(()=>{if(selected?.id===point.id&&seq===teleportSeq)resetTeleportNear();},3500);
  };
  extra.prepend(teleportNear);
  const hide=document.createElement('button');
  hide.type='button';hide.className='poi-hide-marker';
  detail.querySelector('#tactical-native-details-extra').append(hide);
  hide.onclick=()=>{if(selected)window.DUKEPointVisibility.hide('darkwater',selected.id);};
  window.addEventListener('atlaspersonalrestore',()=>{if(selected) journal(selected.id,true);});
  const pointTypes = Object.keys(groups).filter(key=>!(key in zoneColors));
  const prior = preference('duke.darkwater.tactical-point-types.v1',['spawn','exit','power','portal','boss_reward'],pointTypes);
  if (prior.has('portal')) prior.add('elevator');
  // Preserve explicit selections on upgrade. A fresh map only highlights shard candidates.
  const previous = preference('duke.darkwater.tactical-point-types.v2', prior, pointTypes);
  if (previous.has('boss_reward')) {
    try {
      if (['v1','v2'].some(v=>localStorage.getItem('duke.darkwater.tactical-point-types.'+v)!==null)) {
        previous.add('boss_encounter'); previous.add('boss_contract');
      }
    } catch { /* Keep the default selection without storage. */ }
  }
  const enabled = preference(pointKey,previous,pointTypes);
  const enabledZones = preference(zoneKey,[],Object.keys(zoneColors));
  const boxKey='duke.darkwater.tactical-containers.v3', boxKinds=Object.keys(boxTypes);
  const oldBoxes=preference('duke.darkwater.tactical-containers.v1',boxKinds,boxKinds);
  if (oldBoxes.has('container')) {
    oldBoxes.add('data_chassis'); oldBoxes.add('server_rack');
  }
  const priorBoxes=preference('duke.darkwater.tactical-containers.v2',oldBoxes,boxKinds);
  if (priorBoxes.has('container')) for (const type of Object.keys(extraBoxes)) priorBoxes.add(type);
  const boxes=preference(boxKey,priorBoxes,boxKinds);
  const facilityKey='duke.darkwater.tactical-facilities.v1', facilityKinds=Object.keys(facilityTypes);
  const facilities=preference(facilityKey,facilityKinds,facilityKinds);
  const doorKey='duke.darkwater.tactical-door-types.v1';
  const doors=preference(doorKey,Object.keys(doorTypes),Object.keys(doorTypes));
  const subfilters={
    facility:{panel:facilityPanel, labels:facilityTypes, active:facilities, key:facilityKey, controls:{}, type:pointSubtype},
    container:{panel:boxPanel, labels:boxTypes, active:boxes, key:boxKey, controls:{}, type:pointSubtype},
    door:{panel:doorPanel, labels:doorTypes, active:doors, key:doorKey, controls:{}, type:pointSubtype}
  };
  const checks = {}, markers = [], volumes = new Map();
  const visibleFloors = new Map();
  const pointById = new Map();
  let floor = null, activeLayer = null, offset = 0, data, pending, selected = null, lastFocus = null, epoch = 0;
  const vector = new THREE.Vector3();
  const pointName = p => getLanguage()==='en' ? p.nameEn : p.name;
  const routes=createRouteGuide({categories,filters,detail,pointById,choose,select});
  const submap=p=>submapLabel(p.layer,getLanguage()==='en');
  const planner=mountRoutePlanner({tools,detail,markers,stage,camera,pointById,visibleFloors,isMapPartVisible,
    select:(p,focus)=>{lastFocus=null;routes.reset();select(p,focus);},choose,pointName,roomName,submap,invalidate});
  const urlPoint = () => {
    const params = new URLSearchParams(location.search);
    return params.get('point') || params.get('marker') || '';
  };
  function writePoint(id) {
    const url = new URL(location.href);
    url.searchParams.delete('marker');
    if (!id || url.searchParams.get('point')!==id) url.searchParams.delete('landing');
    if (id) url.searchParams.set('point',id); else url.searchParams.delete('point');
    history.replaceState(history.state,'',url);
    onSelectionChange();
  }
  function closeDetails() {
    routes.reset();
    if (selected) writePoint(null);
    selected = null; lastFocus = null; detail.hidden=true;
    updateMarkers();
  }
  detail.querySelector('button').onclick=closeDetails;
  function roomName(p) {
    const {x,y,z}=p.world;
    const room=window.darkwaterRegions.roomAt(x,y+.5,z,p.layer);
    return room?.[getLanguage()==='en'?'en':'zh'] || '';
  }
  function showDetail() {
    if (!selected) { detail.hidden=true; return; }
    const p=selected, {x,y,z}=p.world;
    detail.querySelector('strong').textContent = pointName(p);
    const note=detail.querySelector('.poi-note');
    note.textContent=choose(p.note,p.noteEn)||'';note.hidden=!note.textContent;
    bossDetail.hidden=p.kind!=='boss_reward';
    detail.querySelector('.poi-battle-evidence')?.remove();
    const source=battleEvidence(p,getLanguage());
    if (source) note.after(source);
    const section=p.kind==='elevator' ? submap(p) : '';
    detail.querySelector('.poi-room').textContent = [p.floor+'F · '+getFloorLabel(p.floor),section,roomName(p)].filter(Boolean).join(' · ');
    if(!bossDetail.hidden){
      bossDetail.querySelector('.boss-investment').textContent=choose(...investmentCondition);
      bossDetail.querySelector('b').textContent=choose(...shardDropStatus);
      bossDetail.querySelector('.boss-rally-hint')?.remove();
      bossDetail.append(rallyContainerHint(getLanguage()));
    }
    detail.querySelector('.poi-coords').textContent = (p.approximate ? choose('区域参考点 · ','Area reference · ') : '')+'X '+x.toFixed(1)+' · Y '+y.toFixed(1)+' · Z '+z.toFixed(1);
    detail.querySelector('button').ariaLabel = choose('关闭点位','Close marker');
    const other=pointById.get(p.pairId);
    routes.show(p,other);
    pair.hidden=!other || window.DUKEPointVisibility.hidden('darkwater').has(other.id);
    if (!pair.hidden) {
      const action=p.canDepart===false ? choose('查看出发点','View departure') :
        other.canDepart===false ? choose('查看到达口','View arrival') : choose('查看另一端','View other end');
      pair.textContent=action+' · '+other.floor+'F '+submap(other)+' · '+pointName(other);
      pair.onclick=()=>select(other,true);
    } else pair.onclick=null;
    if (detail.dataset.point!==p.id || detail.hidden) {
      neighbors.hidden=true;
      neighborKey='';
      detail.scrollTop=0;
      teleportSeq++;
      resetTeleportNear();
    }
    teleportNear.hidden=!onTeleportNear;
    showTint(p); journal(p.id);
    detail.dataset.point=p.id; detail.hidden=false;
    planner.select(p);
  }
  function select(point,focus=false) {
    if (narrow.matches) filters.open=false;
    const hiddenByView=!isMapPartVisible(point.floor,point.layer);
    // In overview keep both ends in view until an explicit jump is requested.
    const overviewLift=floor==='all' && point.kind==='elevator' && !focus;
    if ((!overviewLift && point.floor !== floor) || (activeLayer && point.layer !== activeLayer) || hiddenByView) {
      writePoint(point.id);
      selectFloor(point.floor,{keepPoint:true,layer:activeLayer || hiddenByView ? point.layer : null});
      return;
    }
    selected = point; writePoint(point.id);
    showDetail();
    if ((focus || narrow.matches) && lastFocus !== point.id) {
      const worldPosition=({world:p,floor:level})=>new THREE.Vector3(-p.x,p.y*1.5+visibleFloors.get(level),p.z);
      const target=worldPosition(point);
      const other=point.kind==='elevator' && pointById.get(point.pairId);
      let maxZoom=Infinity;
      if (narrow.matches && other && isLiftVisible(other)) {
        // Fit both projected landings between the toolbar and the detail sheet.
        const end=worldPosition(other), gap=target.clone().project(camera).sub(end.clone().project(camera));
        const available=detail.getBoundingClientRect().top-tools.getBoundingClientRect().bottom;
        maxZoom=2*camera.zoom*Math.min(
          (stage.clientWidth-60)/(stage.clientWidth*Math.max(.001,Math.abs(gap.x))),
          Math.max(1,available-48)/(stage.clientHeight*Math.max(.001,Math.abs(gap.y))));
        target.lerp(end,.5);
      }
      focusPosition(target,narrow.matches ? detail : null,maxZoom); lastFocus=point.id;
    }
    updateMarkers(); invalidate();
  }
  function restoreSelection() {
    const id=urlPoint();
    if (!data) return;
    if (id && window.DUKEPointVisibility.hidden('darkwater').has(id)) {
      writePoint(null);closeDetails();return;
    }
    if (!id) {
      if (selected) {selected=null; lastFocus=null; showDetail(); updateMarkers();}
      return;
    }
    const point=data.find(p=>p.id===id);
    if (point && (!selected || selected.id!==id)) select(point,true);
  }
  // Keep the actual coordinates. When icons overlap, let the player select a covered marker.
  let neighborKey='';
  function showNeighbors(center) {
    const close=[];
    if (center) for (const {node,point,x,y} of markers) {
      if (node.hidden || point===selected || point.floor!==selected.floor) continue;
      const dx=center.x-x, dy=center.y-y;
      if (Math.abs(dx)<25 && Math.abs(dy)<25) close.push({point,d:dx*dx+dy*dy});
    }
    const key=[getLanguage(),selected?.id,...close.map(m=>m.point.id)].join('|');
    if (key===neighborKey) return;
    neighborKey=key;
    neighbors.replaceChildren();
    neighbors.open=false;
    neighbors.hidden=!close.length;
    if (!close.length) return;
    const title=document.createElement('summary');
    title.textContent=choose('重叠点位','Overlapping markers')+' · '+close.length;
    neighbors.append(title);
    for (const {point} of close.sort((a,b)=>a.d-b.d)) {
      const btn=document.createElement('button');
      btn.type='button';btn.dataset.id=point.id;
      btn.textContent=pointName(point)+' · '+(roomName(point)||point.floor+'F');
      btn.title=point.id;
      btn.onclick=()=>select(point,true);
      neighbors.append(btn);
    }
  }
  function isLiftEnabled(point) {
    return !window.DUKEPointVisibility.hidden('darkwater').has(point.id) &&
      (enabled.has('elevator') || selected?.id===point.id || selected?.pairId===point.id);
  }
  const isLiftVisible=point=>isMapPartVisible(point.floor,point.layer) && isLiftEnabled(point);
  function landingLabel(point) {
    const other=pointById.get(point.pairId);
    if (!other) return '';
    if (other.floor!==point.floor) return point.floor+'F';
    const letter=point.nameEn?.match(/\b(?:Platform|Elevator) ([A-Z])\b/)?.[1];
    if (!letter) return '';
    return letter+(point.world.y>other.world.y ? choose('上',' HI') : choose('下',' LO'));
  }
  function updateMarkers() {
    pins.replaceChildren(); markers.length=0;
    if (!data || !visibleFloors.size) return;
    const exits=document.createDocumentFragment();
    for (const p of data) {
      if(window.DUKEPointVisibility.hidden('darkwater').has(p.id))continue;
      const group=subfilters[p.kind];
      const visible=enabled.has(p.kind) && (!group || group.active.has(group.type(p)));
      if (!visibleFloors.has(p.floor) || (activeLayer && p.layer!==activeLayer) || !isMapPartVisible(p.floor,p.layer) ||
          (!visible && p.id!==selected?.id && !(p.kind==='elevator' && p.id===selected?.pairId))) continue;
      const node=document.createElement('button');
      node.type='button'; node.className='tactical-poi'; node.dataset.id=p.id; node.dataset.floor=p.floor;
      node.ariaLabel=node.title=floor==='all' ? pointName(p)+' · '+p.floor+'F' : pointName(p);
      node.setAttribute('aria-pressed',String(p.id===selected?.id));
      const tag=p.kind==='elevator' && landingLabel(p);
      if (tag) {
        node.textContent=tag;
        node.dataset.landing=tag;
        node.title=node.ariaLabel=pointName(p)+' · '+p.floor+'F · '+submap(p);
      } else node.innerHTML=window.DUKEMapSymbols.svg(p.type,p);
      const color=markerColor(p);
      if (selected?.kind==='elevator' && p.kind==='elevator') {
        node.dataset.liftFocus=p.id===selected.id ? 'selected' : p.id===selected.pairId ? 'paired' : 'muted';
      }
      node.dataset.kind=p.kind;
      node.dataset.type=p.type;
      node.style.setProperty('--poi-color',color);
      node.style.setProperty('--poi-bg',pinBackground(color));
      node.onclick=()=>select(p); (p.kind==='exit'?exits:pins).append(node);
      markers.push({node,point:p,position:new THREE.Vector3(-p.world.x,p.world.y*1.5+visibleFloors.get(p.floor),p.world.z)});
    }
    pins.append(exits);
    onLiftVisibilityChange?.();
    invalidate();
  }
  function update(onlyFloor) {
    if (!markers.length) {planner.update(onlyFloor);return;}
    const w=stage.clientWidth,h=stage.clientHeight;
    let center;
    for (const marker of markers) {
      const {node,position}=marker;
      vector.copy(position).project(camera);
      node.hidden=Boolean(onlyFloor && Number(node.dataset.floor)!==onlyFloor) || Math.abs(vector.x)>1.01 || Math.abs(vector.y)>1.01 || Math.abs(vector.z)>1;
      if (node.hidden) continue;
      marker.x=Math.round((vector.x+1)*w/2);
      marker.y=Math.round((1-vector.y)*h/2);
      node.style.transform='translate('+marker.x+'px,'+marker.y+'px) translate(-50%,-50%)';
      if (marker.point===selected) center=marker;
    }
    planner.update(onlyFloor);
    if (selected && !onlyFloor) showNeighbors(center);
  }
  function clearZones() {
    for (const group of volumes.values()) {
      scene.remove(group);
      for (const object of group.children) {object.geometry.dispose(); object.material.dispose();}
    }
    volumes.clear();
  }
  function visibleZones(kind, level) {
    if (!isMapPartVisible(level)) return [];
    const zones = window.darkwaterRegions.zoneShapes(kind,level);
    return zones.map(zone=>({...zone,shapes:zone.shapes.filter(shape=>shape.layers.some(
      id=>(!activeLayer || id===activeLayer) && isMapPartVisible(level,id)))}))
      .filter(zone=>zone.shapes.length);
  }
  function updateZones() {
    for (const [level,yOffset] of visibleFloors) {
      for (const kind of Object.keys(zoneColors)) {
        const key=level+'-'+kind;
        if (!volumes.has(key) && enabledZones.has(kind)) {
          const zones=visibleZones(kind,level);
          if (!zones.length) continue;
          const mesh=makeZone(zones.flatMap(zone=>zone.shapes),kind,yOffset);
          mesh.userData.zoneFloor=level;
          scene.add(mesh); volumes.set(key,mesh);
        }
        if (volumes.has(key)) volumes.get(key).visible=enabledZones.has(kind);
      }
    }
    invalidate();
  }
  function searchResults() {
    results.replaceChildren();
    const query=search.value.trim().toLowerCase();
    filters.classList.toggle('poi-searching',Boolean(query));
    if (!query || !data) return;
    const found=data.filter(p=>(!activeLayer || p.layer===activeLayer) && (floor!=='all' && p.floor!==floor || isMapPartVisible(p.floor,p.layer)) && !window.DUKEPointVisibility.hidden('darkwater').has(p.id) && [p.name,p.nameEn,p.id, ...(extraTypes[p.type]?.slice(0,2)||[]),
      ...(p.mapIconId===160716?['助战秘藏','Support Stash']:[]),
      ...(Object.hasOwn(bossGroups,p.kind)?[...bossGroups[p.kind],p.note,p.noteEn,roomName(p),p.sourceLabel,p.sourceLabelEn,
        ...(p.variants||[]).flatMap(v=>[v.name,v.nameEn]),
        ...(p.kind==='boss_reward'?['碎片怪','赭石碎片','shards']:[])]:[]),
      ...(p.kind==='elevator'?['电梯','elevator','lift',p.note,p.noteEn]:[])]
      .some(value=>value?.toLowerCase().includes(query)));
    const nameMatch = p=>Number([p.name,p.nameEn].some(s=>s?.toLowerCase().includes(query)));
    found.sort((a,b)=>nameMatch(b)-nameMatch(a)||Number(b.floor===floor)-Number(a.floor===floor));
    if (!found.length) { results.textContent=choose('未找到点位','No matching markers'); return; }
    for (const p of found) {
      const button=document.createElement('button'); button.type='button'; button.dataset.id=p.id;
      button.textContent=pointName(p)+' · '+['','1F','2F','3F'][p.floor];
      if (found.length>1) {
        const room=roomName(p);
        if (room) {
          const location=document.createElement('small');
          location.textContent=room;
          button.append(location);
        }
      }
      button.onclick=()=>select(p,true); results.append(button);
    }
  }
  function updateOptions() {
    routes.refresh();
    const hidden=window.DUKEPointVisibility.hidden('darkwater');
    const floorPoints=data?.filter(p=>!hidden.has(p.id) && visibleFloors.has(p.floor) && (!activeLayer || activeLayer===p.layer) && isMapPartVisible(p.floor,p.layer));
    for (const [kind,check] of Object.entries(checks)) {
      const isZone=kind in zoneColors;
      const count=isZone
        ? [...visibleFloors.keys()].reduce((total,level)=>total+visibleZones(kind,level).length,0)
        : floorPoints?.filter(p=>p.kind===kind).length;
      check.count.textContent=data ? String(count??0) : '…'; check.input.disabled=!data || !count;
      check.input.checked=(isZone ? enabledZones : enabled).has(kind);
      check.label.textContent=choose(...groups[kind]);
    }
    for (const [kind,group] of Object.entries(subfilters)) {
      for (const [type,check] of Object.entries(group.controls)) {
        const count=floorPoints?.filter(p=>p.kind===kind && group.type(p)===type).length;
        check.input.checked=enabled.has(kind) && group.active.has(type);
        check.input.disabled=!count;
        check.label.textContent=choose(...group.labels[type]);
        check.count.textContent=data ? String(count??0) : '…';
      }
      checks[kind].input.indeterminate=enabled.has(kind) && group.active.size!==Object.keys(group.labels).length;
    }
    for (const section of Object.values(sections)) {
      const available=section.kinds.map(kind=>checks[kind].input).filter(input=>!input.disabled);
      const checked=available.filter(input=>input.checked).length;
      section.panel.querySelector('summary small').textContent=!data ? '…' : !available.length ? choose('本层无','None here') :
        choose('已选 '+checked+'/'+available.length,checked+'/'+available.length+' on');
    }
    window.DUKEPointVisibility.renderList(hiddenPanel,'darkwater',data||[]);
  }
  function appendFilterLabel(row,input,label,count,type) {
    row.append(input);
    if (Object.hasOwn(bossGroups,type)||type==='elevator'||extraTypes[type]||window.DUKEMapSymbols.nativeIcon(type)) row.insertAdjacentHTML('beforeend',window.DUKEMapSymbols.svg(type));
    row.append(label,count);
  }
  for (const section of Object.values(sections)) for (const kind of section.kinds) {
    const row=document.createElement('label'), input=document.createElement('input'), label=document.createElement('span'), count=document.createElement('small');
    input.type='checkbox'; input.value=kind;
    const options=section.panel.querySelector('.poi-options'), sub=subfilters[kind];
    appendFilterLabel(row,input,label,count,kind);
    if (sub) {
      const line=document.createElement('div');line.className='poi-with-types';
      line.append(row,sub.panel);options.append(line);
    } else options.append(row);
    checks[kind]={input,label,count};
    input.onchange=()=>{
      const zone=kind in zoneColors, set=zone?enabledZones:enabled;
      if (input.checked) set.add(kind); else set.delete(kind);
      const group=subfilters[kind];
      if (group && input.checked) {
        for (const type of Object.keys(group.labels)) group.active.add(type);
        store(group.key,group.active);
      }
      store(zone?zoneKey:pointKey,set);
      updateOptions();
      if (zone) updateZones(); else {
        if (!input.checked && selected?.kind===kind) closeDetails();
        else updateMarkers();
      }
    };
  }
  for (const [kind,group] of Object.entries(subfilters)) {
    for (const type of Object.keys(group.labels)) {
      const row=document.createElement('label'), input=document.createElement('input');
      const label=document.createElement('span'), count=document.createElement('small');
      input.type='checkbox';input.value=(kind==='container'?'box-':kind+'-')+type;
      if (kind==='container') input.dataset.box=type;
      appendFilterLabel(row,input,label,count,kind==='door'?'door_'+type:type);
      group.panel.querySelector('div').append(row);
      group.controls[type]={input,label,count};
      input.onchange=()=>{
        if (!enabled.has(kind)) group.active.clear();
        if (input.checked) group.active.add(type); else group.active.delete(type);
        if (group.active.size) enabled.add(kind); else enabled.delete(kind);
        store(pointKey,enabled);store(group.key,group.active);
        if (!input.checked && selected?.kind===kind && group.type(selected)===type) closeDetails();
        else updateMarkers();
        updateOptions();
      };
    }
  }
  window.addEventListener('mapvisibilitychange',({detail:map})=>{
    if(map && map!=='darkwater')return;
    if(selected && window.DUKEPointVisibility.hidden('darkwater').has(selected.id))closeDetails();
    updateMarkers();updateOptions();searchResults();showDetail();planner.refresh();
  });
  function setLanguage() {
    const lang = getLanguage();
    if (guideLanguage !== lang) {
      mountAuthorGuide(guideHost,lang);
      guideLanguage = lang;
    }
    summary.textContent=choose('点位筛选','Map markers');
    references.querySelector('summary').textContent=choose('攻略与公告','Guides & notices');
    for (const section of Object.values(sections)) section.panel.querySelector('summary span').textContent=choose(...section.title);
    rallyIssue.querySelector('summary').textContent=choose('黑水基地 · 12 月 16 日修复','Darkwater · Dec 16 fixes');
    rallyIssue.querySelector('p').textContent=choose('12 月 16 日已修复黑水基地开局异常受击、委托「中层7号样本收押区」钥匙卡用后未消耗、恶噪迷障未消除和使用异体技后传送错位的问题。高危拉力调查成就「梭哈是一种智慧」达标后不解锁的问题已于 12 月 9 日修复。','The Dec 16 update fixed unexpected attacks at the start of a Darkwater run, the unconsumed Sample Containment Area 7 commission keycard, lingering Cacophony barriers and incorrect teleports after Alter Skills. The High-Risk Rally Exploration achievement “Going All In Is a Kind of Wisdom” was fixed on Dec 9.');
    const issueSource=rallyIssue.querySelector('a');
    issueSource.textContent=choose('官方公告 ↗','Official notice ↗');issueSource.href=choose('https://www.miyoushe.com/zzz/article/79947635','https://www.hoyolab.com/article/47628017');
    for (const [kind,group] of Object.entries(subfilters)) {
      const toggle=group.panel.querySelector('summary');
      toggle.textContent=choose('细分','Types');
      toggle.ariaLabel=toggle.title=choose(groups[kind][0]+'细分',groups[kind][1]+' by type');
    }
    hide.textContent=choose('隐藏此点位','Hide this marker');
    search.placeholder=search.ariaLabel=choose('搜索点位','Search markers');
    if (!loadState.hidden) loadState.querySelector('button').textContent=choose('重新加载点位','Retry markers');
    updateOptions(); searchResults(); showDetail(); updateMarkers(); planner.refresh();
  }
  function clear() {
    epoch++; floor=null; activeLayer=null; selected=null; lastFocus=null;
    visibleFloors.clear();planner.clear();
    filters.hidden=true; detail.hidden=true; pins.replaceChildren(); markers.length=0;
    clearZones();
  }
  async function setFloor(next,yOffset=0) {
    const layer = next==='all' ? null : getLayer();
    const distinct=next!==floor || yOffset!==offset || layer!==activeLayer;
    if (distinct) clear();
    floor=next; activeLayer=layer; offset=yOffset;
    if (floor==='all') {
      for (const level of [1,2,3]) visibleFloors.set(level,getFloorOffset(level));
    } else {
      visibleFloors.set(floor,offset);
    }
    filters.hidden=false;
    if (!distinct && data) { restoreSelection(); return; }
    const version=epoch;
    loadState.hidden=true;
    try {
      pending ??= Promise.all([readPoints(),window.darkwaterRegions.load()])
        .then(([points])=>points).catch(error=>{pending=null; throw error;});
      data=await pending;
      if (version!==epoch) return;
      if (!pointById.size) for (const point of data) pointById.set(point.id,point);
      updateOptions(); updateMarkers(); updateZones(); searchResults(); restoreSelection();
      planner.ready();
    } catch {
      if (version!==epoch) return;
      const retry=document.createElement('button');
      retry.type='button'; retry.textContent=choose('重新加载点位','Retry markers');
      retry.onclick=()=>setFloor(floor,offset);
      loadState.replaceChildren(retry); loadState.hidden=false;
    }
  }
  search.addEventListener('input',searchResults);
  filters.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !event.defaultPrevented && !event.target.closest('dialog[open]')) {
      event.preventDefault();event.stopPropagation();
      if (search.value && event.target===search) {search.value='';searchResults();}
      else {filters.open=false;summary.focus();}
    }
  });
  clear(); setLanguage();
  function refreshVisibility() {
    if (selected && !isMapPartVisible(selected.floor,selected.layer)) closeDetails();
    clearZones(); updateZones(); updateOptions(); updateMarkers(); searchResults(); showDetail();
  }
  return {clear,setFloor,update,setLanguage,restoreSelection,refreshVisibility,isLiftVisible,isLiftEnabled,get selected(){return selected;}};
}
