import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createTacticalArrows } from './darkwater-tactical-arrows.js?v=20261210-map-update-1';
import { createTacticalPois, readPoints, resolvePointFloor } from './darkwater-tactical-pois.js?v=20261222-suite-3';
import { createPersonalMapTools } from './darkwater-tactical-personal.js?v=20261222-suite-3';
import {floorOfLayer,mapLayerCounts,modelBounds,sliceMesh,containsPosition,submapLabel} from './darkwater-tactical-slices.js?v=20261212-darkwater-1';
import {createLayerVisibility,applySliceGeometry,createLiftLinks} from './darkwater-tactical-structure.js?v=20261212-darkwater-1';

const assetRoot = new URL('assets/darkwater-tactical/', document.baseURI);
const $ = id => document.getElementById(id);
const stage = $('tactical-map'), canvas = $('tactical-canvas'), labelLayer = $('tactical-labels');
const words = {
  tactical:['立体地图','Tactical map'], blackwater:['黑水基地','Darkwater Research Center'],
  overview:['总览','Overview'], game:['绝区零','Zenless Zone Zero'],
  layers:['图层','Layers'], showFloors:['显示图层','Visible layers'], cameraView:['视角','Camera'],
  liftLegend:['青色筒连接上下站，淡色环标出隐藏分图的站口。紫色虚线连接错位站口。','Teal shafts join vertical landings. A faded ring marks a hidden section. Purple dashes link offset stations.'],
  submaps:['子层','Submap'], wholeFloor:['整层','Full floor'],
  showAllLayers:['全部显示','Show all'], onlyLayer:['只看','Only'], keepOneLayer:['至少保留一层','Keep one layer visible'],
  stitch:['拼接图','Stitched map'], switchStitchFloor:['切换拼接图楼层','Switch stitched map floor'],
  stitchClose:['返回地图','Back to map'], stitchPins:['显示点位','Show markers'], stitchFilters:['点位筛选','Filter markers'],
  stitchSave:['下载高清 PNG','Download PNG'], stitchLegend:['点位图例','Map legend'],
  fitSheet:['适应窗口','Fit map'],
  stitchHelp:['本层共 {n} 张分图。点电梯看两端，点其他图标进入立体地图。滚轮或双指缩放。','This floor has {n} maps. Select a lift to see both stops or another icon to open 3D. Scroll or pinch to zoom.'],
  stitchLoading:['正在加载拼接图…','Loading stitched map…'], stitchError:['拼接图加载失败','Could not load the stitched map'],
  floor1:['能源层','Energy Module Floor'], floor2:['实验层','Laboratory Floor'], floor3:['阿塔庄园','Ata Manor'],
  energyTab:['能源层','Energy'], labTab:['实验层','Laboratory'],
  suburbs:['城郊幻境','Suburbs Illusion'], janus:['雅努斯幻境','Janus Illusion'], switchMap:['切换地图','Switch map'],
  guide:['红卡顶层开箱攻略','Red keycard chest guide'], roam:['3D 漫游','3D roam'],
  reset:['复位','Reset'], retry:['重试','Retry'], floor:['楼层','Floors'], zoom:['缩放','Zoom'],
  closer:['放大','Zoom in'], farther:['缩小','Zoom out'], theme:['切换主题','Change theme'],
  loading:['正在加载楼层…','Loading floor…'], error:['楼层加载失败','Floor could not be loaded'],
  unsupported:['当前浏览器无法显示 3D 地图','3D graphics are unavailable in this browser'],
  exportTools:['导出','Export'], exportImage:['导出高清全图','Export full map'], exportData:['导出点位与个人记录','Export markers and records'],
  exportFloors:['分层导出路线图','Export separate floor panels'],
  exportPersonal:['备份个人记录','Back up personal records'], restorePersonal:['恢复个人记录…','Restore personal records…'],
  exporting:['正在导出…','Exporting…'], downloaded:['已生成下载文件','File ready to download'],
  exportError:['导出失败，请重试','Export failed. Please try again.'], restored:['个人记录已合并','Personal records merged'],
  dragMode:['拖动方式','Drag mode'], pan:['平移','Pan'], rotate:['旋转','Rotate'],
  mouse:['左键旋转 · 右键平移 · 滚轮缩放','Drag to rotate · Right-drag to pan · Scroll to zoom'],
  mousePan:['左键平移 · Shift 拖动旋转 · 滚轮缩放','Drag to pan · Shift-drag to rotate · Scroll to zoom'],
  touch:['单指旋转 · 双指平移或缩放','Drag to rotate · Two fingers to pan or zoom'],
  touchPan:['单指平移 · 双指缩放','Drag to pan · Pinch to zoom']
};
let language = window.DUKE_I18N.language;
const text = key => words[key][Number(language === 'en')];
// M key hand-off from the 3D roam page: the 3D world and this page share x/z;
// this page only scales y by 1.5 and offsets each floor. `here=x,y,z` carries
// three-world coordinates, `heading` is the roam yaw (radians), optional.
const hereSpot = (() => {
  const params = new URLSearchParams(location.search);
  const values = (params.get('here') || '').split(',').map(Number);
  if (values.length !== 3 || values.some(value => !Number.isFinite(value))) return null;
  const heading = Number(params.get('heading'));
  const rawFloor = Number(params.get('floor'));
  const level = [1, 2, 3].includes(rawFloor) ? rawFloor : (floorOfLayer(params.get('layer')) || null);
  return {x: values[0], y: values[1], z: values[2], heading: Number.isFinite(heading) ? heading : null, floor: level};
})();
const hereMarker = hereSpot ? (() => {
  const el = document.createElement('div');
  el.id = 'tactical-here';
  el.hidden = true;
  el.innerHTML = '<span class="tactical-here-ring"></span><span class="tactical-here-arrow"></span><span class="tactical-here-dot"></span><span class="tactical-here-label"></span>';
  stage.append(el);
  return el;
})() : null;
// Opened as a full-screen overlay from the 3D roam page (embed=1): closing must
// only dismiss the overlay, never navigate/reload the live 3D scene. Both the
// page's own "3D roam" link and M/Esc ask the parent to close.
const embedMode = new URLSearchParams(location.search).has('embed');
if (embedMode) {
  document.documentElement.classList.add('embed');
  const closeEmbed = () => { try { parent.postMessage({type:'darkwater-close-explore'}, location.origin); } catch { /* standalone */ } };
  window.addEventListener('keydown', event => {
    if (event.code !== 'KeyM' && event.key !== 'Escape') return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.repeat) closeEmbed();
  }, true);
  document.getElementById('to-roam')?.addEventListener('click', event => {
    event.preventDefault();
    closeEmbed();
  });
}
// "Teleport nearby" asks the 3D parent to pick a safe navmesh landing point,
// move the rover there and dismiss the overlay. Only a failure comes back, so
// the POI detail button can show the reason and become usable again.
let teleportNearSeq = 0;
const teleportNearWaiters = new Map();
if (embedMode) {
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.type !== 'darkwater-teleport-result') return;
    const waiter = teleportNearWaiters.get(event.data.requestId);
    if (waiter) { teleportNearWaiters.delete(event.data.requestId); waiter(event.data); }
  });
}
function requestTeleportNear(target) {
  return new Promise(resolve => {
    if (!embedMode) { resolve({ok:false, reason:'not-embedded'}); return; }
    const requestId = 'teleport:' + (++teleportNearSeq);
    const timer = setTimeout(() => {
      teleportNearWaiters.delete(requestId);
      resolve({ok:false, reason:'timeout'});
    }, 8000);
    teleportNearWaiters.set(requestId, result => { clearTimeout(timer); resolve(result); });
    parent.postMessage({type:'darkwater-teleport-near', requestId, target}, location.origin);
  });
}
let hereFocused = false;
let floor = 0, request = null, renderer, controls, model, ground, grid;
let activeLayer = null, sliceBounds = null, atlasRequest;
let mapPois, personalTools;
let dragMode = null;
let exporting = false, feedbackTimer;
let floorToolsReady=Promise.resolve();
const mapTools = [];
const floors = [1,2,3], floorData = new Map();
const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)');
let focusedFloor = 1;
let labels = [], areaData, areaRequest, frame = 0, span = 1, viewHeight = 1;
let width = 0, height = 0;
const scene = new THREE.Scene();
const visibility = createLayerVisibility($('map-layer-visibility'),text,refreshLayerVisibility);
const liftLinks = createLiftLinks(scene,number=>displayedFloor(number)?.position.y ?? 0,
  p=>visibility.visible(p.floor,p.layer),p=>Boolean(mapPois?.isLiftEnabled(p)),()=>mapPois?.selected);
