import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {layoutLabels,overlaps,createLabelIndex} from '../libraries/atlas/labelLayout.js';
import {GridIndex} from '../test/atlas-baseline/vendor/maplibre/grid_index.js';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {call,evaluate}=browser;
 const until=async(expr)=>{for(let i=0;i<300;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout: '+expr);};
 await call('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:browser.origin+'/test/atlas-baseline/'});
 await until(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`);
 await evaluate(`(async()=>{window.api=await(await import('/test/atlas-baseline/browser.js')).ready;window.app=api.app;window.cameras=await import('/test/atlas-baseline/cameras.js');window.key=app.atlasDocuments.createReferencePreset();window.doc=app.atlasDocuments.get(key);doc.patch(['variants','dark','labels'],{fadeMs:0});doc.patch(['variants','dark','visibility','referenceCube'],false);app.selectionState.setIds([]);window.world=app.worldStore.getSnapshot().celestialObjects;window.views=new Map();const prepare=app.celestialScene.prepareForView;app.celestialScene.prepareForView=view=>{views.set(view.element.closest('[data-area]')?.dataset.area,view);return prepare(view);};return true;})()`);
 await until(`views.has('map')&&app.celestialScene.getLabelLayout(views.get('map'))`);
 const frames=[];
 for(const path of ['label-density','inside-turn','pan-zoom'])for(let i=0;i<12;i++){
  await evaluate(`(()=>{const v=views.get('map'),t=${i}/11,p=cameras.sampleCameraPath(${JSON.stringify(path==='pan-zoom'?'label-density':path)},t);v.camera.position.fromArray(p.position);v.controls.target.fromArray(p.target);if(${path==='pan-zoom'}){v.camera.position.x+=t*1800;v.controls.target.x+=t*1800;v.camera.zoom=1+t*.5;}else v.camera.zoom=1;v.camera.updateProjectionMatrix();v.controls.update();app.mapRendering.invalidate();return true;})()`);
  await wait(90);
  frames.push(await evaluate(`app.celestialScene.getLabelLayout(views.get('map')).frame`));
 }
 // Same projected text/symbol metrics and policy for every collision backend.
 const methods={single:{single:true,retain:false,index:'flat'},eight:{retain:false,index:'flat'},retainedFlat:{retain:true,index:'flat'},retainedGrid:{retain:true,index:'grid'},maplibre:{retain:true,index:'maplibre'}};
 const measurements={};let canonical=[];
 for(const [name,method]of Object.entries(methods)){
  let previous=new Map(),accepted=0,eligible=0,switches=0,transitions=0,unwantedOverlaps=0,weightedVisible=0,weight=0;const times=[],placements=[];
  for(const original of frames){const frame=structuredClone(original);if(method.single)for(const l of frame.labels)l.policy.anchors=['right'];
   const factory=()=>{if(method.index==='grid')return createLabelIndex();if(method.index==='maplibre'){const grid=new GridIndex(frame.width,frame.height,64);return {insert:b=>grid.insert(b,b.x,b.y,b.x+b.width,b.y+b.height),hit:b=>grid.query(b.x,b.y,b.x+b.width,b.y+b.height).some(a=>overlaps(a.key,b))};}const boxes=[];return {insert:b=>boxes.push(b),hit:b=>boxes.some(a=>overlaps(a,b))};};
   const start=performance.now(),result=layoutLabels(frame,method.retain?previous:new Map(),factory);times.push(performance.now()-start);const visible=[...result.placements.values()].filter(p=>p.box);
   for(const l of frame.labels){if(l.allowed&&l.width>0){eligible++;const w=1+Math.max(0,l.policy.importance);weight+=w;if(result.placements.get(l.id)?.box)weightedVisible+=w;}const p=result.placements.get(l.id),old=previous.get(l.id);if(old&&!!old.box!==!!p.box)transitions++;if(old?.box&&p.box&&old.anchor!==p.anchor)switches++;}
   for(let i=0;i<visible.length;i++)for(let j=i+1;j<visible.length;j++)if(!visible[i].forced&&!visible[j].forced&&overlaps(visible[i].box,visible[j].box))unwantedOverlaps++;
   accepted+=visible.length;previous=result.placements;placements.push([...result.placements]);
  }
  if(name==='retainedFlat')canonical=placements;if(['retainedGrid','maplibre'].includes(name))assert.deepEqual(placements,canonical,'collision indexes must preserve the same policy');
  times.sort((a,b)=>a-b);measurements[name]={frames:frames.length,accepted,eligible,weightedCoverage:weight?weightedVisible/weight:0,switches,visibilityTransitions:transitions,unwantedOverlaps,medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.floor(times.length*.95)]};assert.equal(unwantedOverlaps,0);
 }
 assert.ok(measurements.eight.accepted>=measurements.single.accepted);
 const idle=await evaluate(`app.celestialScene.getLabelLayout(views.get('map')).runs`);await wait(250);assert.equal(await evaluate(`app.celestialScene.getLabelLayout(views.get('map')).runs`),idle,'idle views do not rerun placement');
 assert.notDeepEqual(await evaluate(`app.celestialScene.getLabelLayout(views.get('top')).placements`),await evaluate(`app.celestialScene.getLabelLayout(views.get('map')).placements`),'cameras keep independent placements');
 await evaluate(`(()=>{window.id=app.celestialScene.getLabelLayout(views.get('map')).frame.labels.find(l=>l.allowed&&l.x>100&&l.x<250&&l.y>60&&l.y<300)?.id??app.celestialScene.getLabelLayout(views.get('map')).frame.labels.find(l=>l.allowed).id;app.selectionState.setIds([id]);app.workspace.addTab('top','atlasStyle');app.workspace.addTab('front','objectPresentation');window.change=(label,value)=>{const el=document.querySelector('[aria-label="'+label+'"]');if(el.type==='checkbox')el.checked=value;else el.value=String(value);el.dispatchEvent(new Event('change'));};return true;})()`);
 await until(`document.querySelector('[aria-label="Alternate label text"]')`);
 await evaluate(`change('Alternate label text','P04 manual label');change('Pin label offset',true);change('Label offset X (px)',25);change('Label offset Y (px)',20);true`);
 await until(`app.atlasPresentation.resolveLabels(id).pinned`);
 await evaluate(`doc.patch(['variants','dark','labels','leaderLines'],true);doc.patch(['variants','dark','labels','debug'],true);true`);
 await until(`document.querySelector('.atlas-label-overlay line')&&document.querySelector('.atlas-label-overlay rect')`);
 assert.match(await evaluate(`app.atlasDocuments.get('entity:'+id).getState().text`),/alternateText: P04 manual label/);
 await evaluate(`doc.patch(['variants','dark','labels','types'],['planet']);true`);
 await until(`app.celestialScene.getLabelLayout(views.get('map')).placements.find(p=>p.id===id)?.reason==='filtered'`);
 await evaluate(`doc.patch(['variants','dark','labels','types'],[]);app.atlasDocuments.get('entity:'+id).patch(['label','offsetX'],10000);true`);
 await until(`app.celestialScene.getLabelLayout(views.get('map')).placements.find(p=>p.id===id)?.reason==='viewport'`);
 await evaluate(`app.commands.undo();true`);
 await until(`app.atlasPresentation.resolveLabels(id).offsetX===25`);
 await evaluate(`app.atlasDocuments.get('entity:'+id).changeText(app.atlasDocuments.get('entity:'+id).getState().text.replace('P04 manual label','P04 live YAML'));true`);
 await until(`document.querySelector('[aria-label="Alternate label text"]').value==='P04 live YAML'`);
 const saved=await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');return p.serializeProject(app.worldStore.getSnapshot());})()`);
 await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');app.commands.openProject(p.parseProject(${JSON.stringify(saved)}));return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolveLabels(id).alternateText`),'P04 live YAML');
 assert.deepEqual(await evaluate(`app.worldStore.getSnapshot().celestialObjects`),await evaluate(`world`));
 if(process.env.ATLAS_P04_PREVIEW){const s=await call('Page.captureScreenshot',{format:'png'});await writeFile(process.env.ATLAS_P04_PREVIEW,Buffer.from(s.data,'base64'));}
 assert.deepEqual(browser.errors,[]);
 const hardware=await evaluate(`(()=>{const gl=app.mapRendering.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return {userAgent:navigator.userAgent,renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)};})()`);
 console.log(JSON.stringify({fixture:'atlas-p00a-v1',viewport:'1500x1000; four views during measurement; DPR 1',hardware:{cpu:os.cpus()[0]?.model,platform:process.platform,...hardware},measurements},null,2));
 console.log('PASS P04 live policies, pins, overlays, filters, clipping, idle cache, two-camera state, YAML, undo and JSON');
}finally{await browser.close();}
