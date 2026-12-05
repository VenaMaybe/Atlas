import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await browser.call('Page.navigate',{url:browser.origin+'/'});
 for(let i=0;i<200;i++){if(await browser.evaluate(`document.querySelector('.map-view canvas')!==null`))break;await wait(50);}
 // Poll the long GPU suite: several cold shader builds may exceed a single CDP call's timeout.
 await browser.evaluate(`globalThis.__phenomenaCheck={done:false,stage:'starting'};(async()=>{
  const THREE=await import('three'),{createGalaxyBackend}=await import('/libraries/galaxy/backend.js'),{phenomenaFixture}=await import('/test/atlas-baseline/phenomena.js'),{numericRecipeKey}=await import('/libraries/galaxy/channelLayout.js'),{fieldBounds}=await import('/libraries/galaxy/field.js'),{operatorBounds,sampleChannels}=await import('/libraries/galaxy/operators.js'),{sourcePoint}=await import('/libraries/galaxy/spatial.js');
  const renderer=new THREE.WebGLRenderer();renderer.setSize(160,120,false);renderer.autoClear=false;const backend=createGalaxyBackend(renderer,()=>{});backend.configure({densityBlocks:48,maxLevel:0,steps:32,pixelBudget:19200,grain:0});
  const camera=new THREE.PerspectiveCamera(50,4/3,.001,100);camera.position.set(0,2,3);camera.lookAt(0,0,0);camera.updateMatrixWorld();const element=document.createElement('div');element.setAttribute('data-area','probe');const view={camera,controls:{target:new THREE.Vector3()},element};
  const rows=[];
  const source=(recipe,id,position=[0,0,0])=>({id,recipe,key:numericRecipeKey(recipe),position,rotation:recipe.rotation,scale:recipe.fieldUnitLy,bounds:operatorBounds(recipe,fieldBounds(recipe.field))});
  async function settle(){const deadline=performance.now()+120000;while(performance.now()<deadline){backend.beginFrame(1);renderer.setRenderTarget(null);renderer.setViewport(0,0,160,120);renderer.setClearColor(0,0);renderer.clear();const done=backend.draw(view,4);if(backend.stats().cache.error)throw Error(backend.stats().cache.error);const state=backend.stats();if(renderer.getContext().isContextLost())throw Error('GPU context lost');if(done&&!state.cache.queued&&!state.cache.inFlight&&!state.atlas.queuedUploads&&state.pigment.views.every(v=>v.current))return;await new Promise(r=>setTimeout(r,10));}throw Error('Galaxy did not settle: '+JSON.stringify(backend.stats()));}
  // Off-grid hardware trilinear filtering has implementation-dependent weight precision.
  // Scale tolerance per channel, with a 1% peak floor so vanishing tails do not dominate.
  function compare(points,tolerance=2e-4){const gpu=backend.probeChannels(points),cpu=backend.referenceChannels(points);let maxRelative=0;for(const mode of ['legacy','normalized','calibrated'])for(const channel of ['stellar','emission','dust']){const peak=Math.max(...cpu.map(p=>p[mode][channel]));for(let i=0;i<points.length;i++){const a=gpu[i][mode][channel],b=cpu[i][mode][channel];maxRelative=Math.max(maxRelative,Math.abs(a-b)/Math.max(Number.MIN_VALUE,Math.abs(b),peak*.01));}}if(maxRelative>tolerance)throw Error('GPU/reference mismatch '+maxRelative);return {gpu,cpu,maxRelative};}
  try{
   for(const scenario of ['normalized','calibrated','masked']){
    globalThis.__phenomenaCheck.stage=scenario;
    const mode=scenario==='calibrated'?'calibrated':'normalized',recipe=phenomenaFixture(mode);
    if(scenario==='masked'){recipe.rotation=[.1,.2,.3];recipe.groups=[{id:'gas-frame',parentId:null,center:[.1,.1,0],rotation:[.1,.3,0],scale:[1.2,.8,1]}];recipe.field.components[0].groupId='gas-frame';recipe.operators=[{id:'mask',owner:'gas',frame:'component',channel:'emission',kind:'mask',position:[0,0,0],radius:.25,amount:.6,seed:1,frequency:8,octaves:3,roughness:.5,referenceLength:1}];}
    const s=source(recipe,'single');backend.setSources([s],1);await settle();
    const root=backend.cache.nodes[backend.cache.recipes.get(s.key).root],points=[];
    for(let x=3;x<13;x++){const p=root.bounds.min.map((n,i)=>n+((i===0?x:8)+.5)/16*(root.bounds.max[i]-n));const world=sourcePoint(s,p);points.push(Object.fromEntries(['x','y','z'].map((k,i)=>[k,world[i]])));}
    const parity=compare(points);let maxCanonicalRelative=0;
    for(let i=0;i<points.length;i++){const expected=sampleChannels(recipe,sourcePoint(s,Object.values(points[i]),true),Math.max(...root.bounds.max.map((n,j)=>n-root.bounds.min[j]))/16);for(const channel of ['stellar','emission','dust'])maxCanonicalRelative=Math.max(maxCanonicalRelative,Math.abs(parity.gpu[i][mode][channel]-expected[channel])/Math.max(1e-6,Math.abs(expected[channel])));}
    if(maxCanonicalRelative>2e-4)throw Error('GPU/canonical center mismatch '+maxCanonicalRelative);
    if(parity.gpu.some(p=>p[mode].stellar!==0))throw Error('Gas/dust invented stars');
    const summary=backend.fieldImageSummary('probe');if(summary.sum[1]<=0||summary.sum[2]<=0||summary.sum[0]!==0)throw Error('Missing integrated phenomena');
    if(scenario==='normalized'){
     const draws=backend.stats().pigment.draws,bakes=backend.stats().cache.started;
     backend.configure({contours:0});await settle();if(backend.stats().pigment.draws!==draws)throw Error('Disabling ink unnecessarily reintegrated the field');
     backend.configure({contours:.2});await settle();if(backend.stats().pigment.draws<=draws)throw Error('Enabling contours reused an unrefined field image');
     if(backend.stats().cache.started!==bakes)throw Error('Contour toggle rebaked density');
    }
    rows.push({mode:scenario,maxRelative:parity.maxRelative,maxCanonicalRelative,columns:summary.sum,bytes:backend.stats().atlas.bytes});
   }
   globalThis.__phenomenaCheck.stage='mixed-world';
   const recipes=[phenomenaFixture(),phenomenaFixture('calibrated')];recipes[1].channels.calibration.emission=1e-30;
   const legacy=phenomenaFixture();legacy.version=2;delete legacy.channels;legacy.field.components=[{...legacy.field.components[0],density:4}];
   const sources=Array.from({length:10},(_,i)=>source(i<2?legacy:recipes[i%2],String(i)));backend.setSources(sources,1);await settle();
   const points=[{x:-.35,y:0,z:0},{x:.4,y:0,z:0},{x:0,y:.1,z:0}],mixed=compare(points,.005);
   if(mixed.gpu[0].legacy.stellar<.9||mixed.gpu[0].normalized.emission<=1||mixed.gpu[0].calibrated.emission<=0)throw Error('Mixed cohort clamping or calibration lost');
   if(backend.stats().worldGroups<3)throw Error('World cache did not split channel cohorts');
   rows.push({mode:'mixed-world',maxRelative:mixed.maxRelative,worldGroups:backend.stats().worldGroups});
   // Keep the same intrinsic key when only metadata changes.
   const before=backend.stats().cache.started,edited=structuredClone(recipes[0]);edited.channels.bindings[0].color='#ffffff';const replaced=sources.map(s=>s.recipe===recipes[0]?source(edited,s.id):s);backend.setSources(replaced,1);await settle();
   if(backend.stats().cache.started!==before)throw Error('Color metadata rebaked scalar pages');
   backend.setSources([source(phenomenaFixture(),'exterior')],1);await settle();const farBefore=backend.stats().pigment.views[0].far;camera.position.set(0,2000,3000);camera.lookAt(0,0,0);camera.updateMatrixWorld();await settle();if(backend.stats().pigment.views[0].far<1)throw Error('Far-summary path not exercised');const far=backend.fieldImageSummary('probe');if(far.sum[1]<=0||far.sum[2]<=0)throw Error('Distant source signal disappeared');rows.push({mode:'far',before:farBefore,columns:far.sum});
  }finally{backend.dispose();renderer.dispose();renderer.forceContextLoss();}
  return rows;
 })().then(value=>Object.assign(globalThis.__phenomenaCheck,{done:true,value}),error=>Object.assign(globalThis.__phenomenaCheck,{done:true,error:error.stack||String(error)}));true`);
 let check,stage;
 const deadline=Date.now()+180000;
 do{await wait(250);check=await browser.evaluate('globalThis.__phenomenaCheck');if(check.stage!==stage){stage=check.stage;console.log('GPU scenario:',stage);}}while(!check.done&&Date.now()<deadline);
 assert.ok(check.done,`GPU suite timed out during ${check.stage}`);assert.equal(check.error,undefined);const results=check.value;
 // Exercise the real application's command/history/project path as well.
 const live=await browser.evaluate(`(async()=>{const app=await import('/scripts/map.js'),{phenomenaFixture}=await import('/test/atlas-baseline/phenomena.js'),{serializeProject,parseProject}=await import('/scripts/projectData.js');const g=app.worldStore.addCelestialGroup('Phenomena',{x:0,y:0,z:0},'galaxy',null,'galaxy'),recipe=phenomenaFixture();app.commands.editEntity(g.id,{galaxy:recipe});const edited=app.worldStore.getEntity(g.id).galaxy;app.commands.undo();const undone=app.worldStore.getEntity(g.id).galaxy.version;app.commands.redo();const saved=serializeProject(app.worldStore.getSnapshot());app.commands.openProject(parseProject(saved));return {edited,undone,reopened:app.worldStore.getEntity(g.id).galaxy};})()`);
 assert.equal(live.undone,1);assert.deepEqual(live.edited,live.reopened);assert.equal(live.reopened.version,3);
 await wait(150);assert.deepEqual(browser.errors,[]);console.log(JSON.stringify(results));
}finally{await browser.close();}
