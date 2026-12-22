import * as THREE from 'three';
import {markerColor, pinBackground, watchColors} from './darkwater-marker-colors.js?v=1b5ebb41e3aeab00';
import './map-symbols.js?v=3929714aed838739';
import {bossGroups,battleEvidence,investmentCondition,shardDropStatus,rallyContainerHint} from './darkwater-boss-rewards.js?v=20261212-planner-1';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadMapScene } from './map-3d-loader.js?v=20261202-pages-live34-1';
import { createNavigation } from './map-3d-navigation.js?v=20261222-suite-4';
import { createRoamController, makeCameraGuard } from './map-3d-roam.js?v=20261222-suite-1';
import { createRoamMinimap } from './map-3d-minimap.js?v=20261202-pages-live34-1';
import { createFloorMinimap } from './map-3d-minimap-data.js?v=20261202-darkwater';
import { createRoadmarkTool } from './map-3d-roadmarks.js?v=20261222-suite-3';

const VERSION = '20261202-map-data-34';
const MAPS = {
  darkwater:{id:'darkwater',name:['黑水基地','Darkwater Research Center'],pointsTitle:['黑水点位','Darkwater markers'],apiName:'dukeDarkwater3D'},
  suburbs:{id:'suburbs',name:['城郊幻境','Suburbs Illusion'],pointsTitle:['城郊点位','Suburbs markers'],apiName:'dukeSuburbs3D'},
  janus:{id:'janus',name:['雅努斯幻境','Janus Illusion'],pointsTitle:['雅努斯点位','Janus markers'],apiName:'dukeJanus3D'}
};
const MAP = MAPS[document.body.dataset.map] || MAPS.suburbs;
const layerId = MAP.id === 'darkwater' ? window.DUKE_DARKWATER_LAYERS.fromSearch(location.search) : null;
const DATA_ROOT = `./assets/maps3d/${MAP.id}/` + (layerId ? `layers/${layerId}/` : '');
const POINTS_VERSION = MAP.id === 'darkwater' ? '20261210-map-update-1' : '20261107-refresh-launch-1';
const FILTER_KEY = `duke-${MAP.id}-3d-filters-v1`;
const NAV_URL = `./extraction/navmesh-research/${MAP.id}-navmesh.json`;
const LANGUAGE_KEY = 'duke-language-v1';
const DEFAULT_MAX_POLAR_ANGLE = Math.PI*.495;
// Roam-core port: orbit camera collision guard. stitched/stitchGroups stay
// stubs until the stitch port (PR5) fills them with the nine-layer view.
const stitched=false;
const stitchGroups=[];
let orbitGuard=null,orbitGuardCount=-1,orbitClampAt=0;
function allCollisionMeshes(){
  if(stitchGroups.length)return stitchGroups.flatMap(group=>group.userData.collisionMeshes??group.children);
  return model?.userData.collisionMeshes??model?.children??[];
}
function ensureOrbitGuard(){
  // Rebuild when more slices finished streaming in.
  const meshes=allCollisionMeshes();if(!meshes.length)return;
  if(orbitGuard&&orbitGuardCount===meshes.length)return;
  orbitGuard=makeCameraGuard(meshes);orbitGuardCount=meshes.length;
}
function clampOrbitCamera(){
  if(!orbitGuard||!controls||!camera)return;
  const now=performance.now();
  if(now-orbitClampAt<40)return;
  orbitClampAt=now;
  const offset=camera.position.clone().sub(controls.target),distance=offset.length();
  if(distance<.5)return;
  const safe=orbitGuard.distance(controls.target,camera.position);
  if(safe<distance-.05){camera.position.copy(controls.target).addScaledVector(offset.divideScalar(distance),safe);camera.updateMatrixWorld();}
}
// Offline patch: two inter-zone doors the native navigation bake left as
// non-walkable gaps (author's point 1 = 样本收押区↔供电中心, point 2 =
// 安保中心↔样本收押区). Each gate maps a doorway edge on one side to the
// facing doorway edge on the other. Local polygon ids + world-space endpoints.
const NATIVE_DOOR_GATES={
  'layer02-1':[
    {a:993,b:999,a1:[8.400001,455.804108,163.600006],a2:[11.733334,455.804108,163.648315],b1:[8.333334,455.804108,164.333344],b2:[11.733334,455.804108,164.333344]},
    {a:993,b:996,a1:[11.733334,455.804108,163.648315],a2:[13,455.804108,163.666672],b1:[11.733334,455.804108,164.333344],b2:[13.066668,455.804108,164.400009]},
    {a:476,b:467,a1:[9,455.804108,61.800003],a2:[13.066668,455.804108,61.800003],b1:[8.933333,455.670746,60.733337],b2:[13.066668,455.670746,60.733337]},
  ],
};
function withLocalDoorGates(data){
  const gates=NATIVE_DOOR_GATES[data.layerId];
  return gates?.length?{...data,gates:[...(data.gates||[]),...gates]}:data;
}
const $ = id => document.getElementById(id);
const UI = {
  backAtlas:['返回探索地图','Back to exploration map'],
  roamEnter:["漫游", "Roam"],
  roamControls:["漫游控制", "Roam controls"],
  currentRoom:["当前房间","Current room"],
  unnamedArea:["未命名区域","Unnamed area"],
  roomsUnavailable:["房间数据暂不可用","Room data unavailable"],
  roamRun:["跑步", "Run"],
  roamFly:["飞行", "Fly"],
  roamExit:["退出", "Exit"],
  roamHelp:["操作说明", "Controls"],
  roamDesktopHelp:["WASD 移动 · 左键拖动环视 · V 锁定视角 · M 探索地图（F 传送 · 按住 Alt 唤出鼠标）", "WASD to move · Left-drag to look · V locks the view · M explore map (F travel · hold Alt for cursor)"],
  roamFlyHelp:["Space 上升 · C 下降 · 点按 Shift 切换加速。Ctrl+W 会关闭网页。", "Space to rise · C to descend · Tap Shift to toggle speed. Ctrl+W closes the tab."],
  roamTouchHelp:["方向键移动 · 拖动环视 · ↑/↓ 升降 · 点按加速", "Arrows to move · Drag to look · ↑/↓ to fly · Tap Faster"],
  roamMoveControls:["移动方向", "Movement controls"],
  roamForward:["向前移动", "Move forward"],
  roamBackward:["向后移动", "Move backward"],
  roamLeft:["向左移动", "Move left"],
  roamRight:["向右移动", "Move right"],
  roamUp:["上升", "Rise"],
  roamDown:["下降", "Descend"],
  roamFast:["加速", "Faster"],
  roamRunStatus:["第三人称 · 跑步", "Third person · Run"],
  roamFlyStatus:["第三人称 · 飞行", "Third person · Fly"],
  roamLiftHelp:['点带箭头的电梯、升降台或梯厅通道可切换分图。仅供模拟，实际通行以本局为准。','Tap a lift, platform or hall passage marked with an arrow to change maps. In-game access depends on your run.'],
  roamLoading:["准备漫游…", "Preparing roam…"],
  roamLoadFailed:["漫游暂时未能载入，请重试。", "Roaming could not load. Please retry."],
  roamNoGround:["请飞到地面附近，再切换跑步。", "Fly close to the ground before switching to Run."],
  roamNoSpawn:["附近没有可跑动位置，请换一个区域再试。", "No running start is available. Try another area."],
  qualityClear:['清晰','Clear'], qualityFast:['流畅','Fast'], quality:['画质','Quality'], switchQuality:['切换为','Switch to'],
  title:MAP.name, back2d:['返回 2D 地图','Back to 2D'], operation:['OPERATION BAGEL','OPERATION BAGEL'], pointsTitle:MAP.pointsTitle, resetFilters:['重置筛选','Reset filters'], types:['点位类型','Marker types'], selectAll:['全选','All'], clearAll:['清空','None'], statuses:['刷新分类','Spawn conditions'], multiSelect:['可多选','Multi-select'], sourcesFloors:['图层来源与楼层','Sources & floors'], floor:['楼层标记','Floor label'], allFloors:['全部楼层','All floors'], unknownFloor:['楼层未注明','Unspecified floor'], searchResults:['搜索结果','Search results'], readMap:['地图说明','Map notes'], pointCaveat:['标记不保证每局刷新或掉落。','Markers do not guarantee spawns or drops.'], heightCaveat:['配准位置与高度仅供参考，未标楼层仍待核验。','Registered positions and heights are approximate; unlabelled floors remain unverified.'], sourceCaveat:['不同来源可能重复标注同一敌人。','Different sources may mark the same enemy.'], personalCaveat:['读取本浏览器的 2D 个人点位，筛选选择单独保存。','Personal 2D markers from this browser are included. These filters are saved separately.'], sourceCredit:['资料标点：@KELZERO / 社区资料 / 客户端配置','Markers: @KELZERO / community sources / client configuration'], saved:['筛选自动保存在本机','Filters saved in this browser'], filters:['筛选','Filters'], mapTitle:[`${MAP.name[0]} · 全区域`,`${MAP.name[1]} · Full map`], switchMap:['切换地图','Switch map'], labels:['编号','IDs'], top:['俯视','Top'], overview:['总览','Overview'], perspective:['自由视角','Orbit view'], retry:['重新加载','Reload'], noPoints:['没有符合筛选的点位','No matching markers'], mapUp:['2D 上方','2D map up'], controls:['左键旋转 · 右键平移 · 滚轮缩放','Drag to orbit · Right-drag to pan · Scroll to zoom'], touchControls:['单指旋转 · 双指缩放 / 平移','One finger to orbit · Two fingers to zoom / pan'], legend:['○ 随机　◇ 条件　? 待核验','○ Random　◇ Conditional　? Unverified'], searchPlaceholder:['搜索名称、编号、备注','Search names, IDs, notes'], loadingTitle:[`正在打开${MAP.name[0]}`,`Opening ${MAP.name[1]}`], loadingData:['读取场景与点位…','Loading scene and markers…'], loadingGeometry:['读取地图模型…','Loading map geometry…'], loadingMaterials:['正在载入贴图','Loading textures'], loadingComplete:['整理场景…','Preparing scene…'], loadFailed:['地图未能完整加载','Map could not finish loading'], webglFailed:layerId ? ['浏览器无法启动 3D 渲染，请启用硬件加速后重试。','3D rendering is unavailable. Enable hardware acceleration and reload.'] : ['浏览器无法启动 3D 渲染。请启用硬件加速，或返回 2D 地图。','3D rendering is unavailable. Enable browser hardware acceleration or return to the 2D map.'], networkFailed:['资源读取失败，请重试。','An asset could not be loaded. Please retry.'], contextLost:['3D 渲染已中断，请重新加载地图。','The 3D graphics context was lost. Please reload the map.'], shown:['显示','Shown'], total:['共','Total'], pointUnit:['个点位','markers'], onScreen:['当前视野','In view'], allSelected:['已显示全部类型','All types shown'], noneSelected:['已隐藏全部类型','All types hidden'], filterSaved:['筛选已保存','Filters saved'], storageFailed:['浏览器暂时无法保存，当前选择仍然有效。','Browser storage is unavailable. Your current selections still work.'], unknown:['待核验','Unverified'], candidate:['配置候选','Configuration candidate'], approximate:['参考位置','Approximate position'], source:['来源','Source'], floorLabel:['楼层','Floor'], position:['位置','Position'], originalPosition:['原始游戏坐标','Original game coordinates'], estimatedHeight:['导航面参考高度','Estimated navigation height'], unresolvedHeight:['高度待核验','Unverified elevation'], sourceRegistered:['资料图配准','Registered from source map'], focus:['定位到这里','Focus here'], notPositioned:['该点位缺少可靠坐标，暂列在清单中。','This marker has no reliable position and is listed without a map pin.'], conditionalNote:['按本局条件开启，不保证刷新。','Availability depends on the current run.'], randomNote:['随机刷新，不保证物资种类或掉落。','Random spawn; item types and drops are not guaranteed.'], candidateNote:['候选位置与楼层仅供参考，刷新未实测；不参与导航。','Candidate position and floor are references. Spawns are unverified; excluded from navigation.'], fixedNote:['原图固定标注不等于每局开启，也不保证掉落。','A fixed source-map marker does not guarantee availability or a drop.'], unknownNote:['该点的刷新条件仍待核验。','The spawn conditions for this location remain unverified.'], sourceDetails:['点位与来源说明','Marker details & sources'], personal:['个人标记','Personal markers'], personalSource:['本浏览器的 2D 个人标记','Personal 2D markers in this browser'], close:['关闭','Close'], theme:['切换主题','Toggle theme'], search:['搜索点位','Search markers'], topLabel:['俯视 · 与 2D 同向','Top · 2D orientation'], hiddenByFilter:['已关闭所选点位详情','Selected marker hidden'], noSearch:['没有搜索结果','No search results'], unresolvedCount:['个点位待定位','markers need positioning'], unplacedTitle:['待定位点位','Markers awaiting placement'], unresolvedPosition:['位置待核验','Unverified position'], sourceLink:['查看来源 ↗','View source ↗'], materialWarning:['部分贴图未能加载，当前画面尚不完整。','Some textures failed to load. The scene is incomplete.'], loadingPoints:['读取点位中…','Loading markers…'], downloaded:['已读取','Downloaded'], loaded:['已载入','Loaded']
};
const SYMBOLS = {
  data_chassis:'M-5-6H5V6H-5Z M-3-3H3 M-3 0H3 M-3 3H-1',
  electronic:'M-5-5H5V5H-5Z M-5-2H5 M-2 1H2 M0-1V3', mechanical:'M-5-4H5V5H-5Z M-5-1H5 M-2-4V-6H2V-4 M-1 1H1V3H-1Z', gear:'M-6-3H6V5H-6Z M-3-3V-5H3V-3 M-6 0H6 M-2 0V2H2V0', medical:'M-2-6H2V-2H6V2H2V6H-2V2H-6V-2H-2Z', briefcase:'M-6-3H6V5H-6Z M-2-3V-5H2V-3 M-6 0H6', trash:'M-4-3H4L3 6H-3Z M-6-5H6 M-2-5V-7H2V-5 M-1-1V3 M2-1V3', keyroom:'M-1 0H6 M3 0V3 M6 0V2', spawn:'M0-6L5 5L0 2L-5 5Z', exit:'M0-6H-5V6H0 M-1 0H7 M4-3L7 0L4 3', portal:'M-2-6L5-2L2 5L-5 2Z', custom:'M0-6V6 M-6 0H6', gem_enemy:'M0-6L4-2L3 4L0 6L-3 4L-4-2Z M-4-2H4 M0-6V6', trial_table:'M-5-4H5V2H-5Z M-3 2L-4 6 M3 2L4 6 M-2-1H2 M0-3V1', spooky_box:'M-5-4H5V5H-5Z M-5-1H5 M-2 2H-1 M1 2H2 M-2-4L0-6L2-4', withdraw_beacon:'M-4 6V-6L5-4L1-1L-4-2 M-6 6H-1', enemy:'M-6-5L-2-3H2L6-5V5H-6Z M-4-1L-1 1 M4-1L1 1', phantom:'M0-7L7 0L0 7L-7 0Z M-3-1V2 M3-1V2'
};
const CANDIDATE_TYPES = new Set(['gem_enemy','trial_table','spooky_box','withdraw_beacon']);
const state = { data:null, points:[], filtered:[], filteredMarkers:[], filteredPlaced:0, markerRevision:0, markers:new Map(), types:new Set(), statuses:new Set(), layers:new Set(), query:'', floor:'all', labels:false, quality:null, selected:null, language:'zh-CN', sceneReady:false, ready:false, modelStats:null, textureFailures:[], top:false, onScreen:0, renderRequested:false, pointPositions:new Map(), loading:{kind:'loadingData'}, error:null };
let roam=null,roamBusy=false,roamGeneration=0,lastFrameTime=0;
let minimap=null;
const roomLabel = $('roam-room');
let roomsReady = false, roomsFailed = false, lastRoomPose = null, currentRoom = null;
let savedFilters = null;
try { savedFilters = JSON.parse(localStorage.getItem(FILTER_KEY) || 'null'); } catch { /* Invalid saved filters use defaults. */ }
const filterVersion = MAP.id === 'darkwater' ? 5 : 1;
if (MAP.id === 'darkwater' && !(savedFilters?.version >= 5) && Array.isArray(savedFilters?.types) && savedFilters.types.includes('boss_reward')) {
  savedFilters.types = [...new Set([...savedFilters.types,'boss_encounter','boss_contract'])];
}
if (MAP.id === 'darkwater' && !(savedFilters?.version >= 3) && Array.isArray(savedFilters?.types) && savedFilters.types.includes('portal')) {
  savedFilters.types = [...new Set([...savedFilters.types, 'elevator'])];
}
if (MAP.id === 'darkwater' && !(savedFilters?.version >= 2) && Array.isArray(savedFilters?.types) && savedFilters.types.includes('container')) {
  savedFilters.types = [...new Set([...savedFilters.types,'data_chassis','server_rack','gear'])];
}
if (MAP.id === 'darkwater' && !(savedFilters?.version >= 4) && Array.isArray(savedFilters?.types) && savedFilters.types.includes('container')) {
  const split = Object.entries(window.DUKEMapSymbols.darkwaterTypes).filter(([,v])=>v[3]==='container').map(([k])=>k);
  savedFilters.types = [...new Set([...savedFilters.types,...split])];
}
state.quality=['clear','fast'].includes(savedFilters?.quality)?savedFilters.quality:'fast';
try { state.language = localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'zh-CN'; } catch { /* Defaults remain usable. */ }
const requestedLanguage = new URLSearchParams(location.search).get('lang');
if (requestedLanguage === 'en' || requestedLanguage === 'zh-CN') state.language = requestedLanguage;
const t = key => (UI[key] || [key,key])[state.language === 'en' ? 1 : 0];
const localized = (record, key='label') => {const raw=String(record?.[key]||'');return state.language==='en'?String(record?.[`${key}En`]||(record?.personal?raw:window.DUKE_I18N?.english(raw)||raw)):raw;};
const node = (tag, className, text) => { const element=document.createElement(tag); if(className)element.className=className; if(text !== undefined)element.textContent=text; return element; };
const validPosition = p => Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
const isCandidate = p => CANDIDATE_TYPES.has(p.type) || /candidate|client33/.test(p.layer || '') || p.status==='candidate';
const pointName = p => localized(p,'name') || localized(p,'label') || p.id;
const pointId = p => p.personal ? p.sourceId || p.id : p.id;
const typeInfo = id => state.data?.types.find(item=>item.id===id) || {id,label:id,labelEn:id,color:'#b4c6ce'};
const statusInfo = id => state.data?.statuses.find(item=>item.id===id) || {id,label:id,labelEn:id};
const layerInfo = id => state.data?.layers.find(item=>item.id===id) || {id,label:id,labelEn:id};
const pointColor = p => MAP.id==='darkwater' && !p.personal ? markerColor(p) : /^#[0-9a-fA-F]{3,8}$/.test(p.color || '') ? p.color : typeInfo(p.type).color || '#b4c6ce';
function icon(type,color,point) {
  const url=window.DUKEMapSymbols.nativeIcon(type,point);
  if (!url) return lineIcon(type,color);
  const image=new Image(18,18);
  image.alt='';
  image.style.objectFit='contain';
  image.addEventListener('error',()=>image.replaceWith(lineIcon(type,color)),{once:true});
  image.src=url;
  return image;
}
function lineIcon(type,color) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','-9 -9 18 18'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('fill','none'); svg.setAttribute('stroke',color||'#b4c6ce'); svg.setAttribute('stroke-width','1.8'); svg.setAttribute('stroke-linecap','round'); svg.setAttribute('stroke-linejoin','round');
  const glyph=type==='ore_boss'?'enemy':type;
  const path=document.createElementNS(ns,'path'); path.setAttribute('d',SYMBOLS[glyph]||window.DUKEMapSymbols.iconPath(glyph)||SYMBOLS.custom); svg.append(path);
  if(type==='keyroom'||type==='portal'){const circle=document.createElementNS(ns,'circle');circle.setAttribute('r',type==='keyroom'?'3':'2');circle.setAttribute('cx',type==='keyroom'?'-3':'0');svg.append(circle);}
  return svg;
}
function toast(message) { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(toast.timer); toast.timer=setTimeout(()=>$('toast').hidden=true,3200); }
function saveFilters() {
  try { const values=state.data?{version:filterVersion,types:[...state.types],statuses:[...state.statuses],layers:[...state.layers],floor:state.floor,labels:state.labels,quality:state.quality}:{...savedFilters,version:filterVersion,labels:state.labels,quality:state.quality};localStorage.setItem(FILTER_KEY,JSON.stringify(values)); }
  catch { toast(t('storageFailed')); }
}
function mapUrl(path) {
  const url = new URL(path, location.href);
  if (state.language === 'en' || new URLSearchParams(location.search).has('lang')) url.searchParams.set('lang', state.language);
  return url.href;
}
function applyLanguage() {
  if (layerId) window.DUKE_DARKWATER_LAYERS.sync3D(state.language);
  else document.querySelector('.back-link').href = mapUrl(`./?map=${MAP.id}`);
  document.documentElement.lang=state.language; document.documentElement.dataset.language=state.language;
  document.title=`${t('title')} · 3D ${state.language==='en'?'Map':'地图'} — DUKE`;
  for(const element of document.querySelectorAll('[data-ui]')) element.textContent=t(element.dataset.ui);
  for(const element of document.querySelectorAll('[data-ui-aria]'))element.ariaLabel=t(element.dataset.uiAria);
  $('language-toggle').textContent=state.language==='en'?'中文':'EN'; $('language-toggle').ariaLabel=state.language==='en'?'切换为中文':'Switch to English';
  $('point-search').placeholder=t('searchPlaceholder'); $('point-search').ariaLabel=t('search');
  for(const id of ['close-filters','close-detail','sidebar-shade']) $(id).ariaLabel=t('close');
  document.querySelector('[data-theme-toggle]').ariaLabel=t('theme');
  $('view-label').textContent=t(state.top?'topLabel':'perspective');
  $('scene-canvas').ariaLabel=state.language==='en'?`Interactive 3D map of ${MAP.name[1]}`:`可旋转、缩放的${MAP.name[0]}三维地图`;
  $('map-selector').ariaLabel=t('switchMap');for(const option of $('map-selector').options)option.textContent=MAPS[option.value].name[state.language==='en'?1:0];
  $('filter-panel').ariaLabel=t('filters'); $('point-detail').ariaLabel=state.language==='en'?'Marker details':'点位详情';
  $('zoom-in').ariaLabel=state.language==='en'?'Zoom in':'放大'; $('zoom-out').ariaLabel=state.language==='en'?'Zoom out':'缩小';
  updateQuality();
  if(state.data){buildFilters(); updateFiltered(false); if(state.selected)showDetail(state.selected);}
  updateLoadingText();renderRoamUi();
}
function checkboxRow(info,group,className) {
  const label=node('label',className), input=node('input'); input.type='checkbox';input.value=info.id;input.checked=state[group].has(info.id);input.dataset.filter=group;
  label.append(input);
  if(group==='types'){const symbol=node('span','type-symbol');symbol.append(icon(info.id,info.color));label.append(symbol);}
  label.append(node('span',group==='types'?'type-name':'',localized(info)));
  if(group==='types'){const count=node('span','type-count');count.dataset.countType=info.id;label.append(count);}
  input.addEventListener('change',()=>{input.checked?state[group].add(info.id):state[group].delete(info.id);updateFiltered();});
  return label;
}
function buildFilters() {
  $('type-filters').replaceChildren(...state.data.types.map(info=>checkboxRow(info,'types','type-row')));
  $('status-filters').replaceChildren(...state.data.statuses.map(info=>checkboxRow(info,'statuses','chip')));
  $('layer-filters').replaceChildren(...state.data.layers.map(info=>checkboxRow(info,'layers','layer-row')));
  $('floor-filter').value=state.floor; $('toggle-labels').setAttribute('aria-pressed',String(state.labels));
}
function isDarkwaterBattle(p) {
  return MAP.id==='darkwater' && !p.personal && Object.hasOwn(bossGroups,p.type);
}
function battleRoom(p) {
  if (!roomsReady || !p.worldPosition || !isDarkwaterBattle(p)) return null;
  const {x,y,z}=p.worldPosition;
  return window.darkwaterRegions.roomAt(x,y+.5,z,layerId);
}
function isHiddenMarker(p) {
  return MAP.id==='darkwater' && !p.personal && window.DUKEPointVisibility.hidden('darkwater').has(p.id);
}
function matches(p,ignoreType=false) {
  if(isHiddenMarker(p))return false;
  if(!ignoreType&&!state.types.has(p.type))return false;
  if(!state.statuses.has(p.status)||!state.layers.has(p.layer))return false;
  if(state.floor==='unknown'&&p.floors?.length)return false;
  if(!['all','unknown'].includes(state.floor)&&!p.floors?.some(f=>String(f)===state.floor))return false;
  if(state.query){
    const terms=[p.id,p.sourceId,p.name,p.nameEn,p.label,p.labelEn,p.note,p.noteEn,p.region,p.regionEn,localized(typeInfo(p.type)),localized(layerInfo(p.layer))];
    if(isDarkwaterBattle(p)){
      const room=battleRoom(p);
      terms.push(...bossGroups[p.type],p.sourceLabel,p.sourceLabelEn,room?.zh,room?.en,...(p.variants||[]).flatMap(v=>[v.name,v.nameEn]));
      if(p.type==='boss_reward')terms.push('Hematite Shards');
    }
    if(!terms.filter(Boolean).join(' ').toLocaleLowerCase().includes(state.query.toLocaleLowerCase()))return false;
  }
  return true;
}
function resetFilters() {
  state.types=new Set(state.data.types.map(item=>item.id));state.statuses=new Set(state.data.statuses.map(item=>item.id));state.layers=new Set(state.data.layers.map(item=>item.id));state.floor='all';state.query='';$('point-search').value='';buildFilters();updateFiltered();
}
const dwLayers = layerId && window.DUKE_DARKWATER_LAYERS;
const liftMarkers = new Map();
function transferLabel(point,stop) {
  return pointName(point)+' '+stop.arrow+' '+dwLayers.label(stop.other,state.language);
}
function syncLiftMarkers() {
  for(const [marker,stop] of liftMarkers) {
    const p=marker.point, name=pointName(p);
    marker.ariaLabel=roam?.active?transferLabel(p,stop):name;
    marker.title=roam?.active?marker.ariaLabel:name+' · '+localized(statusInfo(p.status));
    marker.querySelector('.lift-destination').textContent=dwLayers.label(stop.other,state.language);
  }
}
function activateMarker(p,focus) {
  if (isHiddenMarker(p)) return;
  const stop=roam?.active && dwLayers?.departure(p,layerId);
  if (!stop) return selectPoint(p,focus);
  resetRoamTouch();
  roam.clearInput();
  setFiltersOpen(false);
  toast((state.language==='en'?'Going to ':'前往')+dwLayers.label(stop.other,state.language)+'…');
  dwLayers.travel(p,roam.getState());
}
// View-lock interaction: F uses the nearest departable lift/portal stop.
function nearestTravelStop(){
  const rs=roam?.getState?.();if(!rs?.active||!dwLayers)return null;
  const [px,py,pz]=rs.position;let best=null,bestScore=Infinity;
  for(const [marker,stop] of liftMarkers){
    const p=marker.point,pos=state.pointPositions.get(p.id);if(!pos)continue;
    const dy=pos.y-py;if(Math.abs(dy)>2.8)continue;
    const dx=pos.x-px,dz=pos.z-pz,d2=dx*dx+dz*dz;if(d2>25)continue;
    const score=d2+dy*dy;if(score<bestScore){bestScore=score;best={point:p,stop};}
  }
  return best;
}
function interactNearestStop(){
  const near=nearestTravelStop();
  if(!near){toast(state.language==='en'?'No lift or passage in reach':'附近没有可传送的电梯或通道');return false;}
  activateMarker(near.point,false);return true;
}
function updateInteractPrompt(){
  const el=$('roam-interact'),rs=roam?.getState?.();if(!el)return;
  if(!rs?.active||!rs.pointerLocked){if(!el.hidden)el.hidden=true;return;}
  const en=state.language==='en',near=nearestTravelStop();
  const text=near?(en?`F · Travel · ${pointName(near.point)} → ${dwLayers.label(near.stop.other,state.language)}`:`F 传送 · ${pointName(near.point)} → ${dwLayers.label(near.stop.other,state.language)}`)
    :(en?'Alt: cursor · F: travel · Esc: unlock':'Alt 唤出鼠标 · F 传送 · Esc 解锁');
  if(el.textContent!==text)el.textContent=text;
  if(el.hidden)el.hidden=false;
}
function updateFiltered(persist=true) {
  state.filtered=state.points.filter(p=>matches(p));const selectedIds=new Set(state.filtered.map(p=>p.id));
  state.filteredMarkers=state.filtered.flatMap(p=>{const marker=state.markers.get(p.id);return marker?[{point:p,marker,position:state.pointPositions.get(p.id)}]:[];});
  state.filteredPlaced=state.filteredMarkers.length;state.markerRevision++;
  for(const [id,marker] of state.markers){const filtered=selectedIds.has(id),name=pointName(marker.point);if(!filtered&&!marker.hidden)marker.hidden=true;marker.dataset.filtered=String(filtered);marker.ariaLabel=name;marker.title=`${name} · ${localized(statusInfo(marker.point.status))}`;const label=marker.querySelector('.marker-label'),text=state.selected?.id===id?name:pointId(marker.point);if(label.textContent!==text)label.textContent=text;}
  if(state.selected&&!selectedIds.has(state.selected.id))closeDetail();
  else if(state.selected)showBattleNeighbors(state.selected);
  if(layerId)window.DUKEPointVisibility.renderList($('roam-hidden-points'),'darkwater',state.points);
  for(const element of document.querySelectorAll('[data-count-type]')){const id=element.dataset.countType,total=state.points.filter(p=>p.type===id).length,shown=state.filtered.filter(p=>p.type===id).length;element.textContent=`${shown} / ${total}`;}
  $('filter-count').textContent=state.language==='en'?`${state.filtered.length} / ${state.points.length} markers`:`${state.filtered.length} / ${state.points.length} 个点位`;
  $('empty-points').hidden=!state.points.length||state.filtered.length!==0||!state.sceneReady;
  $('marker-layer').classList.toggle('show-labels',state.labels);
  const unresolved=state.filtered.filter(p=>!validPosition(p.position));$('results-section').hidden=!state.query&&!unresolved.length;$('results-title').textContent=t(state.query?'searchResults':'unplacedTitle');
  const results=state.query?state.filtered.slice(0,100):unresolved;$('result-count').textContent=String(state.query?state.filtered.length:unresolved.length);
  $('search-results').replaceChildren(...results.map(p=>{
    const button=node('button','search-result');button.type='button';button.append(node('span','',pointName(p)),node('small','',`${localized(typeInfo(p.type))} · ${pointId(p)}${!validPosition(p.position)?` · ${t('unresolvedPosition')}`:''}`));
    const stop=dwLayers?.departure(p,layerId);
    if(stop)button.append(node('span','lift-search',stop.arrow+' '+dwLayers.label(stop.other,state.language)));
    button.addEventListener('click',()=>activateMarker(p,true));
    return button;
  }));
  if(state.query&&!results.length)$('search-results').append(node('p','muted',t('noSearch')));
  syncLiftMarkers();
  if(persist)saveFilters();requestRender();updateCounter();
}
function makeMarkers() {
  $('marker-layer').replaceChildren();state.markers.clear();liftMarkers.clear();state.pointPositions.clear();const fragment=document.createDocumentFragment();
  for(const p of state.points){
    if(!validPosition(p.position))continue;
    const marker=node('button','map-marker');marker.type='button';marker.dataset.pointId=p.id;marker.point=p;marker.style.setProperty('--point-color',pointColor(p));marker.hidden=true;
    if (MAP.id==='darkwater' && !p.personal) marker.style.setProperty('--marker-bg',pinBackground(pointColor(p)));
    if(p.status==='random_source'||p.status==='random')marker.classList.add('random');if(isCandidate(p))marker.classList.add('candidate');
    const symbol=node('span','marker-icon');symbol.append(icon(p.type,pointColor(p),p));marker.append(symbol);
    const badge=p.status==='conditional'?'◇':p.status==='random_source'||p.status==='random'?'○':p.status==='unknown'||isCandidate(p)?'?':'';if(badge)marker.append(node('span','point-status',badge));
    marker.append(node('span','marker-label',pointId(p)));marker.addEventListener('click',event=>{event.stopPropagation();activateMarker(p,false);});
    const stop=dwLayers?.departure(p,layerId);
    if(stop){
      liftMarkers.set(marker,stop);
      marker.classList.add('lift-stop');
      const letter=p.name.match(/\b[A-F]\b/)?.[0]||'';
      const badge=node('span','lift-arrow',stop.arrow+letter);
      badge.ariaHidden='true';
      marker.append(badge,node('span','lift-destination'));
    }
    marker.addEventListener('focus',()=>marker.classList.add('keyboard-focus'));marker.addEventListener('blur',()=>marker.classList.remove('keyboard-focus'));
    fragment.append(marker);state.markers.set(p.id,marker);state.pointPositions.set(p.id,new THREE.Vector3(...p.position));
  }
  $('marker-layer').append(fragment);
}
if (MAP.id==='darkwater') watchColors(()=>{
  for (const marker of state.markers.values()) {
    if (marker.point.personal) continue;
    const color=pointColor(marker.point);
    marker.style.setProperty('--point-color',color);
    marker.style.setProperty('--marker-bg',pinBackground(color));
    marker.querySelector('svg')?.setAttribute('stroke',color);
  }
  if (state.selected && !state.selected.personal) showDetail(state.selected);
});
function clearSelectedMarker() {const marker=state.selected&&state.markers.get(state.selected.id);if(!marker)return;marker.classList.remove('selected');const label=marker.querySelector('.marker-label'),text=pointId(marker.point);if(label.textContent!==text)label.textContent=text;}
function hasTacticalLink(point) {
  return point?.map === 'darkwater' && point.layer === 'config' && !point.personal;
}
function syncTacticalLink(p) {
  if(!layerId)return;
  const url=new URL(location.href);
  url.searchParams.delete('marker');
  if(hasTacticalLink(p))url.searchParams.set('point',p.id);
  else url.searchParams.delete('point');
  if(url.href!==location.href)history.replaceState(history.state,'',url);
  dwLayers.setTacticalPoint(p);
}
function closeDetail() { clearSelectedMarker();state.selected=null;state.markerRevision++;$('point-detail').hidden=true;syncTacticalLink(null);requestRender(); }
function selectPoint(p,focus=false) {
  if(isHiddenMarker(p))return;
  clearSelectedMarker();state.selected=p;state.markerRevision++;const marker=state.markers.get(p.id);marker?.classList.add('selected');if(marker)marker.querySelector('.marker-label').textContent=pointName(p);showDetail(p);
  if(focus){focusPoint(p);setFiltersOpen(false);}requestRender();
}
function detailMeta(label,value) {const wrapper=node('div');wrapper.append(node('dt','',label),node('dd','',value));return wrapper;}
// Some encounter anchors sit directly on a stash or a contract target in the same room.
function showBattleNeighbors(p) {
  const panel=$('detail-content').querySelector('.battle-neighbors');
  if(!panel)return;
  panel.replaceChildren();
  const at=state.pointPositions.get(p.id);
  const nearby=state.filteredMarkers.filter(({point,position})=>point.id!==p.id && hasTacticalLink(point)
    && (isDarkwaterBattle(p)||isDarkwaterBattle(point)) && at.distanceToSquared(position)<=2.25);
  panel.hidden=!nearby.length;
  if(!nearby.length)return;
  panel.append(node('span','',state.language==='en'?'Nearby markers':'附近点位'));
  for(const {point} of nearby){
    const button=node('button','',pointName(point));
    button.type='button';
    button.dataset.neighbor=point.id;
    button.addEventListener('click',()=>selectPoint(point));
    panel.append(button);
  }
}
function showDetail(p) {
  syncTacticalLink(p);
  const content=$('detail-content');content.replaceChildren();const type=node('div','detail-type'),symbol=node('span','type-symbol');symbol.append(icon(p.type,pointColor(p),p));type.append(symbol,node('span','',localized(typeInfo(p.type))));content.append(type,node('h2','',pointName(p)),node('div','detail-id',pointId(p)));
  const badges=node('div','detail-badges');badges.append(node('span','',localized(statusInfo(p.status))));if(isCandidate(p))badges.append(node('span','candidate-badge',t('candidate')));if(p.approximate)badges.append(node('span','',t('approximate')));content.append(badges);
  if(hasTacticalLink(p)&&validPosition(p.position)){
    const hide=node('button','text-button',state.language==='en'?'Hide this marker':'隐藏此点');
    hide.type='button';hide.dataset.hidePoint=p.id;
    hide.onclick=()=>window.DUKEPointVisibility.hide('darkwater',p.id);content.append(hide);
    content.append(node('div','battle-neighbors'));
    showBattleNeighbors(p);
  }
  const sourceNotes=node('details','room-details point-source-details');sourceNotes.append(node('summary','',t('sourceDetails')));const note=localized(p,'note');
  const battle=isDarkwaterBattle(p);
  const evidence=battle && battleEvidence(p,state.language);
  if(note)(battle||p.type==='elevator'||(MAP.id==='darkwater' && (p.type==='exit'||p.type==='portal'||p.facilitySubtype||p.mapIconId===160716))?content:sourceNotes).append(node('p','detail-note',note));
  if(p.conditions?.length){const conditions=node('div','detail-conditions');conditions.append(node('strong','',state.language==='en'?'Conditions':'刷新条件'));for(const condition of p.conditions){const text=typeof condition==='string'?localized({label:condition}):localized(condition,'description')||localized(condition);conditions.append(node('p','',text));}content.append(conditions);}
  const floorLabel=battle&&layerId?window.DUKE_DARKWATER_LAYERS.label(layerId,state.language):null;
  const floorNumber=p.floors?.length?p.floors.map(f=>Number(f)===-1?'B1':`${f}F`).join(' / '):'';
  const floorMeta=node('dl','detail-meta');floorMeta.append(detailMeta(t('floorLabel'),[floorNumber,floorLabel,battleRoom(p)?.[state.language==='en'?'en':'zh']].filter(Boolean).join(' · ')||t('unknownFloor')));content.append(floorMeta);const meta=node('dl','detail-meta');meta.append(detailMeta(t('source'),localized(layerInfo(p.layer))));
  const posLabel=!validPosition(p.position)?t('unresolvedPosition'):p.positionStatus==='original-world'?t('originalPosition'):p.positionStatus==='encounter-anchor'?(state.language==='en'?'Encounter area anchor':'战斗区域参考点'):t('sourceRegistered');const heightLabel=p.heightStatus==='original-world'?'':p.heightStatus==='landmark-correspondence'?(state.language==='en'?'Matched landmark elevation':'地标对应高度'):/estimated|sampled/.test(p.heightStatus||'')?t('estimatedHeight'):t('unresolvedHeight');meta.append(detailMeta(t('position'),[posLabel,heightLabel].filter(Boolean).join(' · ')));sourceNotes.append(meta);
  if(evidence)content.append(evidence);
  if(battle && p.type==='boss_reward'){
    const language=Number(state.language==='en');
    content.append(node('p','detail-note',investmentCondition[language]),node('p','detail-caveat',shardDropStatus[language]),rallyContainerHint(state.language));
  }else{
    const caveat=isCandidate(p)?'candidateNote':p.status==='conditional'?'conditionalNote':/random/.test(p.status)?'randomNote':p.status==='fixed_source'?'fixedNote':'unknownNote';content.append(node('p','detail-caveat',t(caveat)));
  }
  if(p.room){const room=node('details','room-details');room.append(node('summary','',state.language==='en'?'Key room source record':'门禁房原图记录'));const lines=[`${state.language==='en'?'Card tier':'门卡等级'}: ${p.room.cardTier}`,`${state.language==='en'?'Listed cost':'图示价格'}: ${Number(p.room.listedCost).toLocaleString()}`,...Object.entries(p.room.contents||{}).map(([type,count])=>`${localized(typeInfo(type))} × ${count}`)];room.append(node('p','',lines.join('\n')),node('p','',localized({note:p.room.note},'note')));content.append(room);}
  const sourceUrl=p.sourceUrl||p.source?.url;if(sourceUrl&&(!battle||sourceUrl.startsWith('https://git.mero.moe/'))){try{const url=new URL(sourceUrl,location.href);if(['https:','http:'].includes(url.protocol)){const link=node('a','',t('sourceLink'));link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';sourceNotes.append(link);}}catch{/* Invalid source URLs are not linked. */}}
  content.append(sourceNotes);if(validPosition(p.position)){const focus=node('button','focus-point',t('focus'));focus.type='button';focus.addEventListener('click',()=>{focusPoint(p);setFiltersOpen(false);});content.append(focus);}else content.append(node('p','detail-caveat',t('notPositioned')));
  $('point-detail').hidden=false;
}
const narrowFilters=matchMedia('(max-width:720px)');
function setFiltersOpen(open) {
  const panel=$('filter-panel'), trigger=$('open-filters'), shade=$('sidebar-shade');
  const wasOpen=!shade.hidden;
  open=open&&narrowFilters.matches;
  document.querySelector('.map-layout').classList.toggle('filters-open',open);
  shade.hidden=!open;
  panel.inert=narrowFilters.matches&&!open;
  document.querySelector('.workspace').inert=open;
  trigger.setAttribute('aria-expanded',String(open));
  if(open&&!wasOpen)$('close-filters').focus({preventScroll:true});
  if(!open&&wasOpen&&narrowFilters.matches)trigger.focus({preventScroll:true});
}
narrowFilters.addEventListener('change',()=>setFiltersOpen(false));
setFiltersOpen(false);
$('filter-panel').addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('sidebar-shade').hidden){
    event.preventDefault();event.stopPropagation();setFiltersOpen(false);
  }
});