let liftRequest;
function syncLiftLinks() {
  if (!model || stage.dataset.state!=='ready') return;
  liftLinks.update();
  if (!liftRequest) {
    const own=request, number=floor;
    liftRequest=readPoints().then(points=>{
      if (request===own) {liftLinks.build(points,number);invalidate();}
    }).catch(()=>{if (request===own) liftRequest=null;});
  }
  invalidate();
  return liftRequest;
}
function refreshLayerVisibility() {
  if (activeLayer) { queueFloor(floor); return; }
  updateLinks();
  if (!model || stage.dataset.state!=='ready') return;
  applyVisibility();
  renderLabels();
  mapPois?.refreshVisibility();
  personalTools?.refreshVisibility();
  syncImageExport();
  invalidate();
}
function applyVisibility() {
  for (const group of model.children) {
    const level=group.userData.floor;
    group.visible=visibility.visible(level);
    if (floor!=='all' && !activeLayer) {
      applySliceGeometry(group,floorData.get(level),visibility.partial() ? visibility.selectedBounds() : null);
    }
  }
  renderer.shadowMap.needsUpdate=true;
}
scene.background = new THREE.Color(0xd2d1ce);
const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,3000);
const sun = new THREE.DirectionalLight(0xfffaf2, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(matchMedia('(max-width:640px)').matches ? 1024 : 2048);
sun.shadow.normalBias = .10;
sun.shadow.bias = -.0002;
sun.shadow.radius = 3;
scene.add(sun, sun.target, new THREE.HemisphereLight(0xffffff,0xa4a6ad,1.45));

const dragSwitch = document.createElement('div');
dragSwitch.id = 'map-drag-mode';
dragSwitch.setAttribute('role','group');
for (const mode of ['pan','rotate']) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-button';
  button.dataset.label = mode;
  button.onclick = () => {
    personalTools?.stop();
    dragMode = mode;
    syncDragMode();
  };
  dragSwitch.append(button);
}
$('zoom-out').before(dragSwitch);
const cameraBar = dragSwitch.closest('.map-navigation');
const compactDock = matchMedia('(max-width:760px)');
function placeCameraBar() {
  const section = $('map-camera-section');
  const floors = $('floor-switcher'), actions = $('tactical-actions');
  section.hidden = !compactDock.matches;
  (compactDock.matches ? section : document.querySelector('.map-dock')).append(cameraBar);
  if (compactDock.matches) actions.after(floors);
  else actions.before(floors);
}
compactDock.addEventListener('change',placeCameraBar);
placeCameraBar();

// At close range, let the map follow the pointer. A manual choice lasts until reset.
function syncDragMode() {
  if (!controls) return;
  const mode = dragMode ?? (camera.zoom > 1.001 ? 'pan' : 'rotate');
  if (dragSwitch.dataset.mode === mode) return;
  dragSwitch.dataset.mode = mode;
  const pan = mode === 'pan';
  controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  controls.touches.ONE = pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  for (const button of dragSwitch.children) button.setAttribute('aria-pressed',String(button.dataset.label === mode));
  for (const [selector,key] of [['.desktop-hint','mouse'],['.touch-hint','touch']]) {
    const hint = stage.querySelector(selector);
    hint.dataset.label = pan ? key + 'Pan' : key;
    hint.textContent = text(hint.dataset.label);
  }
}

