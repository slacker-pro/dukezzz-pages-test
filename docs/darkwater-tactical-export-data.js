import './map-personal-backup.js?v=5c0cb44ca84a7d22';
import {normalizeSketches} from './map-sketch-data.js?v=20261210-map-update-1';
import {readPoints} from './darkwater-tactical-pois.js?v=20261222-suite-3';
import {regionsForLayer} from './darkwater-tactical-slices.js?v=20261212-darkwater-1';

const storageKey='bagel-atlas-local-v1';
const tr=(zh,en)=>window.DUKE_I18N?.language==='en' ? en : zh;
const options={normalize:normalizeSketches, tr, validLayer:id=>typeof id==='string' && /^layer0(?:1-[1-4]|2-[1-3]|3-[12])$/.test(id)};
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);

function readPersonal() {
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (!record(stored)) throw Error();
    const personal={custom:[], notes:{}, routes:{}, observations:{}, sketches:[], ...stored};
    if (!Array.isArray(personal.custom) || !Array.isArray(personal.sketches) ||
        ![personal.routes,personal.notes,personal.observations].every(record)) throw Error();
    return personal;
  } catch { throw Error(tr('本机个人记录无法读取','Could not read this device’s personal records.')); }
}

function download(data,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url; link.download=name+'.json';
  document.body.append(link);
  try { link.click(); } finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000); }
}

export function exportPersonalBackup() {
  download({schemaVersion:3,exportedAt:new Date().toISOString(),personal:readPersonal()},
    tr('DUKE-个人记录','DUKE-Personal-records'));
}

export async function exportMapData(layerId=null) {
  const load=async name=>{
    const res=await fetch('research/darkwater-'+name+'-3.4.json');
    if (!res.ok) throw Error('HTTP '+res.status);
    return res.json();
  };
  let points, regions, atlas;
  try { [points,regions,atlas]=await Promise.all([readPoints(),load('regions'),load('minimap')]); }
  catch { throw Error(tr('地图数据加载失败，请重试','Map data could not be loaded. Try again.')); }
  const layers=new Map(atlas.layers.map(layer=>[layer.id,layer]));
  // The old atlas export includes image-relative x/y as well as the world position.
  const selected=layerId ? layers.get(layerId) : null;
  if (layerId && !selected) throw Error(tr('无法读取所选子层','Selected submap unavailable.'));
  const mapPoints=(selected ? points.filter(point=>point.layer===layerId) : points).map(point=>{
    const layer=layers.get(point.layer), pos=point.world;
    return {...point,map:'darkwater',label:point.name,labelEn:point.nameEn,worldPosition:pos,
      x:.5+(pos.x-layer.centerX)*layer.scale/layer.width, y:.5-(pos.z-layer.centerZ)*layer.scale/layer.height,
      floors:[point.floor],floorEvidence:'game-layer',status:'conditional',sourceKind:'darkwater'};
  });
  const regionType=kind=>selected ? regionsForLayer(regions[kind],selected) : regions[kind];
  const map={map:'darkwater',version:atlas.gameVersion,gameVersion:atlas.gameVersion,layers:selected?[selected]:atlas.layers,points:mapPoints,
    rooms:regionType('rooms'),alert:regionType('alert'),burn:regionType('burn')};
  let personal=readPersonal();
  if (selected) {
    const custom=personal.custom.filter(p=>p.map==='darkwater' && p.layer===layerId);
    const ids=new Set([...mapPoints,...custom].map(p=>p.id));
    const matchingNotes=entries=>Object.fromEntries(Object.entries(entries).filter(([id])=>ids.has(id)));
    personal={custom,notes:matchingNotes(personal.notes),observations:matchingNotes(personal.observations),
      sketches:personal.sketches.filter(s=>s.map==='darkwater' && s.layer===layerId),
      routes:{darkwater:(personal.routes.darkwater || []).filter(id=>ids.has(id))}};
  }
  download({schemaVersion:1,exportedAt:new Date().toISOString(),maps:{darkwater:map},personal},
    tr('DUKE-黑水基地点位与个人记录','DUKE-Darkwater-markers-and-records')+(selected ? '-'+layerId : ''));
}

export async function preparePersonalRestore(file) {
  if (file.size>25*1024*1024)
    throw Error(tr('文件超过 25 MB，请选择个人记录备份','The file exceeds 25 MB. Choose a personal records backup.'));
  let data;
  try { data=JSON.parse(await file.text()); }
  catch { throw Error(tr('文件不是有效的 JSON 备份','The file is not a valid JSON backup.')); }
  const records=window.DUKE_MAP_BACKUP.validate(data,options);
  const merge=()=>window.DUKE_MAP_BACKUP.merge(readPersonal(),records,options);
  const {markerCount,sketchCount}=merge();
  return {
    markerCount,sketchCount,skippedMarkers:records.custom.length-markerCount,skippedSketches:records.sketches.length-sketchCount,
    save() {
      // The file picker and confirmation may both outlive edits in another tab.
      const {next,markerCount,sketchCount}=merge();
      try { localStorage.setItem(storageKey,JSON.stringify(next)); }
      catch { throw Error(tr('保存失败，原有记录已保留','Could not save. Existing records were kept.')); }
      window.dispatchEvent(new Event('atlaspersonalrestore'));
      return {markerCount,sketchCount};
    }
  };
}