let renderer, scene, camera, controls, model, manifest, resizeObserver;
let viewChosen = false;
let navigationPromise;
function navigationForMap() {
  navigationPromise ??= readJson(`${DATA_ROOT}navigation.json?v=${VERSION}`).then(data=>createNavigation(withLocalDoorGates(data))).catch(error => {
    navigationPromise = null;
    throw error;
  });
  return navigationPromise;
}
const projected=new THREE.Vector3();const screenUp=new THREE.Vector3();let lastWidth=0,lastHeight=0,frameHandle=0;
const projectedCamera=new Float64Array(32);
let projectedRevision=-1,projectedWidth=0,projectedHeight=0,projectedReady=false,groundAxes=null,groundAxesData=null,compassTransform='';
function requestRender() {if(state.renderRequested||!renderer)return;state.renderRequested=true;frameHandle=requestAnimationFrame(renderFrame);}
// Adapt the canvas only during sustained movement. Text, pins and the minimap retain full resolution.
let movementScale=1, measuredMs=0, measuredFrames=0, headroomMs=0;
function adaptResolution(elapsed, moving) {
  if (!moving || !state.ready || state.quality !== 'fast' || elapsed <= 0 || elapsed > 1000) {
    measuredMs=measuredFrames=headroomMs=0;
    return;
  }
  measuredMs += elapsed;
  measuredFrames++;
  if (measuredMs < 600 || measuredFrames < 3) return;
  const average = measuredMs / measuredFrames;
  headroomMs = average < 19 ? headroomMs + measuredMs : 0;
  let next = movementScale;
  if (average > 40) next = Math.max(.5, movementScale - .25);
  else if (headroomMs >= 5000) {
    next = Math.min(1, movementScale + .25);
    headroomMs = 0;
  }
  measuredMs=measuredFrames=0;
  if (next !== movementScale) {
    movementScale=next;
    updateQuality();
  }
}
function renderFrame(now=performance.now()) {
  state.renderRequested=false;if(!renderer||document.hidden){lastFrameTime=0;return;}
  const elapsed = lastFrameTime ? now-lastFrameTime : 0;
  const dt = elapsed > 0 ? Math.min(.05, elapsed/1000) : 1/60;
  lastFrameTime=now;
  let changed;
  if(roam?.active)changed=roam.update(dt);
  else{changed=controls.update();if(model)ensureOrbitGuard();clampOrbitCamera();}
  adaptResolution(elapsed,changed);
  drawScene();
  projectMarkers();
  if(changed)requestRender();
  else lastFrameTime=0;
}
function drawScene() {
  // A static shadow pass needs casters outside the player's view.
  const shadowPass = renderer.shadowMap.enabled && scene.children.some(light => light.isDirectionalLight && light.shadow.needsUpdate);
  model?.userData.setRoamCulling?.(Boolean(roam?.active) && !shadowPass, camera);
  renderer.render(scene, camera);
}
const occlusionAnchor=new THREE.Vector3();
function projectMarkers() {
  if(!camera)return;camera.updateMatrixWorld();const width=lastWidth,height=lastHeight,view=camera.matrixWorldInverse.elements,projection=camera.projectionMatrix.elements;
  let changed=projectedRevision!==state.markerRevision||projectedWidth!==width||projectedHeight!==height||projectedReady!==state.sceneReady;
  for(let i=0;i<16&&!changed;i++)changed=projectedCamera[i]!==view[i]||projectedCamera[i+16]!==projection[i];
  // Texture uploads may redraw a stationary scene without changing a single pin.
  if(!changed)return;
  projectedCamera.set(view);projectedCamera.set(projection,16);projectedRevision=state.markerRevision;projectedWidth=width;projectedHeight=height;projectedReady=state.sceneReady;
  let onScreen=0,pending=0;
  const rs=roam?.active?roam.getState():null;
  const roaming=Boolean(rs&&typeof roam.lineOfSight==='function');
  const playerEye=roaming?rs.position[1]+1.4:0,maxRange=rs?.mode==='fly'?120:52;
  const nowMs=performance.now();let occlusionBudget=roaming?6:0;
  // While roaming, a pin only shows when the player's sight line to it is not
  // blocked by opaque scenery. Results are cached per marker and refreshed with
  // a small per-frame ray budget; far floors / beyond range are dropped cheaply.
  for(const {point:p,marker,position} of state.filteredMarkers){
    occlusionAnchor.copy(position);occlusionAnchor.y+=1.4;
    projected.copy(occlusionAnchor);
    // On narrow screens the controls sit above the player. Keep the nearby
    // return pin beside the avatar, clear of the controls and the minimap.
    const near=rs && liftMarkers.has(marker)
      ? Math.min(1,Math.max(0,(2-projected.distanceTo(controls.target))/1.4)) : 0;
    if(width>720)projected.y+=1.15*near;
    projected.project(camera);
    if(width<=720 && near)projected.x+=Math.min(.5,200/width)*near;
    let visible=state.sceneReady&&projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<=1.05&&Math.abs(projected.y)<=1.07;
    if(visible&&roaming){
      if(rs.mode==='run'&&Math.abs(occlusionAnchor.y-playerEye)>9)visible=false;
      else{
        const camDistSq=camera.position.distanceToSquared(occlusionAnchor);
        if(camDistSq>maxRange*maxRange)visible=false;
        else{
          const stale=!marker.occAt||nowMs-marker.occAt>350||!marker.occCam||camera.position.distanceToSquared(marker.occCam)>4;
          if(stale){
            if(occlusionBudget>0){
              occlusionBudget--;
              marker.occCam??=new THREE.Vector3();marker.occCam.copy(camera.position);marker.occAt=nowMs;
              marker.occVisible=roam.lineOfSight(occlusionAnchor.x,occlusionAnchor.y,occlusionAnchor.z);
            }else pending++;
          }
          if(marker.occVisible!==true)visible=false;
        }
      }
    }
    if(marker.hidden===visible)marker.hidden=!visible;if(!visible)continue;onScreen++;
    const x=(projected.x+1)*width*.5-14,y=(1-projected.y)*height*.5-14,transform=`translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`,zIndex=state.selected?.id===p.id?'15':String(Math.max(1,Math.min(8,Math.round((1-projected.z)*1000))));
    if(marker.projectedTransform!==transform){marker.style.transform=transform;marker.projectedTransform=transform;}if(marker.projectedZIndex!==zIndex){marker.style.zIndex=zIndex;marker.projectedZIndex=zIndex;}
  }
  state.onScreen=onScreen;updateCounter();updateInteractPrompt();
  screenUp.copy(mapGroundAxes().down).negate().transformDirection(camera.matrixWorldInverse);const angle=Math.atan2(screenUp.x,screenUp.y),transform=`rotate(${angle}rad)`;if(compassTransform!==transform){$('compass-arrow').style.transform=transform;compassTransform=transform;}
  if(pending)requestRender();
}
function updateCounter() {
  const counter=$('visible-count');if(!state.data){const text=t('loadingPoints');if(counter.textContent!==text)counter.textContent=text;return;}
  const placed=state.filteredPlaced,unplaced=state.filtered.length-placed;
  const text=state.language==='en'?(unplaced?`${placed} placed · ${unplaced} awaiting placement · ${state.onScreen} in view`:`${placed} markers · ${state.onScreen} in view`):(unplaced?`已定位 ${placed} · 待定位 ${unplaced} · 视野内 ${state.onScreen}`:`${placed} 个点位 · 视野内 ${state.onScreen}`);
  if(counter.textContent!==text)counter.textContent=text;
}
function qualityRatio() {
  if (state.quality === 'clear') return innerWidth >= 900 ? 2 : 1.5;
  // Limit fill cost on ultrawide monitors while keeping the controls at native resolution.
  return movementScale * Math.min(1, Math.sqrt(1600000 / Math.max(1, lastWidth * lastHeight)));
}
function updateViewDistance(active, flying) {
  if (!camera || !active) return;
  const clear = state.quality === 'clear';
  const far = flying ? 1600 : (layerId ? (clear ? 240 : 130) : (clear ? 650 : 320));
  if (camera.far !== far) {
    camera.far = far;
    camera.updateProjectionMatrix();
  }
}
function updateQuality(){const clear=state.quality==='clear',current=t(clear?'qualityClear':'qualityFast'),next=t(clear?'qualityFast':'qualityClear'),button=$('quality-toggle');button.textContent=current;button.setAttribute('aria-pressed',String(clear));button.ariaLabel=`${t('quality')}: ${current} (${Number(qualityRatio().toFixed(2))}×). ${t('switchQuality')} ${next}`;button.title=button.ariaLabel;const mode=roam?.active && roam.getState().mode;updateViewDistance(Boolean(mode),mode==='fly');if(renderer&&renderer.getPixelRatio()!==qualityRatio())renderer.setPixelRatio(qualityRatio());requestRender();}
function resize() {const stage=$('map-stage');lastWidth=stage.clientWidth;lastHeight=stage.clientHeight;if(!renderer||!lastWidth||!lastHeight)return;updateQuality();renderer.setSize(lastWidth,lastHeight,false);camera.aspect=lastWidth/lastHeight;camera.updateProjectionMatrix();requestRender();}
function setupRenderer() {
  try{renderer=new THREE.WebGLRenderer({canvas:$('scene-canvas'),antialias:false,powerPreference:'high-performance'});}catch(error){throw new Error(t('webglFailed'),{cause:error});}
  renderer.setPixelRatio(qualityRatio());renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=1.2;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  scene=new THREE.Scene();scene.background=new THREE.Color('#b7bec9');
  const environmentScene=new THREE.Scene();environmentScene.background=new THREE.Color(.35,.35,.35);const pmrem=new THREE.PMREMGenerator(renderer);scene.environment=pmrem.fromScene(environmentScene,0,.1,100).texture;scene.environmentIntensity=.4;pmrem.dispose();
  camera=new THREE.PerspectiveCamera(45,1,.5,8000);camera.position.set(480,610,620);
  controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.12;controls.minDistance=8;controls.maxDistance=2200;controls.maxPolarAngle=DEFAULT_MAX_POLAR_ANGLE;controls.target.set(15,10,-5);controls.screenSpacePanning=true;controls.addEventListener('change',requestRender);controls.addEventListener('start',()=>{if(roamBusy)stopRoam();viewChosen=true;state.top=false;$('top-view').setAttribute('aria-pressed','false');$('view-label').textContent=t('perspective');});
  scene.add(new THREE.HemisphereLight(0xf5f3ef,0x9f9280,.6));const sun=new THREE.DirectionalLight(0xfff2dc,2.5);sun.name='Preview sunlight';sun.position.set(-220,480,280);sun.target.position.set(15,45,-5);sun.castShadow=true;sun.shadow.mapSize.set(4096,4096);sun.shadow.camera.near=1;sun.shadow.camera.far=1600;sun.shadow.camera.left=-370;sun.shadow.camera.right=370;sun.shadow.camera.top=370;sun.shadow.camera.bottom=-370;sun.shadow.bias=-.0004;sun.shadow.normalBias=.25;sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true;scene.add(sun,sun.target);
  resizeObserver=new ResizeObserver(resize);resizeObserver.observe($('map-stage'));resize();
  let releasedForHistory = false;
  if (layerId) {
    window.addEventListener('pagehide', event => {
      if (event.persisted) {
        // A history snapshot must not keep the previous floor's GPU textures alive.
        releasedForHistory = true;
        renderer.forceContextLoss();
        renderer.dispose();
      }
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted && releasedForHistory) location.reload();
    });
  }
  $('scene-canvas').addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    if (releasedForHistory) return;
    state.sceneReady=false;showError(new Error(t('contextLost')));
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestRender();});
}
function setCamera(position,target,fov) {if(!controls)return;viewChosen=true;if(Number.isFinite(fov)&&fov>=10&&fov<=120){camera.fov=fov;camera.updateProjectionMatrix();}controls.enableDamping=false;camera.position.fromArray(position);controls.target.fromArray(target);camera.up.set(0,1,0);camera.lookAt(controls.target);controls.update();controls.enableDamping=true;requestRender();}
function playableBounds(){const points=state.points.filter(p=>!p.personal&&validPosition(p.position));if(!points.length)return null;const bounds=new THREE.Box3().setFromPoints(points.map(p=>new THREE.Vector3(...p.position)));bounds.expandByVector(new THREE.Vector3(45,35,45));return bounds;}
function mapGroundAxes(){
  if(groundAxes&&groundAxesData===state.data)return groundAxes;
  const matrix=state.data?.coordinateSystem?.sourceImageToThreeXZ;
  // The registration includes slight shear: align the view to source-image up.
  const down=matrix?.length===3&&Number.isFinite(matrix[1]?.[0])&&Number.isFinite(matrix[1]?.[1])?new THREE.Vector3(matrix[1][0],0,matrix[1][1]).normalize():new THREE.Vector3(0,0,1);
  groundAxesData=state.data;groundAxes={right:new THREE.Vector3(down.z,0,-down.x),down};return groundAxes;
}
function configureMapLighting(){
  // Keep the approved Suburbs rig; center the same neutral rig over Janus.
  if(MAP.id!=='janus')return;const bounds=playableBounds();if(!bounds)return;
  const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3()),radius=Math.max(size.x,size.z)*.6;
  const sun=scene.children.find(light=>light.isDirectionalLight);if(!sun)return;
  sun.target.position.copy(center);sun.position.copy(center).add(new THREE.Vector3(-235,435,285));
  Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius});sun.shadow.camera.updateProjectionMatrix();sun.shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;
}
function perspectiveState(){state.top=false;$('top-view').setAttribute('aria-pressed','false');$('view-label').textContent=t('perspective');}
function overview() {
  stopRoam();if(!controls)return;controls.maxPolarAngle=DEFAULT_MAX_POLAR_ANGLE;camera.fov=45;camera.updateProjectionMatrix();const bounds=playableBounds();if(!bounds){const view=manifest?.overview||{position:[480,610,620],target:[15,45,-5]};setCamera(view.position,view.target);perspectiveState();return;}
  const axes=mapGroundAxes(),target=bounds.getCenter(new THREE.Vector3()),direction=new THREE.Vector3(0,.78,0).addScaledVector(axes.right,.10).addScaledVector(axes.down,.62).normalize(),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),direction).normalize(),up=new THREE.Vector3().crossVectors(direction,right),tanV=Math.tan(THREE.MathUtils.degToRad(camera.fov/2)),tanH=tanV*camera.aspect;let distance=100;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){const corner=new THREE.Vector3(x,y,z).sub(target),depth=corner.dot(direction);distance=Math.max(distance,Math.abs(corner.dot(right))/tanH+depth,Math.abs(corner.dot(up))/tanV+depth);}
  setCamera(target.clone().addScaledVector(direction,distance*1.08).toArray(),target.toArray());perspectiveState();
}
function topView() {
  stopRoam();if(!controls)return;controls.maxPolarAngle=DEFAULT_MAX_POLAR_ANGLE;camera.fov=45;camera.updateProjectionMatrix();const playable=playableBounds(),bounds=playable?{min:playable.min.toArray(),max:playable.max.toArray()}:manifest?.focusBounds;let center=[15,45,-5],height=900;
  if(bounds?.min&&bounds?.max){center=bounds.min.map((v,i)=>(v+bounds.max[i])/2);const width=bounds.max[0]-bounds.min[0],depth=bounds.max[2]-bounds.min[2];height=Math.max(depth,width/Math.max(camera.aspect,.3))/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)))*1.12;}
  const down=mapGroundAxes().down;setCamera([center[0]+down.x*.05,center[1]+height,center[2]+down.z*.05],center);state.top=true;$('top-view').setAttribute('aria-pressed','true');$('view-label').textContent=t('topLabel');
}
function closeView() {
  stopRoam();if(!controls||!validPosition(manifest?.camera?.position)||!validPosition(manifest?.camera?.target))return;
  const view=manifest.camera,offset=view.position.map((value,index)=>value-view.target[index]),distance=Math.hypot(...offset);
  const polar=distance?Math.acos(Math.max(-1,Math.min(1,offset[1]/distance))):0;
  // A source street-level camera may look upward; retain that precise angle.
  // Ordinary overview/top navigation restores the original ground-facing limit.
  controls.maxPolarAngle=Math.max(DEFAULT_MAX_POLAR_ANGLE,Math.min(Math.PI-.00001,polar+.00001));
  setCamera(view.position,view.target,view.fov);perspectiveState();
}
function focusPoint(p) {if(!validPosition(p.position)||!controls)return;stopRoam();const target=new THREE.Vector3(...p.position);const offset=camera.position.clone().sub(controls.target).normalize().multiplyScalar(64);if(offset.y<20)offset.y=35;ensureOrbitGuard();if(orbitGuard){const safe=orbitGuard.distance(target,target.clone().add(offset));if(safe<64)offset.setLength(Math.max(16,safe));}setCamera(target.clone().add(offset).toArray(),target.toArray());state.top=false;$('top-view').setAttribute('aria-pressed','false');$('view-label').textContent=t('perspective');}
function zoom(factor){if(!controls)return;if(roamBusy)stopRoam();viewChosen=true;const offset=camera.position.clone().sub(controls.target);offset.multiplyScalar(factor);offset.clampLength(controls.minDistance,controls.maxDistance);camera.position.copy(controls.target).add(offset);controls.update();requestRender();}
function updateLoadingText() {
  if(state.error){$('loading-title').textContent=t('loadFailed');$('loading-detail').textContent=state.error;return;}
  $('loading-title').textContent=t('loadingTitle');const info=state.loading;
  if(info.kind==='textures'){$('loading-detail').textContent=`${t('loadingMaterials')} ${info.done} / ${info.total}`;}
  else if(info.kind==='geometry'){$('loading-detail').textContent=`${t('loadingGeometry')} ${info.bytes?`${(info.bytes/1048576).toFixed(1)} MB`:''}`;}
  else $('loading-detail').textContent=t(info.kind||'loadingData');
}
function progress(info) {state.loading=info;updateLoadingText();if(Number.isFinite(info.percent))$('loading-progress').value=info.percent;else $('loading-progress').removeAttribute('value');if(info.kind==='textures'&&model)$('loading-panel').classList.add('compact');}
function showError(error) {state.sceneReady=false;state.ready=false;state.error=error?.message||t('networkFailed');stopRoam();$('loading-panel').hidden=false;$('loading-panel').classList.add('error');$('loading-title').textContent=t('loadFailed');$('loading-detail').textContent=state.error;$('retry-load').hidden=false;console.error(`[${MAP.id}-3d]`,error);}
async function readJson(url) {const response=await fetch(url);if(!response.ok)throw new Error(`${t('networkFailed')} (${response.status})`);return response.json();}
async function loadPoints() {
  const data=await readJson(`${DATA_ROOT}points.json?v=${POINTS_VERSION}`);if(data.map!==MAP.id||!Array.isArray(data.points)||!Array.isArray(data.types)||!Array.isArray(data.layers)||!Array.isArray(data.statuses))throw new Error('Invalid marker data');
  state.data=data;state.points=data.points.map(p=>({...p,type:p.type==='enemy'&&p.enemyClass==='phantom'?'phantom':p.type}));
  await importPersonalPoints();
  for(const group of ['types','statuses','layers']){const allowed=new Set(data[group].map(item=>item.id));const stored=savedFilters?.[group];state[group]=Array.isArray(stored)?new Set(stored.filter(id=>allowed.has(id))):allowed;}
  state.floor=['all','unknown','1','2','3','-1'].includes(savedFilters?.floor)?savedFilters.floor:'all';state.labels=Boolean(savedFilters?.labels);makeMarkers();buildFilters();updateFiltered(false);
}
async function importPersonalPoints() {
  let personal;try{personal=JSON.parse(localStorage.getItem(state.data.personalStorage?.key||'bagel-atlas-local-v1')||'{}');}catch{return;}
  const items=Array.isArray(personal.custom)?personal.custom.filter(p=>p.map===MAP.id && (!layerId || p.layer===layerId)):[];if(!items.length)return;
  if(!state.data.layers.some(l=>l.id==='personal'))state.data.layers.push({id:'personal',label:'个人标记',labelEn:'Personal markers'});
  for (const id of ['stairs','elevator']) {
    if (!items.some(item=>item.type===id) || state.data.types.some(type=>type.id===id)) continue;
    const [label,labelEn]=window.DUKEMapSymbols.personalKinds[id];
    state.data.types.push({id,label,labelEn,color:window.DUKEMapSymbols.color({type:id})});
  }
  if(!state.data.types.some(type=>type.id==='custom'))state.data.types.push({id:'custom',label:'个人标记',labelEn:'Personal markers',color:'#a7b5fa'});
  if(!state.data.statuses.some(status=>status.id==='unknown'))state.data.statuses.push({id:'unknown',label:'待核验',labelEn:'Unverified'});
  const coordinates=state.data.coordinateSystem;
  let nav=null;
  try {
    if (items.some(p=>!validPosition([p.worldPosition?.x,p.worldPosition?.y,p.worldPosition?.z]))) {
      nav=layerId ? await navigationForMap() : await readJson(NAV_URL);
    }
  } catch { /* Personal markers remain listed when height data cannot be read. */ }
  const ids=new Set(state.points.map(p=>p.id));
  for(const item of items){
    const id=`personal:${item.id}`;if(ids.has(id))continue;ids.add(id);const world=item.worldPosition;let position=null,heightStatus='unresolved';
    const layer=coordinates?.layers?.find(part=>part.id===item.layer);
    const matrix=coordinates?.layers?layer?.sourceImageToThreeXZ:coordinates?.sourceImageToThreeXZ||state.data.sourceImageToThreeXZ;
    if(item.coordinateSpace==='source-world'&&validPosition([world?.x,world?.y,world?.z])){position=[-world.x,world.y,world.z];heightStatus='original-world';}
    else if(Number.isFinite(item.x)&&Number.isFinite(item.y)&&matrix?.length===3){const x=item.x*matrix[0][0]+item.y*matrix[1][0]+matrix[2][0],z=item.x*matrix[0][1]+item.y*matrix[1][1]+matrix[2][1];const y=layerId && layer ? nav?.findGround({x,y:layer.maxY,z},{radius:.15,maxRise:.1,maxDrop:layer.maxY-layer.minY+.1})?.position.y : sampleNavigationHeight(nav,x,z,layer);if(Number.isFinite(y)){position=[x,y,z];heightStatus='navmesh-estimated';}}
    state.points.push({id,sourceId:String(item.id||''),name:String(item.label||item.name||'个人标记'),nameEn:String(item.label||item.name||'Personal marker'),type:state.data.types.some(type=>type.id===item.type)?item.type:'custom',layer:'personal',status:'unknown',floors:Array.isArray(item.floors)?item.floors:[],position,heightStatus,positionStatus:heightStatus==='original-world'?'original-world':'registered-image',approximate:heightStatus!=='original-world',note:String(personal.notes?.[item.id]||item.note||''),noteEn:String(personal.notes?.[item.id]||item.note||''),color:item.color,personal:true,useTypeIcon:item.useTypeIcon===true});
  }
}
function sampleNavigationHeight(nav,x,z,layer) {
  if(!Array.isArray(nav?.tiles))return null;
  const onLayer=y=>!layer||y>=layer.minY-.8&&y<=layer.maxY+.8;
  let hint=layer?(layer.minY+layer.maxY)/2:null,hintDistance=Infinity;for(const p of state.points){if(!validPosition(p.position)||!onLayer(p.position[1]))continue;const distance=(p.position[0]-x)**2+(p.position[2]-z)**2;if(distance<hintDistance){hintDistance=distance;hint=p.position[1];}}
  const px=-x,pz=z,hits=[];let nearest=null;
  for(const tile of nav.tiles)for(let index=0;index<(tile.polygons||[]).length;index++){
    const polygon=tile.polygons[index],detail=tile.detailMeshes?.[index];if(!detail)continue;
    const [vertexBase,triangleBase,vertexCount,triangleCount]=detail,pool=polygon.vertices.map(i=>tile.vertices[i]).concat(tile.detailVertices.slice(vertexBase,vertexBase+vertexCount));
    for(let j=triangleBase;j<triangleBase+triangleCount;j++){
      const triangle=tile.detailTriangles[j],a=pool[triangle[0]],b=pool[triangle[1]],c=pool[triangle[2]];if(!a||!b||!c)continue;
      if(layer && (Math.min(a[1],b[1],c[1])>layer.maxY+.8 || Math.max(a[1],b[1],c[1])<layer.minY-.8))continue;
      const determinant=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]);if(Math.abs(determinant)>1e-8){const u=((b[2]-c[2])*(px-c[0])+(c[0]-b[0])*(pz-c[2]))/determinant,v=((c[2]-a[2])*(px-c[0])+(a[0]-c[0])*(pz-c[2]))/determinant,w=1-u-v;if(u>=-.00001&&v>=-.00001&&w>=-.00001)hits.push(u*a[1]+v*b[1]+w*c[1]);}
      if(!hits.length)for(const [start,end]of [[a,b],[b,c],[c,a]]){const dx=end[0]-start[0],dz=end[2]-start[2],length=dx*dx+dz*dz;const f=length?Math.max(0,Math.min(1,((px-start[0])*dx+(pz-start[2])*dz)/length)):0;const distance=(px-start[0]-f*dx)**2+(pz-start[2]-f*dz)**2;if(!nearest||distance<nearest.distance)nearest={distance,y:start[1]+f*(end[1]-start[1])};}
    }
  }
  if(hits.length)return hits.filter(onLayer).sort((a,b)=>Math.abs(a-(hint??a))-Math.abs(b-(hint??b)))[0]??null;
  return nearest&&onLayer(nearest.y)&&nearest.distance<=(layer?1:2500)?nearest.y:null;
}
let roadmarks=null;
async function start() {
  if(layerId){
    const help=node('p');help.dataset.ui='roamLiftHelp';
    $('roam-help').querySelector('.roam-help-content').prepend(help);
  }
  applyLanguage();
  if (roomLabel) void loadRoomRegions();
  try {
    if(state.language==='en'&&window.DUKE_I18N)await window.DUKE_I18N.load();
    setupRenderer();
    // Offline patch: road-discontinuity pin tool. Roots/layers resolve lazily so it
    // works in both single-layer and stitched modes; camera+scene exist by now.
    roadmarks=createRoadmarkTool({
      canvas:$('scene-canvas'),
      getCamera:()=>camera,
      getScene:()=>scene,
      requestRender,
      getRoots:()=>stitchGroups.length?stitchGroups:(model?[model]:[]),
      getLayerOf:obj=>{let o=obj;while(o){const i=stitchGroups.indexOf(o);if(i>=0)return stitchLayers[i];if(o===model)return layerId;o=o.parent;}return null;},
      getStandPoint:()=>{
        const rs=roam?.getState?.();
        if(rs?.active)return {x:rs.position[0],y:rs.position[1],z:rs.position[2],layer:layerId};
        if(controls)return {x:controls.target.x,y:controls.target.y,z:controls.target.z,layer:layerId};
        return null;
      },
      getNavigation:()=>navigationForMap(),
      teleportNear:target=>teleportNearExplorePoint(target),
      focusPoint,
      toast
    });
    window.dukeRoadmarks=roadmarks;
    // Begin the small navigation request alongside the chosen scene. Orbit remains available if it fails.
    void navigationForMap().catch(()=>{});
    let pointsReady = false;
    function enableScene() {
      if (!pointsReady || !model || state.sceneReady || state.error) return;
      state.sceneReady = true;
      configureMapLighting();
      if (!viewChosen) {
        overview();
        const params=new URLSearchParams(location.search);
        const requested=layerId&&(params.get('point') || params.get('marker'));
        const target=requested&&state.points.find(p=>p.id===requested&&hasTacticalLink(p));
        if(target && !isHiddenMarker(target)){
          state.types.add(target.type);state.statuses.add(target.status);state.layers.add(target.layer);
          if(!matches(target))state.floor='all';
          buildFilters();updateFiltered(false);selectPoint(target,true);
        }else {
          if(requested && window.DUKEPointVisibility.hidden('darkwater').has(requested))syncTacticalLink(null);
          const arrival=layerId&&!requested?dwLayers.arrival(state.points,layerId):null;
          void beginRoam(manifest?.camera?.roamHeading,arrival);
        }
      }
      $('empty-points').hidden = !state.points.length || state.filtered.length !== 0;
      $('loading-panel').classList.add('compact');
      renderRoamUi();
      requestRender();
    }
    const pointsPromise = loadPoints().then(() => {
      pointsReady = true;
      enableScene();
    });
    const mapPromise = loadMapScene(`${DATA_ROOT}scene.json?v=${VERSION}`, {
      renderer, onProgress: progress, onRender: requestRender,
      onGeometry(group, metadata) {
        model = group;
        manifest = metadata;
        scene.add(group);
        enableScene();
        requestRender();
      }
    });
    const [, loaded] = await Promise.all([pointsPromise, mapPromise]);
    if (state.error) return;
    state.modelStats = loaded.stats;
    state.textureFailures = loaded.failedTextures || [];
    progress({kind:'loadingComplete',percent:99});
    await renderer.compileAsync(scene, camera);
    if (state.error) return;
    for (const light of scene.children) if (light.isDirectionalLight) light.shadow.needsUpdate = true;
    renderer.shadowMap.needsUpdate = true;
    drawScene();
    state.ready = true;
    $('loading-panel').hidden=true;state.loading={kind:'loadingComplete'};
    if(loaded.failedTextures?.length){const warning=$('load-warning');warning.append(node('span','',`${t('materialWarning')} (${loaded.failedTextures.length})`));const retry=node('button','',t('retry'));retry.addEventListener('click',()=>location.reload());warning.append(retry);warning.hidden=Boolean(roam?.active);}
    updateFiltered(false);requestRender();
  } catch(error) {showError(error);}
}

