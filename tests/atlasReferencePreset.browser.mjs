// Bounded live-map art-direction acceptance; Chrome profile is disposable.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {call,evaluate}=browser;
 const until=async(expression)=>{for(let i=0;i<300;i++){if(await evaluate(expression))return;await wait(100);}throw Error('Timeout: '+expression);};
 await call('Emulation.setDeviceMetricsOverride',{width:1320,height:900,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:browser.origin+'/test/atlas-baseline/'});
 await until(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`);
 await evaluate(`(async()=>{window.api=await (await import('/test/atlas-baseline/browser.js')).ready;window.app=api.app;api.setPose('dense');const render=app.mapRendering.render;app.mapRendering.render=(view,scene,animated)=>{window.scene=scene;return render(view,scene,animated);};return true;})()`);
 await until(`app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)`);
 await evaluate(`app.workspace.addTab('top','atlasStyle');true`);
 await until(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Create Leuven preset')`);
 await until(`app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)`);
 const before=await evaluate(`({project:app.worldStore.getSnapshot(),galaxy:app.galaxyScene.stats()})`);
 await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Create Leuven preset').click();true`);
 await until(`app.worldStore.getSnapshot().atlas.styles.some(s=>s.name==='Leuven-inspired atlas')`);
 const after=await evaluate(`app.worldStore.getSnapshot()`);
 assert.deepEqual(after.celestialObjects,before.project.celestialObjects);
 assert.deepEqual(after.celestialGroups,before.project.celestialGroups);
 assert.equal(after.atlas.materials.find(m=>m.id===after.atlas.activeMaterialId).name,'Leuven blue bands');
 const galaxy=await evaluate(`app.galaxyScene.stats()`);
 assert.equal(galaxy.definitions,before.galaxy.definitions,'authored fields are unchanged');
 assert.equal(galaxy.settings.exposure,before.galaxy.settings.exposure,'no exposure reintegration requested');
 await evaluate(`app.commands.undo();true`);assert.deepEqual(await evaluate(`app.worldStore.getSnapshot()`),before.project);
 await evaluate(`app.commands.redo();api.setPose('dense');true`);
 for(const variant of ['light','dark']){
  // Theme preference remains independent of project undo and UI mode.
  await evaluate(`app.workspace.addTab('top','theme');true`);
  await until(`document.querySelector('[data-theme-scope="atlas"]')`);
  await evaluate(`(()=>{const t=document.querySelector('[data-theme-scope="atlas"]');t.checked=${variant==='light'};t.dispatchEvent(new Event('change'));api.setPose('dense');return true;})()`);
  await until(`app.atlasPresentation.getVariant()==='${variant}'`);
  await until(`(()=>{let count=0;scene?.traverse(o=>{if(o.userData.role==='atlas-symbol'&&o.visible)count++;});return count>10;})()`);
  assert.equal(await evaluate(`scene.background.getHexString()`),variant==='light'?'faf9f5':'18232b');
  assert.equal(await evaluate(`app.atlasPresentation.resolveTypography().sizePixels`),10);
  await wait(700);
  if(process.env.ATLAS_PRESET_PREVIEW){
   const shot=await call('Page.captureScreenshot',{format:'png'});
   await writeFile(process.env.ATLAS_PRESET_PREVIEW+'-'+variant+'.png',Buffer.from(shot.data,'base64'));
  }
  await evaluate(`api.setPose('interior');true`);
  await until(`app.galaxyScene.stats().pigment.views.length===4&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)`);
  if(process.env.ATLAS_PRESET_PREVIEW){
   const shot=await call('Page.captureScreenshot',{format:'png'});
   await writeFile(process.env.ATLAS_PRESET_PREVIEW+'-'+variant+'-interior.png',Buffer.from(shot.data,'base64'));
  }
 }
 assert.deepEqual(browser.errors,[]);
 console.log('PASS reference preset UI, paired undo/redo, unchanged world/fields, both modes and interior rendering');
}finally{await browser.close();}