function currentFloor() {
  const params = new URLSearchParams(location.search), value = params.get('floor');
  if (['1','2','3'].includes(value)) return Number(value);
  if (value === 'all') return 'all';
  return floorOfLayer(params.get('layer')) || 'all';
}
function currentLayer() {
  const id = new URLSearchParams(location.search).get('layer');
  return floorOfLayer(id) === currentFloor() ? id : null;
}
const sublayerPicker = $('tactical-sublayer');
const stitchDialog = $('energy-stitch');
let stitchFloor, stitchRequest, displayedSheet, stitchRevision = 0;
function readAtlas() {
  return atlasRequest ??= fetch('research/darkwater-minimap-3.4.json').then(response => {
    if (!response.ok) throw Error('Minimap HTTP '+response.status);
    return response.json();
  }).catch(error => { atlasRequest=null; throw error; });
}
async function syncStitch() {
  const revision = ++stitchRevision;
  if (!mapLayerCounts[floor] || new URL(location.href).searchParams.get('view')!=='stitch') {
    displayedSheet?.destroy();
    displayedSheet=null;
    if (stitchDialog.open) stitchDialog.close();
    return;
  }
  if (!stitchDialog.open) stitchDialog.showModal();
  const number = floor;
  try {
    if (stitchFloor!==number || !stitchRequest) {
      displayedSheet?.destroy();
      displayedSheet=null;
      stitchFloor=number;
      $('stitch-status').hidden=false;
      $('stitch-status').textContent=text('stitchLoading');
      $('stitch-retry').hidden=true;
      $('stitch-scroll').hidden=true;
      $('stitch-legend').hidden=true;
      $('stitch-filters').open=false;
      $('stitch-links').replaceChildren();
      $('stitch-legend').querySelector('ol').replaceChildren();
      stitchDialog.querySelector('.stitch-controls').hidden=true;
      $('stitch-save').onclick=$('stitch-pins').onchange=$('stitch-zoom').onclick=null;
      $('stitch-save').disabled=false;
      $('stitch-canvas').width=$('stitch-canvas').height=1;
      stitchRequest=import('./darkwater-tactical-stitch.js?v=20261219-beta353-1').then(module =>
        module.loadFloorSheet({floor:number,readAtlas,readPoints,readLabels:readAreaLabels,isLayerVisible:id=>visibility.visible(number,id)})
      );
    }
    const sheet = await stitchRequest;
    if (revision===stitchRevision) {
      displayedSheet=sheet;
      sheet.show(()=>language);
    }
  } catch {
    if (revision!==stitchRevision) return;
    stitchRequest=null;
    $('stitch-status').hidden=false;
    $('stitch-status').textContent=text('stitchError');
    $('stitch-retry').hidden=false;
  }
}
$('stitch-retry').onclick=()=>void syncStitch();
$('stitch-floor').onchange=event=>{
  const number=Number(event.target.value);
  if (!mapLayerCounts[number] || number===floor) return;
  const url=new URL(location.href);
  url.searchParams.set('floor',number);
  for (const key of ['layer','point','marker','landing']) url.searchParams.delete(key);
  history.pushState(null,'',url);
  void openFloor(number);
};
$('open-energy-stitch').onclick=()=>{
  const url=new URL(location.href);
  url.searchParams.set('view','stitch');
  history.pushState({energyStitch:true},'',url);
  void syncStitch();
};
function closeStitch() {
  if (history.state?.energyStitch) { history.back(); return; }
  const url=new URL(location.href);
  url.searchParams.delete('view'); history.replaceState(null,'',url); void syncStitch();
  const layers = $('map-layer-visibility');
  (layers.open ? $('open-energy-stitch') : layers.querySelector('summary')).focus();
}
$('close-energy-stitch').onclick=closeStitch;
stitchDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  const filters=$('stitch-filters');
  if (filters.open) {
    filters.open=false;
    filters.querySelector('summary').focus();
  } else closeStitch();
});
stitchDialog.addEventListener('close',()=>{ $('stitch-filters').open=false; });
function syncSublayers() {
  const visible = Number.isInteger(floor) && floor>0;
  const openStitch=$('open-energy-stitch');
  openStitch.hidden=!mapLayerCounts[floor];
  sublayerPicker.parentElement.hidden = !visible;
  if (!visible) return;
  const floorName=text('floor'+floor);
  openStitch.textContent=language==='en' ? floorName+' · '+text('stitch') : floorName+text('stitch');
  $('stitch-floor').value=String(floor);
  $('stitch-help').textContent=text('stitchHelp').replace('{n}',mapLayerCounts[floor]);
  sublayerPicker.replaceChildren(new Option(text('wholeFloor'),''));
  for (let n=1;n<=mapLayerCounts[floor];n++) {
    const id='layer0'+floor+'-'+n;
    sublayerPicker.add(new Option(submapLabel(id,language==='en'),id));
  }
  sublayerPicker.value=activeLayer || '';
}
sublayerPicker.onchange = () => queueFloor(floor,{layer:sublayerPicker.value || null});
sublayerPicker.addEventListener('keydown',event => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  // Keep single-arrow switching when the desktop picker is closed.
  if (getComputedStyle(sublayerPicker).appearance !== 'base-select' || sublayerPicker.matches(':open')) return;
  event.preventDefault();
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const next = sublayerPicker.options[sublayerPicker.selectedIndex + step];
  if (next) queueFloor(floor,{layer:next.value || null});
});
function updateLinks() {
  const params = new URLSearchParams(location.search);
  const selected=mapPois?.selected;
  const destination = selected && selected.id===params.get('point') && visibility.visible(selected.floor,selected.layer) ? selected : null;
  // Roaming loads one native map at a time. Never send the player to a hidden section.
  const level = visibility.visible(focusedFloor) ? focusedFloor : floors.find(id=>visibility.visible(id)) || 1;
  const prefix = 'layer0'+level+'-';
  let layer = activeLayer || destination?.layer;
  for (let n=1;!layer && n<=mapLayerCounts[level];n++) {
    if (visibility.visible(level,prefix+n)) layer=prefix+n;
  }
  layer ||= prefix+'1';
  const search = new URLSearchParams({layer, lang:language});
  const mode=params.get('landing');
  const resume=destination && destination.layer===layer && destination.pairId &&
    ['elevator','portal'].includes(destination.kind) && ['run','fly','fast'].includes(mode);
  // Use only public stop IDs. The 3D page checks the pair, layer and safe ground.
  const hash=resume ? '#stop='+destination.id+(mode==='run'?'':'&flight='+mode) : '';
  if (destination && !resume) search.set('point', destination.id);
  $('to-roam').href = 'darkwater-3d.html?' + search + hash;
  document.querySelector('.brand').href = './?map=suburbs&lang=' + language;
  $('red-keycard-guide').hidden = floor !== 3;
}
function setStatus(status) {
  stage.dataset.state = status;
  const hasMessage = ['loading','unsupported','error'].includes(status);
  $('tactical-status').hidden = !hasMessage;
  $('status-message').textContent = hasMessage ? text(status) : '';
  $('retry-floor').hidden = status !== 'error';
  for (const item of document.querySelectorAll('.map-navigation button,.map-navigation input')) item.disabled = status !== 'ready';
  syncImageExport();
  $('export-floors').hidden = floor !== 'all';
}
function syncImageExport() {
  const available=stage.dataset.state==='ready' && floors.some(number=>visibility.visible(number));
  $('export-image').disabled=$('export-floors').disabled=exporting || !available;
}
function translate() {
  const languageChanged=language!==window.DUKE_I18N.language;
  language = window.DUKE_I18N.language;
  document.documentElement.lang = language;
  document.title = text('blackwater') + ' · ' + text('tactical') + ' — DUKE';
  for (const el of document.querySelectorAll('[data-label]')) el.textContent = text(el.dataset.label);
  for (const tab of $('floor-switcher').querySelectorAll('[data-floor]')) {
    tab.title = tab.ariaLabel = text(tab.dataset.floor === 'all' ? 'overview' : 'floor' + tab.dataset.floor);
  }
  dragSwitch.ariaLabel = text('dragMode');
  for (const [id,key] of [['map-selector','switchMap'],['floor-switcher','floor'],['stitch-floor','switchStitchFloor'],['zoom-out','farther'],['zoom-in','closer'],['map-zoom','zoom']]) $(id).ariaLabel = text(key);
  for(const [id,key] of [['stitch-zoom','closer'],['stitch-zoom-out','farther']]) $(id).title=$(id).ariaLabel=text(key);
  $('stitch-scroll').ariaLabel=text('stitch');
  $('stitch-zoom').parentElement.ariaLabel=text('zoom');
  canvas.ariaLabel = text('blackwater') + ' · ' + text('tactical');
  document.querySelector('[data-theme-toggle]').ariaLabel = text('theme');
  document.querySelector('[data-theme-toggle]').title = text('theme');
  $('language-toggle').textContent = language === 'en' ? '中文' : 'EN';
  $('language-toggle').ariaLabel = language === 'en' ? '切换为中文' : 'Switch to English';
  syncSublayers();
  visibility.update();
  updateLinks();
  setStatus(stage.dataset.state);
  for (const item of labels) item.title.textContent = item.record[language === 'en' ? 'en' : 'zh'];
  for (const tool of mapTools) tool.setLanguage(language);
  if (stitchDialog.open && languageChanged) void syncStitch();
  invalidate();
}
function queueFloor(next, {keepPoint = false,layer = null} = {}) {
  const nextLayer=floorOfLayer(layer)===next ? layer : null;
  if (next === floor && nextLayer===activeLayer) return;
  const url = new URL(location.href);
  url.searchParams.set('floor',next);
  url.searchParams.delete('view');
  url.searchParams.delete('landing');
  if (nextLayer) url.searchParams.set('layer',nextLayer); else url.searchParams.delete('layer');
  if (keepPoint) {
    history.replaceState(null,'',url);
  } else {
    url.searchParams.delete('point');
    url.searchParams.delete('marker');
    history.pushState(null,'',url);
  }
  void openFloor(next,nextLayer);
}
for (const button of document.querySelectorAll('#floor-switcher button')) button.onclick = () => queueFloor(button.dataset.floor === 'all' ? 'all' : Number(button.dataset.floor));
window.addEventListener('popstate',() => {
  if (currentFloor() !== floor || currentLayer() !== activeLayer) void openFloor(currentFloor(),currentLayer());
  else { updateLinks(); mapPois?.restoreSelection(); void syncStitch(); }
});
$('map-selector').onchange = event => {
  const id = event.target.value;
  if (id === 'suburbs' || id === 'janus') {
    event.target.value = 'darkwater';
    location.assign('./?' + new URLSearchParams({map:id,lang:language}));
  }
};
window.addEventListener('dukelanguagechange',translate);
$('language-toggle').onclick = () => window.DUKE_I18N.setLanguage(language === 'en' ? 'zh-CN' : 'en');
document.addEventListener('click',event => {
  const themeButton = event.target.closest('[data-theme-toggle]');
  if (themeButton) themeButton.title = text('theme');
});
$('retry-floor').onclick = () => openFloor(floor,activeLayer);
$('fit-map').onclick = () => fitFloor();
$('zoom-in').onclick = () => zoom(camera.zoom * 1.3);
$('zoom-out').onclick = () => zoom(camera.zoom / 1.3);
$('map-zoom').oninput = event => zoom(2 ** Number(event.target.value));
const exportMenu = $('tactical-export'), fileInput = $('restore-personal-file');
function exportFeedback(message) {
  clearTimeout(feedbackTimer);
  const node = $('export-feedback');
  node.hidden = !message;
  node.textContent = message;
  if (!exporting && message) feedbackTimer = setTimeout(() => { node.hidden = true; },5000);
}
function closeExportMenu() {
  exportMenu.open = false;
  exportMenu.querySelector('summary').focus({preventScroll:true});
}
document.addEventListener('pointerdown',event => {
  if (exportMenu.open && !exportMenu.contains(event.target)) exportMenu.open = false;
});
exportMenu.addEventListener('keydown',event => {
  if (event.key === 'Escape' && exportMenu.open) { event.preventDefault(); closeExportMenu(); }
});
exportMenu.addEventListener('click',async event => {
  const button = event.target.closest('button');
  if (!button || exporting) return;
  closeExportMenu();
  if (button.id === 'restore-personal') {
    fileInput.value = '';
    fileInput.click();
    return;
  }
  exporting = true;
  for (const item of exportMenu.querySelectorAll('button')) item.disabled = true;
  exportFeedback(text('exporting'));
  let result;
  try {
    if (button.id === 'export-image' || button.id === 'export-floors') {
      const requestedFloor=floor, requestedLayer=activeLayer;
      const {exportTacticalImage} = await import('./darkwater-tactical-export-image.js?v=20261210-map-update-1');
      await floorToolsReady;
      if (!model || stage.dataset.state !== 'ready' || floor!==requestedFloor || activeLayer!==requestedLayer) throw Error(text('exportError'));
      const floorLabel = text(floor === 'all' ? 'overview' : 'floor' + floor) +
        (activeLayer ? ' · '+sublayerPicker.selectedOptions[0].text : '');
      const floorPanels = button.id === 'export-floors' ? floors.filter(id=>visibility.visible(id)).map(id=>({id,label:id+'F · '+text('floor'+id)})) : null;
      if (floorPanels && !floorPanels.length) throw Error(text('exportError'));
      await exportTacticalImage({stage,renderer,scene,camera,withFullMapFrame,floorLabel:floorPanels?text('exportFloors'):floorLabel,language,floorPanels});
    } else {
      const data = await import('./darkwater-tactical-export-data.js?v=20261219-beta353-1');
      if (button.id === 'export-data') await data.exportMapData(activeLayer);
      else await data.exportPersonalBackup();
    }
    result = text('downloaded');
  } catch (error) {
    console.error('Atlas export failed',error);
    result = text('exportError');
  } finally {
    exporting = false;
    for (const item of exportMenu.querySelectorAll('button')) item.disabled = false;
    syncImageExport();
    exportFeedback(result);
  }
});
fileInput.addEventListener('change',async () => {
  const file = fileInput.files[0];
  if (!file) return;
  try {
    const {preparePersonalRestore} = await import('./darkwater-tactical-export-data.js?v=20261219-beta353-1');
    const backup = await preparePersonalRestore(file);
    const question = language === 'en'
      ? `Merge this backup? It will add ${backup.markerCount} markers and ${backup.sketchCount} strokes. Existing records with the same ID will be kept.`
      : `合并这份备份？将新增 ${backup.markerCount} 个标记、${backup.sketchCount} 笔手绘。同编号记录保留本机版本。`;
    if (window.confirm(question)) { await backup.save(); exportFeedback(text('restored')); }
  } catch (error) {
    exportFeedback(error.message);
  }
});
new ResizeObserver(([entry]) => {
  stage.style.setProperty('--dock-height',entry.target.offsetHeight + 'px');
}).observe(stage.querySelector('.map-dock'));
const picker = new THREE.Raycaster(), cursor = new THREE.Vector2();
let tap = null;
canvas.addEventListener('pointerdown',event => {
  tap = event.isPrimary && event.button === 0 && floor === 'all' && stage.dataset.state === 'ready'
    ? {id:event.pointerId,x:event.clientX,y:event.clientY} : null;
});
canvas.addEventListener('pointermove',event => {
  if (tap && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>5) tap = null;
});
canvas.addEventListener('pointercancel',() => { tap = null; });
canvas.addEventListener('pointerup',event => {
  if (!tap || tap.id !== event.pointerId) return;
  tap = null;
  if (floor !== 'all' || stage.dataset.state !== 'ready') return;
  const rect = canvas.getBoundingClientRect();
  cursor.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
  picker.setFromCamera(cursor,camera);
  const hit = picker.intersectObjects(model.children.filter(group=>group.visible),true)[0];
  if (hit) queueFloor(hit.object.parent.userData.floor);
});
canvas.addEventListener('keydown',event => {
  if (!model || !controls.enabled || event.metaKey || event.ctrlKey || event.altKey) return;
  const step = Math.PI / 14;
  const pan = event.shiftKey || dragSwitch.dataset.mode === 'pan';
  const distance = Math.max(24, Math.round(Math.min(width,height) * .08));
  switch (event.key) {
    case 'ArrowLeft': pan ? controls.pan(-distance,0) : controls.rotateLeft(step); break;
    case 'ArrowRight': pan ? controls.pan(distance,0) : controls.rotateLeft(-step); break;
    case 'ArrowUp': pan ? controls.pan(0,-distance) : controls.rotateUp(-step); break;
    case 'ArrowDown': pan ? controls.pan(0,distance) : controls.rotateUp(step); break;
    case '+': case '=': zoom(camera.zoom * 1.3); break;
    case '-': zoom(camera.zoom / 1.3); break;
    case 'Home': fitFloor(); break;
    default: return;
  }
  event.preventDefault();
});
function zoom(value) {
  camera.zoom = THREE.MathUtils.clamp(value,controls.minZoom,controls.maxZoom);
  camera.updateProjectionMatrix();
  syncDragMode();
  invalidate();
}
function invalidate() {
  if (renderer && !frame && !document.hidden) frame = requestAnimationFrame(render);
}
function render() {
  frame = 0;
  paintMap();
}
function paintMap(onlyFloor) {
  personalTools?.updateArrows(onlyFloor);
  renderer.render(scene,camera);
  $('map-zoom').value = Math.log2(camera.zoom);
  positionLabels(onlyFloor);
  positionHere();
  for (const tool of mapTools) tool.update(onlyFloor);
}
function resize() {
  const nextWidth = Math.max(1,stage.clientWidth), nextHeight = Math.max(1,stage.clientHeight);
  if (nextWidth === width && nextHeight === height) return;
  width = nextWidth; height = nextHeight;
  renderer.setSize(width,height,false);
  if (model) updateFrame();
  invalidate();
}
const corner = new THREE.Vector3(), bounds = new THREE.Box3(), center = new THREE.Vector3();
const floorOffset = new THREE.Vector3(0, .91, -.42).normalize();
const overviewOffset = new THREE.Vector3(-.8,.69,-1).normalize();
function frameFor(group,offset,origin) {
  const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(offset,new THREE.Vector3(),camera.up));
  const inverse = basis.clone().invert(), projected = new THREE.Box3();
  group.updateWorldMatrix(true,true);
  group.traverseVisible(item => {
    if (!item.isMesh) return;
    const positions = item.geometry.getAttribute('position');
    for (let index=0; index<positions.count; index++) {
      corner.fromBufferAttribute(positions,index).applyMatrix4(item.matrixWorld).applyQuaternion(inverse);
      projected.expandByPoint(corner);
    }
  });
  if (projected.isEmpty()) {origin.copy(controls.target);return viewHeight;}
  projected.getCenter(origin).applyQuaternion(basis);
  const size = projected.getSize(corner);
  return Math.max(size.x*height/width,size.y,1) * (width < 600 ? 1.22 : 1.18);
}
function setFrustum(heightInWorld) {
  viewHeight = heightInWorld;
  const ratio = width / height;
  camera.left = -viewHeight * ratio / 2; camera.right = -camera.left;
  camera.top = viewHeight / 2; camera.bottom = -camera.top;
  camera.near = .01; camera.far = span * 18 + 200;
  camera.updateProjectionMatrix();
}
function updateFrame() {
  setFrustum(frameFor(model,floor === 'all' ? overviewOffset : floorOffset,center));
}
function fitFloor() {
  if (!model) return;
  camera.zoom = 1;
  dragMode = null;
  syncDragMode();
  updateFrame();
  camera.position.copy(center).addScaledVector(floor === 'all' ? overviewOffset : floorOffset,span * 2.5);
  controls.target.copy(center);
  controls.update();
  invalidate();
}
// Project labels, markers and sketches with the same full-floor framing as the PNG.
// Capture synchronously so the live camera is restored before the browser paints.
function withFullMapFrame(capture,onlyFloor) {
  const saved = camera.clone();
  const direction = onlyFloor ? floorOffset : camera.position.clone().sub(controls.target).normalize();
  const origin = new THREE.Vector3();
  const h = frameFor(onlyFloor ? displayedFloor(onlyFloor) : model,direction,origin);
  const visibility = new Map();
  try {
    if (onlyFloor) {
      for (const object of [...model.children,...scene.children.filter(o=>o.userData.zoneFloor)]) {
        visibility.set(object,object.visible);
        object.visible=object.visible && (object.userData.floor || object.userData.zoneFloor)===onlyFloor;
      }
    }
    camera.zoom = 1;
    camera.top = h/2; camera.bottom = -h/2;
    camera.right = h*width/height/2; camera.left = -camera.right;
    camera.position.copy(origin).addScaledVector(direction,span*2.5);
    camera.lookAt(origin);
    camera.updateProjectionMatrix();
    liftLinks.update(onlyFloor);
    paintMap(onlyFloor);
    return capture();
  } finally {
    for(const [object,visible] of visibility)object.visible=visible;
    liftLinks.update();camera.copy(saved);paintMap();
  }
}
function displayedFloor(number) {
  return model?.children.find(layer => layer.userData.floor === number);
}
function removeModel() {
  liftRequest=null;liftLinks.clear();
  for (const tool of mapTools) tool.clear();
  if (model) {
    scene.remove(model);
    const materials = new Set();
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      if (mesh.userData.nativeGeometry && mesh.userData.nativeGeometry!==mesh.geometry) mesh.userData.nativeGeometry.dispose();
      for (const material of [].concat(mesh.material)) materials.add(material);
    });
    for (const material of materials) material.dispose();
  }
  for (const item of [ground,grid]) if (item) {
    scene.remove(item);
    item.geometry.dispose(); item.material.dispose();
  }
  model = ground = grid = null;
  labels = []; labelLayer.replaceChildren();
  invalidate();
}
function placeEnvironment() {
  bounds.setFromObject(model);
  bounds.getCenter(center);
  span = Math.max(bounds.max.x-bounds.min.x,bounds.max.y-bounds.min.y,bounds.max.z-bounds.min.z,1);
  const size = span * 10;
  ground = new THREE.Mesh(new THREE.PlaneGeometry(size,size),new THREE.MeshLambertMaterial({color:0xdbdae0}));
  ground.rotation.x = -Math.PI/2;
  ground.position.set(center.x,bounds.min.y-span*.008,center.z);
  ground.receiveShadow = true;
  grid = new THREE.GridHelper(size,200,0x717184,0x9494a4);
  grid.material.transparent = true; grid.material.opacity = .38; grid.material.depthWrite = false;
  grid.position.copy(ground.position); grid.position.y += span*.0003;
  scene.add(ground,grid);
  sun.target.position.copy(center);
  sun.shadow.intensity = floor === 'all' ? .27 : .458;
  sun.position.copy(center).addScaledVector(new THREE.Vector3(.7,floor === 'all' ? 2.8 : 1.45,.55),span);
  Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:span*4});
  sun.shadow.camera.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;
}
function makeModel(data) {
  if (!Array.isArray(data.meshes) || !data.meshes.length || !data.materials?.length) throw Error('No native meshes');
  const group = new THREE.Group();
  const materials = data.materials.map(entry => {
    const material = new THREE.MeshLambertMaterial({name:entry.name,color:entry.color,side:THREE.DoubleSide});
    if (entry.name === '3dmap_default_Building') material.emissive.setRGB(.20,.20,.20);
    if (!entry.screenSpaceScanline) return material;
    const walkway = entry.name === '3dmap_zenkovFog';
    material.customProgramCacheKey = () => entry.name;
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying float upward;\n' + shader.vertexShader.replace('#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nupward = normal.y;');
      shader.fragmentShader = 'varying float upward;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float topSurface = smoothstep(0.68, 0.94, upward);
        ${walkway ? 'diffuseColor.rgb = mix(vec3(0.76), diffuseColor.rgb, topSurface);' : ''}
      `).replace('#include <opaque_fragment>', `
        float bands = smoothstep(0.55, 0.88, fract(gl_FragCoord.y / (3.4 * ${renderer.getPixelRatio().toFixed(3)})));
        outgoingLight += vec3(${(entry.scanline?.[1] ?? .05).toFixed(4)} * bands * topSurface);
        #include <opaque_fragment>
      `);
    };
    return material;
  });
  for (const item of data.meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(item.positions,3));
    geometry.setIndex(item.indices);
    if (item.normals?.length === item.positions.length) geometry.setAttribute('normal',new THREE.Float32BufferAttribute(item.normals,3));
    else geometry.computeVertexNormals();
    const material = materials[item.material];
    if (!material) throw Error('Unresolved native material');
    const mesh = new THREE.Mesh(geometry,material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = item.name || '';
    group.add(mesh);
  }
  return group;
}
async function getFloorData(number,signal) {
  if (floorData.has(number)) return floorData.get(number);
  const data = await readJSON('floor-'+number+'.json',signal);
  if (!signal.aborted) floorData.set(number,data);
  return data;
}
async function readJSON(file,signal) {
  const response = await fetch(new URL(file,assetRoot),{signal});
  if (!response.ok) throw Error(file + ' ' + response.status);
  return response.json();
}
function readAreaLabels() {
  return areaRequest ??= readJSON('labels.json').catch(error=>{
    areaRequest=null;
    throw error;
  });
}
function renderLabels() {
  labelLayer.replaceChildren();
  const overview = floor === 'all';
  labels = [];
  function addLabel(record,position,isFloor,level) {
    const node = document.createElement(isFloor ? 'button' : 'span');
    const title = document.createElement('span');
    node.className = isFloor ? 'floor-label' : 'area-label';
    if (isFloor) {
      node.type = 'button';
      node.onclick = () => queueFloor(record.id);
    }
    title.textContent = record[language === 'en' ? 'en' : 'zh']; node.append(title);
    if (record.icon) {
      const icon = document.createElement('img');
      icon.src = new URL(record.icon,assetRoot).href; icon.alt = ''; node.append(icon);
    }
    labelLayer.append(node);
    labels.push({node,title,record,position,isFloor,level});
  }
  // Place floor selectors before room names so a nearby room cannot mask a floor.
  if (overview) for (const layer of model.children) {
    if (!layer.visible) continue;
    const id = layer.userData.floor, [zh,en] = words['floor'+id];
    addLabel({id,zh,en},new THREE.Box3().setFromObject(layer).getCenter(new THREE.Vector3()),true);
  }
  for (const layer of model.children) {
    if (!layer.visible) continue;
    for (const room of areaData?.floors?.[layer.userData.floor] || []) {
      if (sliceBounds && !containsPosition(sliceBounds,room.position)) continue;
      if (!visibility.roomVisible(room.position)) continue;
      const position = new THREE.Vector3(...room.position);
      position.y += layer.position.y;
      addLabel(room,position,false,layer.userData.floor);
    }
  }
  invalidate();
}
const projected = new THREE.Vector3();
function positionLabels(onlyFloor) {
  if (labelLayer.hidden || !labels.length) return;
  const placed = [];
  function fits(left,top,w,h) {
    return left>=0 && top>=0 && left+w<=width && top+h<=height &&
      !placed.some(p=>left<p.right+4 && left+w+4>p.left && top<p.bottom+3 && top+h+3>p.top);
  }
  for (const {position,node,isFloor,level} of labels) {
    node.style.visibility = 'hidden';
    if (onlyFloor && (isFloor || onlyFloor!==level)) continue;
    projected.copy(position).project(camera);
    const x = (projected.x+1)*width/2, y = (1-projected.y)*height/2;
    if (projected.z < -1 || projected.z > 1) continue;
    const w = node.offsetWidth, h = node.offsetHeight;
    let left=x-w/2, top=y-h;
    if (!fits(left,top,w,h)) {
      if (isFloor || floor!=='all' || x<0 || x>width || y<0 || y>height) continue;
      // In the stacked overview, a floor button can cover the room directly below it.
      // Keep the name next to its anchor, using the closest free edge of a nearby label.
      const alternatives=[[left,y+3],[x+4,y-h/2],[x-w-4,y-h/2]];
      for (const box of placed) {
        alternatives.push([left,box.bottom+4],[left,box.top-h-4],[box.right+5,y-h/2],[box.left-w-5,y-h/2]);
      }
      const distance=([l,t])=>Math.hypot(Math.max(l-x,x-l-w,0),Math.max(t-y,y-t-h,0));
      const choice=alternatives.filter(([l,t])=>fits(l,t,w,h)).sort((a,b)=>distance(a)-distance(b))[0];
      if (!choice || distance(choice)>32) continue;
      [left,top]=choice;
    }
    node.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
    node.style.visibility = 'visible';
    placed.push({left,right:left+w,top,bottom:top+h});
  }
}
const hereWorld = new THREE.Vector3(), hereVector = new THREE.Vector3(), hereTip = new THREE.Vector3();
function hereLayer() {
  if (!hereSpot || !model) return null;
  const level = hereSpot.floor ?? (Number.isInteger(floor) ? floor : null);
  const layer = level && displayedFloor(level);
  if (!layer) return null;
  if (floor !== 'all' && floor !== level) return null;
  return layer;
}
function herePosition() {
  const layer = hereLayer();
  if (!layer) return null;
  hereWorld.set(hereSpot.x, hereSpot.y * 1.5 + layer.position.y, hereSpot.z);
  return hereWorld;
}
function focusHere() {
  const target = herePosition();
  if (!target) return;
  const destination = target.clone();
  camera.position.add(destination.clone().sub(controls.target));
  controls.target.copy(destination);
  controls.update();
  zoom(Math.max(camera.zoom, 2));
  invalidate();
}
function positionHere() {
  if (!hereMarker) return;
  const target = herePosition();
  if (!target) { hereMarker.hidden = true; return; }
  hereVector.copy(target).project(camera);
  if (hereVector.z < -1 || hereVector.z > 1) { hereMarker.hidden = true; return; }
  const x = (hereVector.x + 1) * width / 2, y = (1 - hereVector.y) * height / 2;
  hereMarker.hidden = false;
  hereMarker.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  const label = hereMarker.querySelector('.tactical-here-label');
  const labelText = language === 'en' ? 'You are here' : '当前位置';
  if (label.textContent !== labelText) label.textContent = labelText;
  const arrow = hereMarker.querySelector('.tactical-here-arrow');
  if (hereSpot.heading === null) { arrow.style.display = 'none'; return; }
  arrow.style.display = '';
  const dx = -Math.sin(hereSpot.heading), dz = -Math.cos(hereSpot.heading);
  hereTip.set(hereSpot.x + dx * 4, target.y, hereSpot.z + dz * 4).project(camera);
  const tx = (hereTip.x + 1) * width / 2, ty = (1 - hereTip.y) * height / 2;
  arrow.style.transform = `rotate(${Math.atan2(ty - y, tx - x) * 180 / Math.PI + 90}deg)`;
}
// The game stores the floors hundreds of units apart. Preserve their X/Z registration
// and stack the real meshes at closer display heights for the overview.
function assembleFloors(entries,overview) {
  const building = new THREE.Group();
  for (const data of entries) {
    const scoped = sliceBounds ? {...data,meshes:data.meshes.map(mesh=>sliceMesh(mesh,sliceBounds)).filter(mesh=>mesh.indices.length)} : data;
    const layer = makeModel(scoped);
    layer.userData.floor = data.floor;
    layer.position.y = (overview ? (data.floor-1)*125 : 0)-data.bounds[0][1];
    building.add(layer);
  }
  return building;
}
async function focusFromOverview(selected,signal) {
  const layer = model.children.find(item => item.userData.floor === selected);
  if (!layer || reducedMotion.matches || document.hidden) return;
  const destination = new THREE.Vector3();
  const targetHeight = frameFor(layer,floorOffset,destination);
  const startTarget = controls.target.clone(), startEye = camera.position.clone(), startZoom = camera.zoom;
  const targetEye = destination.clone().addScaledVector(floorOffset,span*2.5);
  const startHeight = viewHeight;
  const sides = model.children.filter(item => item !== layer).map(item => [item,item.position.y]);
  const began = performance.now();
  labelLayer.replaceChildren(); labels = [];
  await new Promise(resolve => {
    function advance(now) {
      if (signal.aborted || document.hidden) { resolve(); return; }
      const t = THREE.MathUtils.clamp((now-began)/310,0,1), ease = t*t*(3-2*t);
      for (const [other,initialY] of sides) other.position.y = initialY + Math.sign(other.userData.floor-selected)*ease*span;
      camera.position.lerpVectors(startEye,targetEye,ease);
      controls.target.lerpVectors(startTarget,destination,ease); controls.update();
      camera.zoom = THREE.MathUtils.lerp(startZoom,1,ease);
      setFrustum(THREE.MathUtils.lerp(startHeight,targetHeight,ease));
      invalidate();
      if (t === 1) resolve(); else requestAnimationFrame(advance);
    }
    requestAnimationFrame(advance);
  });
}
async function openFloor(number,id=null) {
  const canFocus = floor === 'all' && number !== 'all' && stage.dataset.state === 'ready' && displayedFloor(number)?.visible;
  floor = number; activeLayer=id; sliceBounds=null;
  visibility.setScope(number,id);
  liftLinks.clear();
  stage.dataset.floor = String(floor);
  stage.dataset.layer=id || '';
  syncSublayers();
  void syncStitch();
  if (number !== 'all') focusedFloor = number;
  for (const el of document.querySelectorAll('#floor-switcher button')) el.setAttribute('aria-pressed',String(el.dataset.floor === String(floor)));
  updateLinks();
  if (!renderer) return;
  request?.abort();
  const own = new AbortController(); request = own;
  controls.enabled = false;
  if (!canFocus) { removeModel(); setStatus('loading'); }
  try {
    if (canFocus) {
      setStatus('focusing');
      for (const tool of mapTools) tool.clear();
      await focusFromOverview(number,own.signal);
      if (request !== own) return;
      removeModel();
    }
    const floorEntries = Promise.all((number === 'all' ? floors : [number]).map(n => getFloorData(n,own.signal)));
    const [entries,atlas,names] = await Promise.all([floorEntries,number!=='all' && readAtlas(),readAreaLabels().catch(()=>null)]);
    if (request !== own) return;
    areaData=names;
    if (id) sliceBounds = modelBounds(atlas.layers.find(layer=>layer.id===id));
    if (atlas) visibility.setScope(number,id,atlas.layers);
    model = assembleFloors(entries,number === 'all');
    scene.add(model); placeEnvironment(); fitFloor(); applyVisibility();
    controls.enabled = true; setStatus('ready'); renderLabels();
    if (hereSpot && !hereFocused && Number.isInteger(floor) && floor === (hereSpot.floor ?? floor)) { hereFocused = true; focusHere(); }
    floorToolsReady=Promise.all([...mapTools.map(tool=>tool.setFloor(number,model.children[0].position.y)),syncLiftLinks()]);
  } catch (error) {
    if (request !== own || own.signal.aborted) return;
    removeModel(); setStatus('error');
    console.warn('Darkwater tactical floor could not be loaded',error);
  }
}
try {
  renderer = new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});
} catch { setStatus('unsupported'); }
if (renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  controls = new OrbitControls(camera,canvas);
  controls.minPolarAngle = THREE.MathUtils.degToRad(9);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(63);
  controls.minZoom = .5; controls.maxZoom = 8; controls.rotateSpeed = .62;
  controls.screenSpacePanning = true;
  controls.addEventListener('change',syncDragMode);
  controls.addEventListener('change',invalidate);
  const options = {
    stage,scene,camera,canvas,controls,invalidate,selectFloor:queueFloor,getLanguage:()=>language,getLayer:()=>activeLayer,
    arrows:createTacticalArrows(scene),
    getFloorLabel:number=>text('floor'+number),onSelectionChange:updateLinks,
    onTeleportNear: embedMode ? requestTeleportNear : null,
    isMapPartVisible:visibility.visible,onLiftVisibilityChange:syncLiftLinks,
    getFloorOffset:number => displayedFloor(number)?.position.y ?? 0,
    getFloorMesh:(number=floor) => displayedFloor(number)?.children.find(mesh => mesh.visible && mesh.name === String(number).padStart(2,'0')),
    getFloorSurfaces(number=floor) {
      const group=displayedFloor(number);
      return group?.visible ? group.children.filter(mesh=>mesh.visible && mesh.isMesh) : [];
    },
    focusPosition(position,detail,maxZoom=Infinity) {
      if (!model) return;
      camera.position.add(position.clone().sub(controls.target));
      controls.target.copy(position);
      controls.update();
      zoom(Math.min(maxZoom,Math.max(camera.zoom,2)));
      // On a phone, aim at the area between the header and the detail sheet.
      if (detail) {
        const top = $('tactical-tools').getBoundingClientRect().bottom;
        const bottom = detail.getBoundingClientRect().top;
        const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
        controls.pan(0, Math.min(0, (top + bottom) / 2 - middle));
      }
    }
  };
  mapPois = createTacticalPois(options);
  personalTools = createPersonalMapTools(options);
  mapTools.push(mapPois,personalTools);
  new ResizeObserver(resize).observe(stage);
  document.addEventListener('visibilitychange',invalidate);
  resize();
}
async function openInitialFloor() {
  const url = new URL(location.href);
  const point = url.searchParams.get('point') || url.searchParams.get('marker');
  if (renderer && point && currentFloor() === 'all') {
    try {
      const level = await resolvePointFloor(point);
      if (floor !== 0) return;
      if (level) {
        queueFloor(level,{keepPoint:true});
        return;
      }
    } catch { /* The floor can still open while marker data is unavailable. */ }
  }
  if (floor === 0) void openFloor(currentFloor(),currentLayer());
}
void openInitialFloor();
translate();