async function loadRoomRegions() {
  try {
    await window.darkwaterRegions.load();
    roomsReady = true;
  } catch {
    roomsFailed = true;
  }
  if (roomsReady && state.data && state.query) updateFiltered(false);
  if (roomsReady && state.selected && isDarkwaterBattle(state.selected)) showDetail(state.selected);
  if (roam?.active) renderRoamUi();
}

// Offline patch: out-of-map pipe ends the author did not register. Found by
// matching the large open ring rims of the `Offshore_Prop_LargePipeline_01_01`
// geometry (8.2m mouth rings) to nearby non-walkable nav boundary edges:
//   pair 1: point 3 (layer02-2, mouth at x=51.13) <-> point 4 (layer02-1, mouth at x=69.87)
//   pair 2: layer02-2 (-6.3, 474.0, 193.95) <-> layer02-2 (-123.0, 114.0, 113.8), mouths facing east/south
// `face` is the heading to take on arrival (turn out of the mouth). Walking into
// one mouth warps to the other; repeated warping is suppressed until the player
// has stepped out of the arrival zone, so holding a movement key cannot ping-pong.
const PIPE_WARPS=[
  {a:[50.9,470.14,120.41],b:[69.7,457.94,28.07],face:[Math.PI/2,Math.PI/2]},
  {a:[-5.95,473.76,193.95],b:[-123,473.8,113.75],face:[-Math.PI/2,0]},
];
const PIPE_TRIGGER_RADIUS=.55;
let pipeSuppressed=-1,pipeWarping=false;
function checkPipeWarps(x,y,z){
  if(pipeWarping)return;
  let near=-1;
  for(let i=0;i<PIPE_WARPS.length&&near<0;i++)for(let e=0;e<2;e++){
    const p=PIPE_WARPS[i][e?'b':'a'];
    if(Math.hypot(x-p[0],z-p[2])<PIPE_TRIGGER_RADIUS&&Math.abs(y-p[1])<1.5){near=i*2+e;break;}
  }
  if(near<0){pipeSuppressed=-1;return;}
  if(near===pipeSuppressed)return;
  const dest=near^1, target=PIPE_WARPS[dest>>1][dest&1?'b':'a'];
  pipeSuppressed=dest;pipeWarping=true;
  try{
    const result=roam.teleport(target);
    if(result?.ok){
      const rs=roam.getState();
      roam.rotate((rs.heading-PIPE_WARPS[dest>>1].face[dest&1])/.004,0);
      toast(state.language==='en'?'Pipe shortcut → other end':'已通过管道 → 另一端');
    }else pipeSuppressed=-1;
  }finally{pipeWarping=false;}
}
function updateRoamPose(x, z, heading, y) {
  checkPipeWarps(x,y,z);
  minimap?.update(x, z, heading, y);
  if (!roomLabel) return;
  if (roomsReady && (!lastRoomPose || x !== lastRoomPose.x || y !== lastRoomPose.y || z !== lastRoomPose.z)) {
    // Sample the avatar's torso in Unity space so a small floor seam cannot hide the room.
    currentRoom = window.darkwaterRegions.roomAt(-x, y + .7, z, stitched ? (y < 100 ? 'layer01-1' : y < 1000 ? 'layer02-1' : 'layer03-1') : layerId);
    if (!lastRoomPose) lastRoomPose = {};
    lastRoomPose.x = x;
    lastRoomPose.y = y;
    lastRoomPose.z = z;
  }
  let name = '…';
  if (roomsFailed) name = t('roomsUnavailable');
  if (roomsReady) name = currentRoom?.[state.language === 'en' ? 'en' : 'zh'] || t('unnamedArea');
  if (roomLabel.textContent !== name) roomLabel.textContent = name;
}

