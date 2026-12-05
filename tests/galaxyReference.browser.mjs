import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {launchFirefox} from '../test/atlas-baseline/firefox.mjs';
const firefox=process.argv.includes('--firefox'),b=await (firefox?launchFirefox:launchChrome)(fileURLToPath(new URL('../',import.meta.url)),{timeoutMs:120000});
async function navigate(){if(firefox)await b.call('browsingContext.navigate',{context:b.context,url:b.origin+'/',wait:'complete'});else await b.call('Page.navigate',{url:b.origin+'/'});}
async function until(expression,milliseconds=30000){const end=Date.now()+milliseconds;do{if(await b.evaluate(expression))return;await wait(100);}while(Date.now()<end);throw Error('Timeout: '+expression);}
try{
 await navigate();await until(`!!document.querySelector('.map-view canvas')`);
 await b.evaluate(`(async()=>{window.app=await import('/scripts/map.js');const {templateGalaxy}=await import('/libraries/galaxy/definition.js'),{newComponent}=await import('/libraries/galaxy/authoring.js');app.galaxyScene.configure({renderMode:'reference',pixelBudget:400,steps:64,densityBlocks:8});const recipe=templateGalaxy(),c=newComponent('gaussian','cloud');c.parameters=[.25,.25,.25,0];c.textured=false;recipe.field.components=[c];recipe.field.irregularity=0;recipe.fieldUnitLy=50000;const g=app.worldStore.addCelestialGroup('Reference',{x:0,y:0,z:0},'galaxy',null,'galaxy');window.gid=g.id;app.commands.editEntity(gid,{galaxy:recipe});app.selectionState.setIds([gid]);app.workspace.load({version:1,maximized:null,areas:[{id:'top',editor:'map',states:{map:{direction:'top',projection:'orthographic'}},x:0,y:0,width:.35,height:1},{id:'front',editor:'map',states:{map:{direction:'front',projection:'perspective'}},x:.35,y:0,width:.35,height:1},{id:'settings',editor:'renderSettings',states:{renderSettings:{advanced:true,statistics:true}},x:.7,y:0,width:.3,height:1}]});app.commands.frameSelected();window.choose=(label,value)=>{const input=document.querySelector('[aria-label="'+label+'"]');input.value=value;input.dispatchEvent(new Event('change'));};window.snapshot=JSON.stringify(app.worldStore.getSnapshot());return true;})()`);
 await until(`app.galaxyScene.stats().reference.views.length===2&&app.galaxyScene.stats().reference.views.every(v=>v.current)`);
 let first=await b.evaluate(`({stats:app.galaxyScene.stats(),top:app.galaxyScene.fieldImageSummary('top'),front:app.galaxyScene.fieldImageSummary('front')})`);
 assert.equal(first.stats.backend,'reference');assert.equal(first.stats.cache.started,0);assert.ok(first.top.sum[0]>0&&first.front.sum[0]>0);assert.equal(first.stats.reference.views.length,2);
 assert.equal(await b.evaluate(`document.querySelector('[aria-label="Density block budget"]').disabled`),true);
 console.log('Reference images published in both views.');
 // Ink-only changes reuse the exact image. A preset selects both method and sampling.
 await b.evaluate(`(()=>{window.draws=app.galaxyScene.stats().reference.views.map(v=>v.draws);app.galaxyScene.configure({color:'#aabbcc',contours:.4});return true;})()`);await wait(350);
 assert.deepEqual(await b.evaluate(`app.galaxyScene.stats().reference.views.map(v=>v.draws)`),await b.evaluate('draws'));
 assert.equal(await b.evaluate(`(()=>{choose('Render quality preset','reference');const s=app.galaxyScene.settings();app.galaxyScene.configure({pixelBudget:400,steps:64,densityBlocks:8});return s.renderMode==='reference'&&s.steps===512&&s.color==='#aabbcc';})()`),true);
 await until(`app.galaxyScene.stats().reference.views.every(v=>v.current)`);
 // Supersede expensive work, then change the actual recipe. Only the final image may publish.
 await b.evaluate(`(()=>{app.galaxyScene.configure({pixelBudget:60000,steps:8192});return true;})()`);await wait(150);
 await b.evaluate(`(()=>{app.galaxyScene.configure({pixelBudget:400,steps:64});const r=structuredClone(app.worldStore.getEntity(gid).galaxy);r.field.components[0].density=.2;app.commands.editEntity(gid,{galaxy:r});return true;})()`);
 await until(`app.galaxyScene.stats().reference.views.every(v=>v.current)&&!app.galaxyScene.stats().reference.active`);
 const final=await b.evaluate(`app.galaxyScene.fieldImageSummary('top')`);assert.ok(final.sum[0]<first.top.sum[0]*.3);
 await b.evaluate(`(()=>{app.commands.undo();return true;})()`);await until(`app.galaxyScene.stats().reference.views.every(v=>v.current)`);
 assert.equal(await b.evaluate(`JSON.stringify(app.worldStore.getSnapshot())===snapshot`),true,'render choices do not mutate scene data');
 console.log('Reference material reuse, cancellation and history passed.');
 // Session persistence, including the selected mode, uses the existing live settings abstraction.
 await wait(700);await navigate();await until(`!!document.querySelector('.map-view canvas')`);await b.evaluate(`(async()=>{window.app=await import('/scripts/map.js');return true;})()`);
 assert.equal(await b.evaluate(`app.galaxyScene.settings().renderMode`),'reference');
 await until(`app.galaxyScene.stats().reference.views.length===2&&app.galaxyScene.stats().reference.views.every(v=>v.current)`);
 console.log('Reload persistence passed; preparing cached renderer.');
 await b.evaluate(`(()=>{const input=document.querySelector('[aria-label="Render quality preset"]');input.value='integrated';input.dispatchEvent(new Event('change'));app.galaxyScene.configure({pixelBudget:400,steps:16,densityBlocks:8,maxLevel:0});return true;})()`);
 assert.equal(await b.evaluate(`app.galaxyScene.settings().renderMode`),'sparse');
 await until(`app.galaxyScene.stats().pigment.views.length===2&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)&&!app.galaxyScene.stats().cache.inFlight&&!app.galaxyScene.stats().cache.queued`,180000);
 assert.equal(await b.evaluate(`document.querySelector('[aria-label="Density block budget"]').disabled`),false);
 const cached=await b.evaluate(`({top:app.galaxyScene.fieldImageSummary('top'),front:app.galaxyScene.fieldImageSummary('front'),stats:app.galaxyScene.stats()})`);
 assert.ok(cached.top.sum[0]>0,JSON.stringify({cached,errors:b.errors}));
 // Leaving reference mode terminates the worker and releases its images.
 assert.equal(await b.evaluate(`app.galaxyScene.stats().reference.views.length`),0);
 assert.deepEqual(b.errors,[]);console.log(firefox?'Firefox':'Chrome','reference worker, projections, two views, cancellation, material reuse, undo, persistence and cached-mode return passed.');
}finally{await b.close();}
