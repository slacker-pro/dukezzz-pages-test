import * as THREE from 'three';
import {normalizeSketches, simplifySketchPoints, createSketchEraser, applySketchErase, drawEraserCursor, withSketchWrite, SKETCH_LIMITS} from './map-sketch-data.js?v=20261210-map-update-1';

const store = 'bagel-atlas-local-v1';
const inkPreference='duke.darkwater.drawing-color.v1';
const safeColor = value => /^#[\da-f]{6}$/i.test(value) ? value : '#ffb65e';
const symbols=window.DUKEMapSymbols;
const words = {
  title:['我的标记与手绘','My markers & drawings'], add:['添加标记','Add marker'], drawingTools:['标注与绘图','Draw & mark'], draw:['手绘路线','Draw a route'], arrow:['直线箭头','Straight arrow'],
  chooseFloor:['进入楼层后可添加标记和绘制路线。','Open a floor to place markers and draw routes.'], showSection:['勾选至少一张分图后可绘制。','Show at least one section to draw.'],
  empty:['暂无个人记录','No personal records yet'], strokes:['笔手绘','strokes'],
  undo:['撤销','Undo'], clear:['全部撤销','Undo all'], cancel:['取消','Cancel'], finish:['完成','Done'], save:['保存','Save'], remove:['删除','Delete'],
  marker:['个人标记','Personal marker'], name:['名称','Name'], note:['备注','Note'], color:['颜色','Color'], type:['类型','Type'],
  ink:['路线颜色','Line color'], moveTap:['点选本层的新位置，然后保存','Tap a new position on this floor, then save'],
  pinHint:['点击编辑，拖动可在本层移动','Select to edit or drag to move on this floor'],
  move:['移动位置','Move marker'], tap:['点击地图放置标记','Tap the map to place the marker'], stroke:['拖动绘制路线，松开后可继续画下一笔','Drag to draw a route. Release to save, then draw the next one.'],
  dragArrow:['在同一分图的表面拖出箭头，松开后可继续画下一支','Drag across a surface in one map section. Release to save, then draw another.'],
  arrowStart:['请在可见分图的地面或平台上起笔','Start on a visible floor or platform.'],
  arrowEnd:['请在起点所在分图的地面或平台上松开','Release on a floor or platform in the same section as the start.'],
  erase:['橡皮擦','Eraser'],eraseHint:['点按或拖动擦除局部路线，碰到直线箭头会擦除整支','Tap or drag to erase part of a route. Touch an arrow to erase it.'],
  changed:['路线已在其他页面更改','This route changed in another tab'],
  markerChanged:['其他页面已更改或删除这个标记，本次未保存。请先复制需要保留的内容，再重新打开标记。','This marker changed or was deleted in another tab. Your edits were not saved. Copy what you need, then reopen the marker.'],
  failed:['无法保存个人记录','Could not save personal data'], loading:['无法读取楼层坐标，点按钮重试','Floor coordinates unavailable. Select the tool to retry.'],
  teleportNear:['传送到附近','Teleport nearby'], teleportBusy:['正在寻找安全落脚点…','Finding a safe spot…'],
  teleportNoSpot:['附近找不到安全的落脚点','No safe landing spot nearby'], teleportInactive:['角色现在不在漫游状态','Roaming is not active'],
  teleportTimeout:['传送超时，请重试','Teleport timed out. Try again'], teleportFailed:['传送失败，请重试','Teleport failed. Try again']
};
function element(tag, parent, attributes={}) {
  const node = document.createElement(tag);
  Object.assign(node,attributes);
  parent.append(node);
  return node;
}
function readStore() {
  const data = JSON.parse(localStorage.getItem(store) || '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid personal data');
  return data;
}
function sublayerPoint(slice,x,z) {
  return {x:.5+(-x-slice.centerX)*slice.scale/slice.width, y:.5-(z-slice.centerZ)*slice.scale/slice.height};
}
// Legacy drawings have X/Z and a sublayer. Sample the walkable face nearest that
// sublayer's centre, indexing triangles once so long drawings do not stall a floor change.
function floorHeightLookup(mesh) {
  mesh.updateWorldMatrix(true,false);
  const {position} = mesh.geometry.attributes, indices = mesh.geometry.index.array, cells = new Map();
  const vertices = Array.from({length:position.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld));
  const normal = new THREE.Vector3(), cell = value=>Math.floor(value/10);
  for(let i=0;i<indices.length;i+=3){
    const face=[vertices[indices[i]],vertices[indices[i+1]],vertices[indices[i+2]]];
    if(THREE.Triangle.getNormal(...face,normal).y<=.2)continue;
    const xs=face.map(p=>p.x), zs=face.map(p=>p.z);
    for(let x=cell(Math.min(...xs));x<=cell(Math.max(...xs));x++){
      for(let z=cell(Math.min(...zs));z<=cell(Math.max(...zs));z++){
        const key=x+','+z;
        if(!cells.has(key))cells.set(key,[]);
        cells.get(key).push(face);
      }
    }
  }
  const ray = new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,-1,0)), at = new THREE.Vector3();
  return (x,z,low,high)=>{
    const mid=(low+high)/2;
    let nearest=mid, distance=Infinity;
    ray.origin.set(x,high+.35,z);
    for(const face of cells.get(cell(x)+','+cell(z))||[]){
      if(!ray.intersectTriangle(...face,false,at) || at.y<low-.35)continue;
      const d=Math.abs(mid-at.y);
      if(d<distance){nearest=at.y;distance=d;}
    }
    return nearest;
  };
}