// M key: toggle the exploration map OVER the live roam view, with the current
// position marked. Closing (M / Esc / the back link inside the map) only hides
// the overlay — the 3D scene stays alive, so returning is instant and never
// reloads the nine slices. The tactical page and the 3D world share x/z; its y
// is only a visual 1.5x scale, so `here` carries three-world x,y,z.
let hereLayerAt=null, exploreOverlay=null;
function exploreOverlayKey(event) {
  if(!exploreOverlay)return;
  if(event.code==='KeyM'||event.key==='Escape'){
    event.preventDefault();event.stopImmediatePropagation();
    if(!event.repeat)closeExploreOverlay();
    return;
  }
  // While the full-screen map is on top the roam hotkeys must not move the rover.
  event.stopImmediatePropagation();
}
function closeExploreOverlay() {
  if(!exploreOverlay)return false;
  window.removeEventListener('keydown',exploreOverlayKey,true);
  const frame=exploreOverlay.querySelector('.dw-explore-frame');
  if(frame)frame.src='about:blank';
  exploreOverlay.remove();exploreOverlay=null;
  delete document.body.dataset.exploreOpen;
  refocusAfterOverlay();
  requestRender();
  return true;
}
function refocusAfterOverlay() {
  try{window.focus();}catch{/* Browsers may keep the iframe focus until next click. */}
  roam?.clearInput?.();
}
function openTacticalHere() {
  if(exploreOverlay){closeExploreOverlay();return true;}
  const rs=roam?.getState?.();if(!rs?.active)return false;
  const [x,y,z]=rs.position;
  try {
    hereLayerAt??=createFloorMinimap(state.data?.coordinateSystem);
    const hereLayer=hereLayerAt?.(x,y,z)?.id||layerId;
    const floor=dwLayers.floorOf(hereLayer)||dwLayers.floorOf(layerId)||1;
    const url=new URL('darkwater-tactical.html',location.href);
    url.searchParams.set('floor',String(floor));
    url.searchParams.set('lang',state.language);
    url.searchParams.set('here',[x,y,z].map(value=>value.toFixed(2)).join(','));
    url.searchParams.set('heading',Number(rs.heading||0).toFixed(4));
    url.searchParams.set('embed','1');
    const overlay=document.createElement('div');overlay.id='dw-explore-overlay';
    const bar=document.createElement('div');bar.className='dw-explore-bar';
    const title=document.createElement('strong');
    title.textContent=state.language==='en'?'Explore map · current position':'探索地图 · 当前位置';
    const close=document.createElement('button');
    close.type='button';close.id='dw-explore-close';
    close.textContent=state.language==='en'?'Back to roam · M / Esc':'返回漫游 · M / Esc';
    close.addEventListener('click',closeExploreOverlay);
    bar.append(title,close);
    const frame=document.createElement('iframe');
    frame.className='dw-explore-frame';
    frame.title=state.language==='en'?'Explore map':'探索地图';
    frame.src=url.href;
    overlay.append(bar,frame);
    document.body.append(overlay);
    exploreOverlay=overlay;
    document.body.dataset.exploreOpen='true';
    window.addEventListener('keydown',exploreOverlayKey,true);
    if(document.pointerLockElement)document.exitPointerLock?.();
    roam.clearInput();
    return true;
  } catch(error) {
    console.warn('[map-3d] open tactical here failed',error);
    toast(t('roamLoadFailed'));
    return false;
  }
}
// Landmark quick-travel from the exploration map. The selected POI's own
// coordinate is usually a prop/door pivot, not a standable spot, so never
// teleport straight to it: ask the navmesh for the nearest spot with a safe
// walking clearance. Prefer .25m clearance for extra margin around props (fall
// back to the controller's .15m) and let roam.teleport() re-validate the ground.
async function teleportNearExplorePoint(target) {
  const current=roam?.getState?.();
  if(!current?.active)return {ok:false,reason:'inactive'};
  const {x,y,z}=target||{};
  if(![x,y,z].every(Number.isFinite))return {ok:false,reason:'invalid'};
  try {
    const nav=await navigationForMap();
    const landing=nav.getSpawn({x,y,z},{maxDistance:12,maxVerticalDistance:2,radius:.25})
      ||nav.getSpawn({x,y,z},{maxDistance:12,maxVerticalDistance:2,radius:.15});
    if(!landing)return {ok:false,reason:'no-safe-spot'};
    const destination=landing.position;
    const result=roam.teleport(destination);
    if(!result?.ok)return {ok:false,reason:result?.reason||'teleport-failed'};
    if(roam.getState().mode!=='run')roam.setMode('run');
    const distance=Math.hypot(destination.x-x,destination.y-y,destination.z-z);
    const targetLayer=String(target.layer||'');
    if(stitched&&targetLayer&&targetLayer!==layerId&&dwLayers?.floorOf(targetLayer)){
      const url=new URL(location.href);
      url.searchParams.set('floor',String(dwLayers.floorOf(targetLayer)));
      url.searchParams.set('layer',targetLayer);
      url.searchParams.delete('point');url.searchParams.delete('marker');url.hash='';
      history.replaceState(history.state,'',url.href);
      layerId=targetLayer;dwLayers.sync3D(state.language);
    }
    closeExploreOverlay();
    const en=state.language==='en';
    const name=target.name||(en?'landmark':'地标');
    toast(en?`Teleported near ${name} · safe spot ${distance.toFixed(1)}m`:`已传送到「${name}」附近 · 安全落脚点 ${distance.toFixed(1)}m`);
    return {ok:true,distance,position:[destination.x,destination.y,destination.z]};
  } catch(error) {
    console.warn('[map-3d] teleport near landmark failed',error);
    return {ok:false,reason:'error'};
  }
}
window.addEventListener('message',event=>{
  if(event.origin!==location.origin)return;
  const frame=exploreOverlay?.querySelector('.dw-explore-frame');
  if(!frame||event.source!==frame.contentWindow)return;
  const type=event.data?.type;
  if(type==='darkwater-close-explore'){closeExploreOverlay();return;}
  if(type!=='darkwater-teleport-near')return;
  void teleportNearExplorePoint(event.data.target).then(result=>{
    if(result?.ok)return; // successful teleport already closed the overlay
    const live=exploreOverlay?.querySelector('.dw-explore-frame');
    live?.contentWindow?.postMessage({type:'darkwater-teleport-result',requestId:event.data.requestId,...result},location.origin);
  });
});

