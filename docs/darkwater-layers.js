(() => {
  const sections = [
    {name:['能源层','Energy Module Floor'], layers:['layer01-1','layer01-2','layer01-3','layer01-4']},
    {name:['实验层','Laboratory Floor'], layers:['layer02-1','layer02-2','layer02-3']},
    {name:['第三层','Floor 3'], groupLabel:['第三层 · 阿塔庄园','Floor 3 · Ata Manor'], layers:['layer03-1','layer03-2']}
  ];
  const byLayer = new Map(sections.flatMap(section => section.layers.map(id => [id,section])));
  const valid = id => byLayer.has(id);
  const tacticalEntry = document.getElementById('dw-tactical-entry');
  // A completed transfer is independent of the detail panel, which can close
  // when re-entering roam. A new selection always supersedes that arrival.
  let tacticalPoint=null, landingMode='';
  function setTacticalPoint(point, mode='') {
    if (!point && landingMode) return;
    tacticalPoint=point?.layer==='config' && !point.personal ? point : null;
    landingMode=mode;
    syncTactical(fromSearch(location.search),document.documentElement.lang);
  }
  function syncLandingMode(pose) {
    if (!landingMode) return;
    const mode=pose.mode==='fly' ? (pose.fastFlight?'fast':'fly') : 'run';
    if (mode!==landingMode) setTacticalPoint(tacticalPoint,mode);
  }
  function syncTactical(layer, language) {
    if (!tacticalEntry) return;
    tacticalEntry.hidden = !valid(layer);
    if (tacticalEntry.hidden) return;
    const floor = sections.indexOf(byLayer.get(layer)) + 1;
    const url = new URL('darkwater-tactical.html', document.baseURI);
    url.searchParams.set('floor', floor);
    url.searchParams.set('layer', layer);
    url.searchParams.set('lang', language === 'en' ? 'en' : 'zh-CN');
    if (tacticalPoint && (!landingMode || stopFor(tacticalPoint,layer))) {
      url.searchParams.set('point',tacticalPoint.id);
      if (landingMode) url.searchParams.set('landing',landingMode);
    }
    tacticalEntry.href = url.href;
  }
  let guide;
  function syncGuide(layer, language) {
    const topFloor = sections[2].layers.includes(layer);
    if (!topFloor) {
      if (guide) guide.hidden = true;
      return;
    }
    if (!guide) {
      guide = document.createElement('a');
      guide.className = 'darkwater-guide';
      guide.dataset.i18nSkip = '';
      guide.href = 'https://www.taptap.cn/moment/877231776076925895';
      guide.target = '_blank';
      guide.rel = 'noopener noreferrer';
      guide.innerHTML = '<i aria-hidden="true">▶</i><strong></strong><small></small><em></em><b aria-hidden="true">↗</b>';
      document.getElementById('map-stage').before(guide);
    }
    const en = language === 'en';
    guide.querySelector('strong').textContent = en ? 'Red keycard chest guide' : '红卡顶层开箱攻略';
    guide.querySelector('small').textContent = en ? 'Cabinet puzzle & chest route' : '新机柜开法 · 全箱路线';
    guide.querySelector('em').textContent = '三彩团子 · 1:45';
    guide.hidden = false;
  }
  window.addEventListener('atlasmapchange', event => {
    if (event.detail.map !== 'darkwater') {
      syncGuide(null);
      syncTactical(null);
    }
  });
  function fromSearch(search) {
    const params = new URLSearchParams(search);
    const id = params.get('layer');
    const floor = params.get('floor');
    if (valid(id)) return id;
    return sections[/^[123]$/.test(floor) ? Number(floor)-1 : 0].layers[0];
  }
  function label(id, language) {
    const section = byLayer.get(id);
    if (!section) return '';
    const english = language === 'en';
    return section.name[Number(english)] + (english ? ' · Map ' : ' · 图 ') + id.split('-')[1];
  }
  function floorOf(id) {
    const section = byLayer.get(id);
    return section ? sections.indexOf(section) + 1 : 0;
  }
  function fillSelect(picker, selected, language) {
    if (picker.dataset.language !== language) {
      picker.replaceChildren(...sections.map(section => {
        const group = document.createElement('optgroup');
        group.label = (section.groupLabel || section.name)[Number(language === 'en')];
        for (const id of section.layers) group.append(new Option(label(id,language),id));
        return group;
      }));
      picker.dataset.language = language;
    }
    picker.value = selected;
    const visibleLayer = picker.closest('[hidden]') ? null : selected;
    syncGuide(visibleLayer, language);
    syncTactical(visibleLayer, language);
  }
  const picker = document.getElementById('roam-map-layer');
  const floorPicker = document.getElementById('roam-map-floor');
  function sync3D(language) {
    if (!picker) return;
    const selected = fromSearch(location.search);
    if (!floorPicker) return fillSelect(picker,selected,language);
    const en = language === 'en';
    const section = byLayer.get(selected);
    const floor = sections.indexOf(section)+1;
    floorPicker.setAttribute('aria-label', en ? 'Main floor' : '主楼层');
    picker.setAttribute('aria-label', en ? 'Map section' : '子层');
    if (floorPicker.dataset.language !== language) {
      floorPicker.replaceChildren(...sections.map((item,index) => new Option(
        index === 2 ? (en ? 'Ata Manor' : '阿塔庄园') : item.name[Number(en)], String(index+1)
      )));
      floorPicker.dataset.language = language;
    }
    if (picker.dataset.language !== language || picker.dataset.floor !== String(floor)) {
      picker.replaceChildren(...section.layers.map((id,index) => new Option(
        en ? 'Section '+(index+1) : '分图 '+(index+1), id
      )));
      picker.dataset.language = language;
      picker.dataset.floor = String(floor);
    }
    floorPicker.value = String(floor);
    picker.value = selected;
    syncGuide(selected,language);
    syncTactical(selected,language);
  }
  // Only reciprocal public stops in the per-layer 3D data. The landing's
  // coordinates always come from the destination page, never from the URL.
  const stops = new Map();
  // Each view is [heading, offset bearing, offset in metres]. Angles use π/8.
  for (const [lower,upper,a,b,lowView,highView] of [
    ['layer01-1','layer01-3','173200071:201','173200071:201:upper',[15,15,2],[3,0.5,5]],
    ['layer01-1','layer01-3','173200083:201','173200083:201:upper',[7.5,7.5,2],[6.5,0,5]],
    ['layer01-1','layer01-4','173200081:201','173200081:201:upper',[1,8,4.75],[0.5,2.5,5]],
    ['layer01-4','layer02-1','173200070:201','173200070:202',[7,0,0],[7.5,0,0]],
    ['layer02-1','layer02-2','173200073:201','173200073:202',[8.5,0,0],[8,0,0]],
    ['layer02-1','layer02-2','173200074:201','173200074:202',[7.5,0,0],[6.5,0,0]],
    ['layer02-1','layer02-2','173200080:201','173200080:202',[0.5,0,0],[4,0,0]],
    ['layer02-1','layer02-2','173200085:201','173200085:202',[10.5,10.5,0.5],[12,0,0]],
    ['layer02-1','layer02-2','173200086:201','173200086:202',[9,8,4.5],[7,0,0]],
    ['layer02-1','layer02-3','173200099:203','173200099:302',[3.5,4,5],[0,0,4]],
    ['layer02-2','layer02-3','173200096:203','173200096:302',[10,11,4.5],[0,0,4]],
    ['layer02-3','layer03-2','173200256:202','173200256:201',[8,8,1.5],[0,0,0]],
    ['layer03-1','layer03-2','173200298:201','173200298:202',[7,7,1],[9,9,1]]
  ]) {
    stops.set(a,{layer:lower,other:upper,pair:b,arrow:'↑',view:lowView});
    stops.set(b,{layer:upper,other:lower,pair:a,arrow:'↓',view:highView});
  }
  function stopFor(point,layer) {
    if (!point || point.personal || point.layer!=='config' ||
        !['elevator','portal'].includes(point.type)) return null;
    const stop=stops.get(point.id);
    return stop?.layer===layer && stop.pair===point.pairId ? stop : null;
  }
  function departure(point,layer) {
    const stop=stopFor(point,layer);
    return point.canDepart===false ? null : stop;
  }
  function arrival(points,layer) {
    if (!location.hash.startsWith('#stop=')) return null;
    const params=new URLSearchParams(location.hash.slice(1));
    const point=points.find(p=>p.id===params.get('stop'));
    if (!stopFor(point,layer)) return null;
    const flight=params.get('flight');
    return {point,mode:flight==='fly'||flight==='fast'?'fly':'run',fast:flight==='fast'};
  }
  function travel(point,pose) {
    const stop=departure(point,fromSearch(location.search));
    if (!stop) return;
    const flight=pose.mode==='fly' ? (pose.fastFlight?'&flight=fast':'&flight=fly') : '';
    // Restoring a previous 3D page rebuilds its WebGL context. Resume by the
    // original door instead of at the default spawn when the player goes back.
    const origin=new URL(location.href);
    origin.searchParams.delete('marker');
    origin.searchParams.delete('point');
    origin.searchParams.set('lang',document.documentElement.lang);
    origin.hash='stop='+point.id+flight;
    history.replaceState(history.state,'',origin);
    goToLayer(stop.other,'stop='+stop.pair+flight);
  }
  function landing(nav,point) {
    const [x,y,z]=point.position;
    const [yaw,bearing,distance]=stops.get(point.id).view;
    const angle=bearing*Math.PI/8;
    // Require a walkable surface on this floor. getSpawn alone may substitute
    // a completely unrelated default spawn for an open lift shaft.
    const hit=nav.findGround({x:x-Math.sin(angle)*distance,y,z:z-Math.cos(angle)*distance},
      {maxDrop:.55,maxRise:.55,radius:.15});
    if (!hit) return null;
    const p=hit.position;
    return {position:[p.x,p.y,p.z],heading:yaw*Math.PI/8};
  }
  function goToLayer(id,hash='') {
    if (!valid(id)) return;
    const url = new URL(location.href);
    url.searchParams.set('floor', String(sections.indexOf(byLayer.get(id))+1));
    url.searchParams.set('layer',id);
    if (hash || url.hash.startsWith('#stop=')) url.hash=hash;
    url.searchParams.set('lang',document.documentElement.lang);
    url.searchParams.delete('point');
    url.searchParams.delete('marker');
    // Browsers store the current form values in this history entry when navigating.
    sync3D(document.documentElement.lang);
    location.assign(url.href);
  }
  if (picker) {
    sync3D(document.documentElement.lang);
    window.addEventListener('pageshow', () => requestAnimationFrame(() => sync3D(document.documentElement.lang)));
    picker.addEventListener('change', () => goToLayer(picker.value));
    floorPicker?.addEventListener('change', () => goToLayer(sections[Number(floorPicker.value)-1]?.layers[0]));
  }
  window.DUKE_DARKWATER_LAYERS = {valid,fromSearch,label,floorOf,fillSelect,sync3D,setTacticalPoint,syncLandingMode,departure,travel,arrival,landing};
})();