export function createPersonalMapTools({stage,camera,getLanguage,getFloorMesh,getFloorSurfaces,getFloorOffset,getLayer,isMapPartVisible,selectFloor,canvas,invalidate,arrows,onTeleportNear=null}) {
  const shortcuts=document.querySelector('#tactical-actions .tactical-personal-shortcuts');
  const menu=element('details',shortcuts,{id:'tactical-drawing-menu',name:'darkwater-map-panels'});
  const strings = [];
  const t = key => words[key][getLanguage()==='en' ? 1 : 0];
  const label = (node,key) => {strings.push([node,key]);node.textContent=t(key);return node;};
  const button = (parent,key,fn) => {
    const node=label(element('button',parent,{type:'button'}),key);
    node.addEventListener('click',fn);return node;
  };
  const trigger=label(element('summary',menu,{className:'map-button'}),'drawingTools');
  const panel=element('div',menu,{className:'tactical-drawing-panel'});
  const tools=element('div',panel,{className:'tactical-drawing-grid'});
  const markerTool=button(tools,'add',()=>toggleMode('marker'));
  const routeTool=button(tools,'draw',()=>toggleMode('draw'));
  const arrowTool=button(tools,'arrow',()=>toggleMode('arrow'));
  const eraseTool=button(tools,'erase',()=>toggleMode('erase'));
  eraseTool.dataset.tool='erase';
  const inkLabel=element('label',tools,{className:'tactical-ink'});
  const ink=element('input',inkLabel,{type:'color',value:safeColor(null)});
  label(element('span',inkLabel),'ink');
  try{ink.value=safeColor(localStorage.getItem(inkPreference));}catch{/* The current color also works without storage. */}
  ink.onchange=()=>{try{localStorage.setItem(inkPreference,ink.value);}catch{/* Keep using the selected color in this tab. */}};
  const undo=button(tools,'undo',()=>removeStrokes(false));
  const clearButton=button(tools,'clear',()=>removeStrokes(true));
  for(const [node,tool] of [[markerTool,'marker'],[routeTool,'draw'],[arrowTool,'arrow'],[undo,'undo'],[clearButton,'clear']])node.dataset.tool=tool;
  const floorHint=element('p',panel,{className:'tactical-drawing-hint'});
  label(element('h3',panel),'title');
  const list=element('div',panel,{className:'tactical-note-list'});
  function placeMenu() {
    if(!menu.open)return;
    const anchor=panel.offsetParent?.getBoundingClientRect(), area=stage.getBoundingClientRect();
    if(!anchor)return;
    const viewportLeft=Math.max(area.left+8,Math.min(anchor.left,area.right-8-panel.offsetWidth));
    panel.style.left=(viewportLeft-anchor.left)+'px';panel.style.maxHeight=Math.max(76,anchor.top-area.top-12)+'px';
  }
  menu.addEventListener('toggle',placeMenu);
  new ResizeObserver(placeMenu).observe(shortcuts.parentElement);
  window.addEventListener('resize',placeMenu);
  document.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;},true);
  menu.addEventListener('focusout',event=>{if(event.relatedTarget&&!menu.contains(event.relatedTarget))menu.open=false;});
  const message=element('div',stage,{className:'tactical-note-message',hidden:true});
  message.setAttribute('role','status');
  const status=element('span',message);
  const exitTool=button(message,'cancel',cancelMode);

  const overlay=element('canvas',stage,{className:'tactical-note-canvas'});
  overlay.setAttribute('aria-hidden','true');
  const context=overlay.getContext('2d');
  const pins=element('div',stage,{className:'tactical-note-pins'});
  const dialog=element('dialog',stage,{className:'tactical-note-dialog'});
  const form=element('form',dialog);
  label(element('h2',form),'marker');
  const field=(key,tag,props={})=>{
    const row=element('label',form);label(element('span',row),key);return element(tag,row,props);
  };
  const name=field('name','input',{maxLength:80,required:true}), note=field('note','textarea',{maxLength:2000});
  const type=field('type','select'), color=element('input',form,{type:'color'});
  const kindPicker=symbols.personalKindPicker(type,color);
  const feedback=element('small',form,{role:'alert'});
  const actions=element('div',form,{className:'tactical-note-actions'});
  const remove=button(actions,'remove',()=>{
    if(original)saveMarker(editing.id,null,original);
  });
  const move=button(actions,'move',()=>{const point=edited();dialog.close();void begin('marker',point);});
  const teleportButton=button(actions,'teleportNear',()=>{void teleportMarkerNear();});
  teleportButton.hidden=!onTeleportNear;
  button(actions,'cancel',()=>dialog.close());
  label(element('button',actions,{type:'submit'}),'save');
  let floor=null, slices=[], meta, load, editing=null, original=null, mode='', moving=null, draft=null, pointer=null, lastScreen=null;
  const activeSlices=data=>data.filter(s=>isMapPartVisible(s.group,s.id));
  const editScope=()=>getLayer() || (Number.isInteger(floor) && meta && slices.length<meta.filter(s=>s.group===floor).length
    ? slices.map(s=>s.id).join('+') : floor);
  let pinDrag=null,markerTap=null,pendingMarkerClick=null;
  let markers=[], paths=[], pendingPin=null, painted=false, toolVersion=0;
  // Older saved drawings remain undoable on load. A new stroke from a sibling tab is its own edit.
  const undoable=new Set(),editHistory=new Map();
  let eraser=null;
  function history(level){
    if(!editHistory.has(level))editHistory.set(level,[]);
    return editHistory.get(level);
  }
  function record(level,action){
    const stack=history(level);stack.push(action);if(stack.length>50)stack.shift();
  }
  function rememberSavedStrokes(){
    try{undoable.clear();editHistory.clear();for(const s of normalizeSketches(readStore().sketches))undoable.add(s.id);}
    catch{setMessage('failed');}
  }
  rememberSavedStrokes();
  const positions=new Map(), heights=new Map();
  const ray=new THREE.Raycaster(), clip=new THREE.Vector2(), projected=new THREE.Vector3();
  const down=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,.04);
  const surfaceNormals=new Map();
  function normalAt(point,level) {
    const key=[level,point.x,point.y,point.z].join('/');
    if(!surfaceNormals.has(key)){
      down.ray.origin.copy(point);down.ray.origin.y+=.02;
      const hit=down.intersectObjects(getFloorSurfaces(level),false).find(hit=>hit.face.normal.y>.2);
      surfaceNormals.set(key,hit?.face.normal.clone());
    }
    return surfaceNormals.get(key);
  }
  function arrowNormal(start,end) {
    return start&&end ? start.clone().add(end).normalize() : start||end;
  }
  function drawing() {return mode==='draw' || mode==='arrow';}
  function setMessage(key) {
    message.hidden=!key;
    const hint=key ? t(key) : '';
    if(status.textContent!==hint)status.textContent=hint;
    exitTool.textContent=t(drawing()?'finish':'cancel');
  }
  const modeHint={marker:'tap',draw:'stroke',arrow:'dragArrow',erase:'eraseHint'};
  function syncToolButtons() {
    trigger.classList.toggle('drawing-active',Boolean(mode));
    markerTool.setAttribute('aria-pressed',String(mode==='marker'));
    routeTool.setAttribute('aria-pressed',String(mode==='draw'));
    arrowTool.setAttribute('aria-pressed',String(mode==='arrow'));
    eraseTool.setAttribute('aria-pressed',String(mode==='erase'));
  }
  function toggleMode(next) {
    menu.open=false;trigger.focus({preventScroll:true});
    if(mode===next)stop();
    else void begin(next);
  }
  function cancelMode() {
    const point=moving;stop();
    if(point){open(point,original);move.focus();}else trigger.focus({preventScroll:true});
  }
  function clearGesture() {
    const owned=pointer;pointer=null;markerTap=null;
    if(owned!==null && overlay.hasPointerCapture(owned))overlay.releasePointerCapture(owned);
    eraser=null;draft=null;lastScreen=null;invalidate();
  }
  function stop() {
    toolVersion++;
    clearGesture();pendingMarkerClick=null;moving=null;mode='';syncToolButtons();overlay.classList.remove('editing');setMessage();
  }
  function commit(fn) {
    try {const data=readStore();if(fn(data)===false)return false;localStorage.setItem(store,JSON.stringify(data));return true;}
    catch {setMessage('failed');return false;}
  }
  function removeStrokes(all) {
    if(!Number.isInteger(floor))return;
    const level=editScope(),stack=history(level);
    while(stack.at(-1)?.id&&!paths.some(p=>p.id===stack.at(-1).id))stack.pop();
    const latest=stack.at(-1);
    if(!all&&latest?.changes){if(!drawing())stop();editStrokes(level,latest.changes,true);return;}
    const removable=all?paths:latest?paths.filter(p=>p.id===latest.id):paths.filter(stroke=>undoable.has(stroke.id)).slice(-1);
    const ids=new Set(removable.map(stroke=>stroke.id));if(!ids.size)return;
    if(all){
      const name=[document.querySelector('#floor-switcher [aria-pressed="true"]').textContent,
        getLayer() && document.querySelector('#tactical-sublayer option:checked')?.text].filter(Boolean).join(' · ');
      const prompt=getLanguage()==='en'
        ? `Remove all ${ids.size} drawing strokes on ${name}?`
        : `撤销「${name}」的全部 ${ids.size} 笔手绘？`;
      if(!window.confirm(prompt))return;
    }
    const layersOnFloor=new Set(slices.map(slice=>slice.id));
    if(!drawing())stop();
    withSketchWrite(()=>{
      if(commit(data=>{
        data.sketches=(data.sketches||[]).filter(s=>
          !(s.map==='darkwater'&&layersOnFloor.has(s.layer)&&ids.has(s.id)));
      })){for(const id of ids)undoable.delete(id);if(all)stack.length=0;else if(latest===stack.at(-1))stack.pop();refresh();}
    });
  }
  function editStrokes(level,changes,reverse=false){
    withSketchWrite(()=>{
      let conflict=false;
      const ok=commit(data=>{
        const current=normalizeSketches(data.sketches,{strict:true});
        const next=applySketchErase(current,changes,reverse);
        if(!next){conflict=true;throw Error('Concurrent drawing edit');}
        data.sketches=normalizeSketches(next,{strict:true});
      });
      if(!ok){if(conflict)setMessage('changed');return;}
      if(reverse)history(level).pop();else record(level,{changes});
      refresh();
    });
  }
  function edited() {
    const point={...editing,label:name.value.trim(),note:note.value.trim(),color:color.value,type:type.value};
    if(!original||type.value!==(original.type||'custom'))point.useTypeIcon=true;
    return point;
  }
  function markerFields(p,note=p.note) {
    return {...p,note:note||'',color:safeColor(p.color),type:p.type||'custom'};
  }
  function saveMarker(id,changes,saved,drag=false) {
    // Serialize with drawings and sheet edits, which share this storage record.
    const source=editing;
    withSketchWrite(()=>{
      if(!drag&&(!dialog.open||editing!==source))return;
      let conflict=false;
      const ok=commit(data=>{
        const all=data.custom??=[],previous=all.find(p=>p.id===id);
        if(!saved)conflict=!!previous;
        else if(!previous||previous.map!==saved.map)conflict=true;
        else{
          const before=markerFields(saved),now=markerFields(previous,data.notes?.[id]??previous.note);
          if(!changes)conflict=JSON.stringify(now)!==JSON.stringify(before);
          else{
            // Other fields may be merged. A position is a single edit, even on a different layer.
            const position=['x','y','layer','coordinateSpace'];
            const moved=position.some(k=>Object.hasOwn(changes,k));
            const keys=moved?[...Object.keys(changes),...position]:Object.keys(changes);
            conflict=keys.some(k=>now[k]!==before[k]&&now[k]!==changes[k]);
          }
        }
        if(conflict)return false;
        if(!changes){
          data.custom=all.filter(p=>p.id!==id);
          if(data.notes)delete data.notes[id];
          if(data.observations)delete data.observations[id];
          if(data.routes?.darkwater)data.routes.darkwater=data.routes.darkwater.filter(p=>p!==id);
        }else{
          if(previous)Object.assign(previous,changes);else all.push({...changes,id});
          if(Object.hasOwn(changes,'note'))(data.notes||={})[id]=changes.note;
        }
      });
      if(!ok){
        const key=conflict?'markerChanged':'failed';
        if(drag)setMessage(key);else feedback.textContent=t(key);
        return;
      }
      if(!drag)dialog.close();
      refresh();
    });
  }
  function open(point,saved=point) {
    menu.open=false;stop();editing=point;original=saved;feedback.textContent='';
    name.value=point.label||'';note.value=point.note||'';color.value=safeColor(point.color);
    type.querySelector('[data-legacy]')?.remove();
    if(point.type && !Object.hasOwn(symbols.personalKinds,point.type)){
      const original=new Option(point.type,point.type);
      original.dataset.legacy='';type.add(original);
    }
    type.value=point.type || 'custom';
    kindPicker.reset(!saved);
    remove.hidden=move.hidden=!saved;
    teleportButton.hidden=!onTeleportNear||!saved;
    dialog.showModal();name.focus();
  }
  let teleportBusy=false;
  async function teleportMarkerNear() {
    if(!onTeleportNear||teleportBusy||!editing)return;
    const slice=slices.find(item=>item.id===editing.layer);
    if(!slice){feedback.textContent=t('teleportFailed');return;}
    const world=mapPosition(editing,slice);
    const target={id:editing.id||'',name:name.value.trim()||editing.label||t('marker'),layer:editing.layer,floor:slice.group,
      x:world.x,y:(world.y-.12-getFloorOffset(slice.group))/1.5,z:world.z};
    feedback.textContent='';
    teleportBusy=true;teleportButton.disabled=true;teleportButton.textContent=t('teleportBusy');
    let result;
    try{result=await onTeleportNear(target);}catch{result={ok:false,reason:'error'};}
    teleportBusy=false;teleportButton.disabled=false;teleportButton.textContent=t('teleportNear');
    if(result?.ok)return; // the parent dismisses the whole exploration overlay on success
    const key=result?.reason==='no-safe-spot'?'teleportNoSpot':result?.reason==='inactive'?'teleportInactive':
      result?.reason==='timeout'?'teleportTimeout':'teleportFailed';
    feedback.textContent=t(key);
  }
  form.onsubmit=event=>{
    event.preventDefault();const point=edited();if(!point.label)return;
    let changes=point;
    if(original){
      // Apply only this edit, including for older records without explicit colors or notes.
      const before=markerFields(original);
      changes=Object.fromEntries(Object.entries(point).filter(([key,value])=>value!==before[key]));
    }
    saveMarker(point.id,changes,original);
  };
  async function layers() {
    if(!load)load=fetch('research/darkwater-minimap-3.4.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json();})
      .then(data=>meta=data.layers).catch(e=>{load=null;throw e;});
    return load;
  }
  async function begin(next,point=null) {
    if(!Number.isInteger(floor))return;
    stop();mode=next;moving=point;syncToolButtons();
    menu.open=false;
    const version=toolVersion;
    try {await layers();} catch {
      if(version===toolVersion){stop();setMessage('loading');}
      return;
    }
    if(version!==toolVersion)return;
    slices=activeSlices(meta);
    overlay.classList.add('editing');
    setMessage(moving?'moveTap':modeHint[mode]);
  }
  function mapPosition(point,slice) {
    const key=slice.id+'/'+point.x+'/'+point.y;
    if(positions.has(key))return positions.get(key);
    const x=-(slice.centerX+(point.x-.5)*slice.width/slice.scale);
    const z=slice.centerZ-(point.y-.5)*slice.height/slice.scale;
    const offset=getFloorOffset(slice.group);
    const low=slice.minY*1.5+offset, high=slice.maxY*1.5+offset;
    if(!heights.has(slice.group)) {
      const mesh=getFloorMesh(slice.group);
      if(mesh)heights.set(slice.group,floorHeightLookup(mesh));
    }
    const heightAt=heights.get(slice.group);
    const y=heightAt ? heightAt(x,z,low,high) : (low+high)/2;
    const result=new THREE.Vector3(x,y+.12,z);positions.set(key,result);return result;
  }
  function refresh() {
    markers=[];paths=[];list.replaceChildren();pins.replaceChildren();undo.disabled=clearButton.disabled=true;
    if(!floor||!slices.length){invalidate();return;}
    const records=new Map(slices.map(s=>[s.id,s]));
    try {
      const data=readStore();
      markers=(data.custom||[]).filter(p=>p.map==='darkwater' && records.has(p.layer) && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map(p=>({...p,note:data.notes?.[p.id]??p.note}));
      paths=normalizeSketches(data.sketches).filter(s=>s.map==='darkwater' && records.has(s.layer)).map(s=>{
        const slice=records.get(s.layer),offset=getFloorOffset(slice.group);
        const points=s.view==='tactical' ? s.points.map(p=>new THREE.Vector3(p.x,p.y+offset,p.z)) : s.points.map(p=>mapPosition(p,slice));
        const normal=s.shape==='arrow' ? arrowNormal(normalAt(points[0],slice.group),normalAt(points[1],slice.group)) : null;
        return {id:s.id,stroke:s,floor:slice.group,color:s.color,width:s.width,shape:s.shape,points,normal};
      });
    } catch {setMessage('failed');}
    for(const point of markers){
      const slice=records.get(point.layer);
      const select=()=>{
        if(floor===slice.group) {open(point);return;}
        pendingPin={id:point.id,floor:slice.group};
        selectFloor(slice.group);
      };
      const markerButton=element('button',pins,{type:'button',textContent:point.label,className:'personal-map-pin'});
      markerButton.style.setProperty('--pin-color',safeColor(point.color));
      markerButton.dataset.markerId=point.id;markerButton.dataset.floor=slice.group;markerButton.title=t('pinHint');
      // The pin layer handles physical pointers. A drag/cancellation can still emit a native click.
      markerButton.onclick=event=>{if(!event.detail)select();};markerButton._position=mapPosition(point,slice);
      const title=floor==='all' ? slice.group+'F · '+point.label : point.label;
      const listButton=element('button',list,{type:'button',textContent:title,onclick:select});
      if(point.useTypeIcon===true){
        const icon=document.createElement('span');icon.className='personal-pin-icon';icon.innerHTML=symbols.svg(point.type,point);
        markerButton.classList.add('has-type-icon');markerButton.dataset.kind=point.type;
        markerButton.prepend(icon);listButton.prepend(icon.cloneNode(true));
      }
    }
    if(floor==='all'){
      for(const group of new Set(paths.map(p=>p.floor))){
        const count=paths.filter(p=>p.floor===group).length;
        const unit=getLanguage()==='en' && count===1 ? 'stroke' : t('strokes');
        element('button',list,{type:'button',textContent:group+'F · '+count+' '+unit,onclick:()=>selectFloor(group)});
      }
    }
    if(floor!=='all' && paths.length) {
      const unit=getLanguage()==='en' && paths.length===1 ? 'stroke' : t('strokes');
      element('small',list,{textContent:paths.length+' '+unit});
    }
    if(!markers.length && !paths.length)element('small',list,{textContent:t('empty')});
    undo.disabled=!history(editScope()).some(action=>action.changes||paths.some(s=>s.id===action.id))&&!paths.some(stroke=>undoable.has(stroke.id));clearButton.disabled=!paths.length;invalidate();
  }
  function updateArrows(onlyFloor) {
    const visible=paths.filter(path=>path.shape==='arrow' && (!onlyFloor || path.floor===onlyFloor)
      && (onlyFloor || !eraser?.pieces(path.id,path.points)));
    if(!onlyFloor && draft?.shape==='arrow' && draft.points.length===2)visible.push(draft);
    arrows.update(visible,camera,canvas.clientHeight);
  }
  function update(onlyFloor) {
    if(!painted && !pins.childElementCount && !paths.length && !draft && !eraser)return;
    if(overlay.width!==canvas.clientWidth)overlay.width=canvas.clientWidth;
    if(overlay.height!==canvas.clientHeight)overlay.height=canvas.clientHeight;
    const {width,height}=overlay;
    const preview=onlyFloor?null:eraser;
    if(painted)context.clearRect(0,0,width,height);
    painted=Boolean(paths.length||draft||eraser);
    const project=point=>{projected.copy(point).project(camera);return {x:(1+projected.x)*width/2,y:(1-projected.y)*height/2};};
    for(const pin of pins.children){
      if(onlyFloor && Number(pin.dataset.floor)!==onlyFloor){pin.hidden=true;continue;}
      if(pinDrag?.moved&&pin.dataset.markerId===pinDrag.id){
        pin.hidden=false;pin.style.left=pinDrag.x+'px';pin.style.top=pinDrag.y+'px';pin.dataset.dragging=pinDrag.location?'valid':'invalid';continue;
      }
      delete pin.dataset.dragging;
      const {x,y}=project(pin._position);
      pin.hidden=projected.z< -1||projected.z>1||x<0||y<0||x>width||y>height;
      pin.style.left=x+'px';pin.style.top=y+'px';
    }
    for(const path of draft ? [...paths,draft] : paths){
      if(onlyFloor && path.floor!==onlyFloor)continue;
      if(path.shape==='arrow')continue;
      context.beginPath();context.lineWidth=path.width;context.strokeStyle=path.color;context.lineJoin=context.lineCap='round';
      for(const piece of preview?.pieces(path.id,path.points)||[path.points]){
        piece.forEach((p,i)=>{const {x,y}=project(p);if(i)context.lineTo(x,y);else context.moveTo(x,y);});
      }
      context.stroke();
    }
    if(preview)drawEraserCursor(context,preview.point);
  }
  function setPointerRay(event) {
    const rect=canvas.getBoundingClientRect();
    clip.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);
    camera.updateMatrixWorld();
    ray.setFromCamera(clip,camera);
  }
  function surfacePoint(event,level=floor) {
    setPointerRay(event);
    const mesh=getFloorMesh(level);if(!mesh)return;
    return ray.intersectObject(mesh,false).find(h=>h.face?.normal.y>.2)?.point;
  }
  function sourceLocation(point,level=floor,heightTolerance=.35) {
    if(!point)return;
    const y=(point.y-getFloorOffset(level))/1.5;
    for(const slice of slices){
      if(slice.group!==level)continue;
      if(y<slice.minY-heightTolerance||y>slice.maxY+heightTolerance)continue;
      const coord=sublayerPoint(slice,point.x,point.z);
      const epsilon=1e-7; // The GPU mesh stores single-precision vertices at the slice boundary.
      if(coord.x>=-epsilon && coord.x<=1+epsilon && coord.y>=-epsilon && coord.y<=1+epsilon){
        coord.x=THREE.MathUtils.clamp(coord.x,0,1);coord.y=THREE.MathUtils.clamp(coord.y,0,1);
        return {slice,coord,point};
      }
    }
  }
  function arrowLocation(event) {
    setPointerRay(event);
    if(Math.abs(clip.x)>1 || Math.abs(clip.y)>1)return;
    // Take the frontmost visible solid, including platforms and buildings. A wall
    // blocks the gesture just as it blocks the view of the floor behind it.
    const hit=ray.intersectObjects(getFloorSurfaces(floor),false)[0];
    if(!hit || hit.face.normal.y<=.2)return;
    const location=sourceLocation(hit.point,floor,1e-4);
    if(location)return {...location,normal:hit.face.normal};
  }
  function markerPosition(event,level) {
    const at=sourceLocation(surfacePoint(event,level),level);
    return at&&{layer:at.slice.id,coordinateSpace:'source-image-normalized',...at.coord};
  }
  function releasePin() {
    const drag=pinDrag;pinDrag=null;
    if(drag&&pins.hasPointerCapture(drag.pointerId))pins.releasePointerCapture(drag.pointerId);
    invalidate();return drag;
  }
  // Open the editor on the gesture's native click. Opening it on pointerup can send
  // a touch compatibility click into a field or the Cancel button of the new dialog.
  stage.addEventListener('pointerdown',()=>{pendingMarkerClick=null;},true);
  stage.addEventListener('click',event=>{
    if(!event.detail||!pendingMarkerClick)return;
    const activate=pendingMarkerClick;pendingMarkerClick=null;
    event.preventDefault();event.stopImmediatePropagation();activate();
  },true);
  pins.onpointerdown=event=>{
    const pin=event.target.closest('.personal-map-pin');
    if(!pin||pinDrag||!event.isPrimary||event.button!==0)return;
    const box=pin.getBoundingClientRect();
    const saved=markers.find(p=>p.id===pin.dataset.markerId);
    if(!saved)return;
    pinDrag={saved,id:pin.dataset.markerId,floor:Number(pin.dataset.floor),pointerId:event.pointerId,
      startX:event.clientX,startY:event.clientY,offsetX:box.left+box.width/2-event.clientX,offsetY:box.bottom-event.clientY,moved:false};
    pins.setPointerCapture(event.pointerId);event.preventDefault();
  };
  function updateDrag(event){
    const drag=pinDrag;
    if(!drag||drag.pointerId!==event.pointerId)return;
    drag.moved||=Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>5;
    if(!drag.moved)return;
    const rect=overlay.getBoundingClientRect(),clientX=event.clientX+drag.offsetX,clientY=event.clientY+drag.offsetY;
    drag.x=clientX-rect.left;drag.y=clientY-rect.top;
    drag.location=drag.x>=0&&drag.x<=rect.width&&drag.y>=0&&drag.y<=rect.height?markerPosition({clientX,clientY},drag.floor):null;
    invalidate();
  }
  pins.onpointermove=updateDrag;
  pins.onpointerup=event=>{
    if(pinDrag?.pointerId!==event.pointerId)return;
    updateDrag(event);const drag=releasePin();
    if(!drag.moved){
      pendingMarkerClick=()=>Array.from(pins.children).find(node=>node.dataset.markerId===drag.id)?.click();
      return;
    }
    if(drag.location)saveMarker(drag.id,drag.location,drag.saved,true);
  };
  pins.onpointercancel=pins.onlostpointercapture=event=>{if(pinDrag?.pointerId===event.pointerId)releasePin();};
  function sampleArrow(event) {
    const hit=arrowLocation(event);
    if(!hit || (draft && hit.slice.id!==draft.layer)){
      if(draft)draft.points.length=1;
      setMessage(draft?'arrowEnd':'arrowStart');invalidate();return false;
    }
    if(draft){
      draft.points[1]=hit.point;draft.normal=arrowNormal(draft.startNormal,hit.normal);
    }else draft={shape:'arrow',layer:hit.slice.id,points:[hit.point],startNormal:hit.normal,width:4,color:ink.value,startX:event.clientX,startY:event.clientY};
    setMessage('dragArrow');invalidate();return true;
  }
  function sample(event) {
    if(mode==='arrow')return sampleArrow(event);
    if(lastScreen && Math.hypot(event.clientX-lastScreen.x,event.clientY-lastScreen.y)<2)return true;
    if(!slices.length)return false;
    let point=surfacePoint(event);
    if(!point){
      // Continue across holes and beyond the model on a horizontal plane at the last sample.
      const start=slices[0],anchor=draft?.points.at(-1);
      const y=anchor?.y ?? ((start.minY+start.maxY)*.75+getFloorOffset(floor));
      point=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-y),new THREE.Vector3());
      if(!point)return false;
    }
    if(!draft)draft={points:[],layer:(sourceLocation(point)?.slice||slices[0]).id,color:ink.value,width:4};
    if(draft.points.length===SKETCH_LIMITS.maxPointsPerSketch){
      // Retain the gesture and its endpoints when a long drag fills the sampling buffer.
      const plain=draft.points.map(({x,y,z})=>({x,y,z}));
      let tolerance=.05,reduced=plain;
      while(reduced.length>plain.length*.8){
        reduced=simplifySketchPoints(plain,tolerance,{view:'tactical'});
        tolerance*=2;
      }
      draft.points=reduced.map(({x,y,z})=>new THREE.Vector3(x,y,z));
    }
    lastScreen={x:event.clientX,y:event.clientY};
    draft.points.push(point);
    invalidate();return true;
  }
  // The canvas eraser intersects the projected shaft. A tactical arrow is only
  // actionable where that part of the shaft is in front of the visible terrain.
  function beginEraser() {
    const rect=overlay.getBoundingClientRect(),surfaces=getFloorSurfaces(floor);
    const entries=[],arrowsById=new Map(),pick=new THREE.Raycaster(),sample=new THREE.Vector3();
    const ndc=new THREE.Vector2(),hits=[];
    for(const path of paths) {
      const screen=path.points.map(p=>{
        projected.copy(p).project(camera);
        return {x:(projected.x+1)*rect.width/2,y:(1-projected.y)*rect.height/2};
      });
      entries.push({stroke:path.stroke,screen});
      if(path.shape==='arrow') {
        const [a,b]=screen;
        arrowsById.set(path.id,{points:path.points,length:Math.hypot(b.x-a.x,b.y-a.y)});
      }
    }
    function visibleAt(points,t) {
      sample.lerpVectors(points[0],points[1],t);projected.copy(sample).project(camera);
      if(Math.max(Math.abs(projected.x),Math.abs(projected.y),Math.abs(projected.z))>1)return false;
      ndc.set(projected.x,projected.y);pick.setFromCamera(ndc,camera);
      // A coplanar decal passes the depth test, as it does on the WebGL arrow mesh.
      pick.near=camera.near;
      pick.far=sample.sub(pick.ray.origin).dot(pick.ray.direction)-.005;
      for(const mesh of surfaces) {
        hits.length=0;pick.intersectObject(mesh,false,hits);
        if(hits.length)return false;
      }
      return true;
    }
    return createSketchEraser(entries,(id,begin,end)=>{
      const {points,length}=arrowsById.get(id);
      if(length<.5)return false;
      if(visibleAt(points,(begin+end)/2))return true;
      // A sweep can span both a roof and exposed floor. Test the part actually
      // touched by the brush, including its ends and narrow visible gaps.
      const steps=Math.max(1,Math.ceil((end-begin)*length/2));
      for(let i=0;i<=steps;i++)if(visibleAt(points,begin+(end-begin)*i/steps))return true;
      return false;
    });
  }
  overlay.onpointerdown=event=>{
    if(!mode||!event.isPrimary||event.button!==0||pointer!==null)return;
    if(mode==='erase'){
      eraser=beginEraser();
      eraseSample(event);
    }else if(mode==='marker')markerTap={x:event.clientX,y:event.clientY};
    else if(!sample(event))return;
    pointer=event.pointerId;overlay.setPointerCapture(pointer);
  };
  function endStroke(event) {
    const line=draft;clearGesture();
    if(!line||line.points.length<2)return;
    if(line.shape==='arrow' && Math.hypot(event.clientX-line.startX,event.clientY-line.startY)<3)return;
    const offset=getFloorOffset(floor);
    const points=simplifySketchPoints(line.points.map(p=>({x:p.x,y:p.y-offset,z:p.z})),.05,{view:'tactical'});
    if(points.length<2)return;
    const stroke={id:'D-'+crypto.randomUUID(),map:'darkwater',view:'tactical',layer:line.layer,coordinateSpace:'tactical-model-local',
      ...(line.shape?{shape:line.shape}:{}),color:line.color,width:line.width,points,createdAt:new Date().toISOString()};
    const level=editScope();
    withSketchWrite(()=>{
      if(commit(data=>{const all=[...(data.sketches||[]),stroke];normalizeSketches(all,{strict:true});data.sketches=all;})){
        undoable.add(stroke.id);record(level,{id:stroke.id});refresh();
      }
    });
  }
  function eraseSample(event){
    const rect=overlay.getBoundingClientRect(),samples=event.getCoalescedEvents?.();
    for(const p of samples?.length?samples:[event])eraser.move({x:p.clientX-rect.left,y:p.clientY-rect.top});
    invalidate();
  }
  // Marker placement uses the tap's click; drawing consumes the entire touch gesture.
  overlay.addEventListener('touchstart',event=>{if(mode && mode!=='marker')event.preventDefault();},{passive:false});
  overlay.onpointermove=event=>{
    if(pointer!==event.pointerId)return;
    if(eraser)eraseSample(event);
    else if(mode!=='marker')sample(event);
    else if(markerTap&&Math.hypot(event.clientX-markerTap.x,event.clientY-markerTap.y)>8)markerTap=null;
  };
  overlay.onpointerup=event=>{
    if(pointer!==event.pointerId)return;
    if(eraser){
      eraseSample(event);const changes=eraser.changes(),level=editScope();
      eraser=null;pointer=null;
      if(overlay.hasPointerCapture(event.pointerId))overlay.releasePointerCapture(event.pointerId);
      if(changes.length)editStrokes(level,changes);
      invalidate();return;
    }
    if(mode!=='marker'){sample(event);endStroke(event);return;}
    pointer=null;const tap=markerTap;markerTap=null;
    if(!tap||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8)return;
    const location=markerPosition(event,floor);if(!location)return;
    const point=moving||{id:'U-'+crypto.randomUUID(),map:'darkwater',personal:true,status:'unknown',type:'custom',floors:[],floorEvidence:'user'};
    const saved=moving?original:null;
    pendingMarkerClick=()=>open({...point,...location},saved);
  };
  overlay.onpointercancel=overlay.onlostpointercapture=event=>{
    if(pointer!==event.pointerId)return;
    if(mode==='erase')stop();else clearGesture();
  };
  for(const event of ['blur','resize'])window.addEventListener(event,()=>{if(eraser)stop();});
  window.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||dialog.open)return;
    if(menu.open){menu.open=false;trigger.focus({preventScroll:true});event.preventDefault();return;}
    if(pinDrag){releasePin();event.preventDefault();}else if(mode){cancelMode();event.preventDefault();}
  });
  window.addEventListener('storage',event=>{if(event.key===store||event.key===null)refresh();});
  window.addEventListener('darkwatersheetwrite',event=>{
    const added=event.detail?.added;
    if(added)undoable.add(added);
    // A 2D edit changes the ordering of the shared stroke list. Invalidate
    // cached eraser edits for the current scope, not unrelated floors.
    if(floor)editHistory.delete(editScope());
    refresh();
  });
  window.addEventListener('atlaspersonalrestore',()=>{rememberSavedStrokes();refresh();});
  function clear() {
    releasePin();floor=null;slices=[];positions.clear();heights.clear();surfaceNormals.clear();stop();if(dialog.open)dialog.close();menu.open=false;shortcuts.hidden=true;refresh();
  }
  function syncDrawingMenu() {
    tools.hidden=!Number.isInteger(floor) || (Boolean(meta)&&!slices.length);
    floorHint.hidden=!tools.hidden;
    floorHint.textContent=t(Number.isInteger(floor)?'showSection':'chooseFloor');
    placeMenu();
  }
  function setFloor(value) {
    clear();
    floor=value;
    if(pendingPin && pendingPin.floor!==floor)pendingPin=null;
    shortcuts.hidden=false;syncDrawingMenu();
    return layers().then(data=>{
      if(floor!==value)return;
      slices=activeSlices(data);
      syncDrawingMenu();
      refresh();
      if(pendingPin){
        const point=markers.find(p=>p.id===pendingPin.id);pendingPin=null;
        if(point)open(point);
      }
    }).catch(()=>{if(floor===value)setMessage('loading');});
  }
  function setLanguage() {
    for(const [node,key] of strings)node.textContent=t(key);
    undo.title=getLanguage()==='en'?'Undo the last drawing edit on this floor':'撤销本层最近一次手绘编辑';
    clearButton.title=getLanguage()==='en'?'Remove every drawing on this floor':'撤销当前楼层的全部手绘';
    kindPicker.language(getLanguage()==='en');
    syncDrawingMenu();
    refresh();
    if(mode)setMessage(moving?'moveTap':modeHint[mode]);
  }
  function refreshVisibility() {
    if (!meta || !floor) return;
    releasePin();stop();positions.clear();heights.clear();surfaceNormals.clear();
    slices=activeSlices(meta);
    syncDrawingMenu();
    refresh();
  }
  clear();setLanguage();
  return {clear,setFloor,update,updateArrows,setLanguage,stop,refreshVisibility};
}