function renderRoamUi() {
  const current=roam?.getState(),active=Boolean(current?.active),flying=current?.mode==='fly';
  updateViewDistance(active,flying);
  if(active && layerId)dwLayers.syncLandingMode(current);
  if(active)updateRoamPose(current.position[0],current.position[2],current.heading,current.position[1]);
  else minimap?.hide();
  const setText=(element,text)=>{if(element.textContent!==text)element.textContent=text;};
  const setPressed=(id,pressed)=>{const element=$(id),value=String(pressed);if(element.getAttribute('aria-pressed')!==value)element.setAttribute('aria-pressed',value);};
  $('roam-toggle').disabled=!state.sceneReady||roamBusy;setText($('roam-toggle'),t(roamBusy?'roamLoading':'roamEnter'));setPressed('roam-toggle',active);
  // The compact progress panel shares the space used by the roaming controls.
  if (!state.ready && !state.error) $('loading-panel').hidden = active;
  if (state.ready && state.textureFailures.length) $('load-warning').hidden = active;
  $('roam-panel').hidden=!active;$('roam-touch').hidden=!active;$('roam-height-controls').hidden=!active||!flying;
  if(document.body.dataset.roaming!==String(active)){document.body.dataset.roaming=String(active);syncLiftMarkers();}
  setPressed('roam-mode-run',!flying);setPressed('roam-mode-fly',flying);
  $('roam-flight-fast').hidden=!active||!flying;setPressed('roam-flight-fast',Boolean(current?.fastFlight));
  setText($('roam-status'),t(flying?'roamFlyStatus':'roamRunStatus'));
  setText($('view-label'),t(active?(flying?'roamFlyStatus':'roamRunStatus'):(state.top?'topLabel':'perspective')));
  for(const element of document.querySelectorAll('.mouse-help'))setText(element,t(active?'roamDesktopHelp':'controls'));
  for(const element of document.querySelectorAll('.touch-help'))setText(element,t(active?'roamTouchHelp':'touchControls'));
  updateInteractPrompt();
}
async function beginRoam(initialHeading,arrival=null) {
  if(!state.sceneReady||roamBusy)return false;
  if(roam?.getState().active)return true;
  const generation=++roamGeneration;roamBusy=true;renderRoamUi();
  try {
    const navigation=await navigationForMap();
    if(generation!==roamGeneration)return false;
    if(!roam){
      minimap=createRoamMinimap($('map-stage'),state.data.coordinateSystem);
      roam=createRoamController({
        scene,camera,canvas:$('scene-canvas'),controls,navigation,collisionMeshes:allCollisionMeshes,
        requestRender,onChange:renderRoamUi,onPoseChange:updateRoamPose,onInteract:interactNearestStop,onMap:openTacticalHere,
        onError:reason=>{if(reason==='pointer-lock-refused'){toast('View lock was refused by the browser; press V again in a moment / 视角锁定被浏览器拒绝，稍后再按一次 V');}else if(reason!=='no-ground')toast(t('roamLoadFailed'));}
      });
    }
    const landing=arrival && dwLayers.landing(navigation,arrival.point);
    if(arrival && !landing){
      focusPoint(arrival.point);
      toast(state.language==='en'?'No safe landing nearby. Showing the stop.':'附近没有可站立的位置，已定位到站点。');
      return false;
    }
    const resume=Boolean(layerId&&!arrival&&!state.selected&&!Number.isFinite(initialHeading));
    const preferred=validPosition(state.selected?.position)?state.selected.position:manifest?.camera?.target;
    closeDetail();setFiltersOpen(false);lastFrameTime=0;
    const result=roam.enter({
      resume,mode:arrival?.mode||'run',position:landing?.position||preferred,
      heading:landing?.heading??initialHeading,inLift:arrival?.point.elevatorSubtype==='local'
    });
    if(result?.ok===false){toast(t('roamNoSpawn'));return false;}
    if(arrival){
      if(arrival.fast)roam.setInput('fast',true);
      const en=state.language==='en';
      const stop=arrival.point;
      dwLayers.setTacticalPoint(stop,arrival.fast?'fast':arrival.mode);
      const title=stop.type==='portal'?dwLayers.label(layerId,state.language):pointName(stop);
      toast((en?'Arrived · ':'已到达 · ')+title+(stop.canDepart===false?(en?' · No return':' · 仅抵达'):''));
    }
    requestRender();return true;
  }catch(error){console.warn('[map-3d] roaming unavailable',error);toast(t('roamLoadFailed'));return false;}
  finally{if(generation===roamGeneration){roamBusy=false;renderRoamUi();}}
}
function stopRoam() {
  roamGeneration++;roamBusy=false;
  if(roam?.getState().active)roam.exit({remember:Boolean(layerId)});
  resetRoamTouch();
  lastFrameTime=0;renderRoamUi();
}
function resetRoamTouch() {
  for(const element of document.querySelectorAll('[data-roam-input]')){
    const captured=[...(element.roamPointers||[])];element.roamPointers?.clear();
    for(const id of captured)try{if(element.hasPointerCapture(id))element.releasePointerCapture(id);}catch{/* The browser may have already released capture. */}
    roam?.setInput(element.dataset.roamInput,false);if(element.getAttribute('aria-pressed')==='true')element.setAttribute('aria-pressed','false');
  }
}
function setRoamMode(mode) {
  if(!roam?.getState().active)return false;
  const result=roam.setMode(mode);if(result?.ok===false)toast(t(result.reason==='no-ground'?'roamNoGround':'roamLoadFailed'));else{roam.clearInput();resetRoamTouch();}renderRoamUi();requestRender();return result;
}
window.addEventListener('blur',resetRoamTouch);
document.addEventListener('visibilitychange',()=>{if(document.hidden)resetRoamTouch();});
$('roam-toggle').addEventListener('click',()=>{if(roam?.getState().active)stopRoam();else beginRoam();});
$('roam-mode-run').addEventListener('click',()=>setRoamMode('run'));
$('roam-mode-fly').addEventListener('click',()=>setRoamMode('fly'));
$('roam-exit').addEventListener('click',stopRoam);
$('roam-flight-fast').addEventListener('click',()=>{if(roam?.getState().mode==='fly')roam.setInput('fast',!roam.getState().fastFlight);});
$('roam-flight-fast').addEventListener('keydown',event=>{if(event.code==='Space'||event.code==='Enter'){event.preventDefault();if(!event.repeat)event.currentTarget.click();}});
$('roam-flight-fast').addEventListener('keyup',event=>{if(event.code==='Space'||event.code==='Enter')event.preventDefault();});
for(const button of document.querySelectorAll('[data-roam-input]')) {
  const pointers=new Set();button.roamPointers=pointers;
  const release=event=>{pointers.delete(event.pointerId);roam?.setInput(button.dataset.roamInput,pointers.size>0);button.setAttribute('aria-pressed',String(pointers.size>0));};
  button.addEventListener('pointerdown',event=>{if(!roam?.getState().active)return;event.preventDefault();pointers.add(event.pointerId);button.setPointerCapture(event.pointerId);roam.setInput(button.dataset.roamInput,true);button.setAttribute('aria-pressed','true');});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,release);
  button.addEventListener('keydown',event=>{if(event.code==='Space'||event.code==='Enter'){event.preventDefault();roam?.setInput(button.dataset.roamInput,true);button.setAttribute('aria-pressed','true');}});
  button.addEventListener('keyup',event=>{if(event.code==='Space'||event.code==='Enter'){event.preventDefault();roam?.setInput(button.dataset.roamInput,false);button.setAttribute('aria-pressed','false');}});
  button.addEventListener('blur',()=>{pointers.clear();roam?.setInput(button.dataset.roamInput,false);button.setAttribute('aria-pressed','false');});
}


$('point-search').addEventListener('input',()=>{state.query=$('point-search').value.trim();if(state.data)updateFiltered(false);});
$('floor-filter').addEventListener('change',()=>{state.floor=$('floor-filter').value;updateFiltered();});
$('types-all').addEventListener('click',()=>{if(!state.data)return;state.types=new Set(state.data.types.map(type=>type.id));buildFilters();updateFiltered();});
$('types-none').addEventListener('click',()=>{if(!state.data)return;state.types.clear();buildFilters();updateFiltered();});
for(const id of ['reset-filters','empty-reset'])$(id).addEventListener('click',()=>{if(state.data)resetFilters();});
$('toggle-labels').addEventListener('click',()=>{state.labels=!state.labels;$('toggle-labels').setAttribute('aria-pressed',String(state.labels));$('marker-layer').classList.toggle('show-labels',state.labels);saveFilters();});
$('quality-toggle').addEventListener('click',()=>{state.quality=state.quality==='clear'?'fast':'clear';updateQuality();saveFilters();});
$('reset-view').addEventListener('click',overview);$('top-view').addEventListener('click',topView);$('zoom-in').addEventListener('click',()=>zoom(.78));$('zoom-out').addEventListener('click',()=>zoom(1.28));
$('close-detail').addEventListener('click',closeDetail);$('open-filters').addEventListener('click',()=>setFiltersOpen(true));for(const id of ['close-filters','sidebar-shade'])$(id).addEventListener('click',()=>setFiltersOpen(false));
$('retry-load').addEventListener('click',()=>location.reload());
$('language-toggle').addEventListener('click',async()=>{const next=state.language==='en'?'zh-CN':'en';if(window.DUKE_I18N){const success=await window.DUKE_I18N.setLanguage(next);if(!success)return;}state.language=next;try{localStorage.setItem(LANGUAGE_KEY,state.language);}catch{/* This tab can still switch languages. */}applyLanguage();});
window.addEventListener('storage',event=>{if(event.key===LANGUAGE_KEY){state.language=event.newValue==='en'?'en':'zh-CN';applyLanguage();}});
if(layerId)window.addEventListener('mapvisibilitychange',({detail})=>{
  if((!detail || detail==='darkwater') && state.data)updateFiltered(false);
});
window.addEventListener('keydown',event=>{if(event.key==='Escape'){const rs=roam?.getState();const lockGrace=rs?.active&&(rs.pointerLocked||performance.now()-(rs.lockChangedAt||0)<400);if(!lockGrace)stopRoam();closeDetail();setFiltersOpen(false);}});
const mapApi={getState:()=>({mapId:MAP.id,layerId,placedCount:state.points.filter(p=>validPosition(p.position)).length,unplacedCount:state.points.filter(p=>!validPosition(p.position)).length,ready:state.ready,loadingStage:state.loading.kind,quality:state.quality,pixelRatio:renderer?.getPixelRatio()||0,totalPoints:state.points.length,filteredCount:state.filtered.length,renderedMarkerCount:state.onScreen,selectedId:state.selected?.id||null,typeCounts:Object.fromEntries((state.data?.types||[]).map(type=>[type.id,{total:state.points.filter(p=>p.type===type.id).length,shown:state.filtered.filter(p=>p.type===type.id).length}])),enabledTypes:[...state.types],statusFilters:[...state.statuses],enabledLayers:[...state.layers],roam:roam?.getState()||{active:false,mode:'run'},orbitGuard:orbitGuard?.getState()||null,model:{meshes:state.modelStats?.meshes || model?.children.length || 0,triangles:renderer?.info.render.triangles||0,drawCalls:renderer?.info.render.calls||0,textureCount:state.modelStats?.textures||0},cameraPosition:camera?.position.toArray(),target:controls?.target.toArray(),errors:[...(state.error?[state.error]:[]),...state.textureFailures]}),enterRoam:heading=>beginRoam(heading),exitRoam:stopRoam,setRoamMode,getPoint:id=>state.points.find(p=>p.id===id),focusPoint:id=>{const p=state.points.find(p=>p.id===id);if(p)selectPoint(p,true);},setView:view=>{if(view==='top')topView();else if(['close','beach'].includes(view)&&validPosition(manifest?.camera?.position)&&validPosition(manifest?.camera?.target)){closeView();}else overview();}};
window.dukeMap3D=mapApi;window[MAP.apiName]=mapApi;
$('map-selector').value=MAP.id;$('map-selector').addEventListener('change',()=>{const next=$('map-selector').value;if(MAPS[next]&&next!==MAP.id)location.href=mapUrl(`./${next}-3d.html?v=${VERSION}`);});
start();
