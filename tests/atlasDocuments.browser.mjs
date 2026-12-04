// Real workspace integration; disposable browser profile, no screenshot/cache archive.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {evaluate,call}=browser;
 const until=async(expr,label)=>{for(let i=0;i<300;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout: '+label);};
 await call('Page.navigate',{url:browser.origin+'/'});
 await until(`document.querySelectorAll('.map-view canvas').length===4`,'main map');
 const viewHelpers=`window.yamlEditors=()=>[...document.querySelectorAll('[data-yaml-element="yaml-input"]')].map(el=>ace.edit(el));window.form=()=>document.querySelector('.atlas-options');window.clickForm=text=>[...form().querySelectorAll('button')].find(b=>b.textContent===text).click();`;
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');const {createAtlasFixture}=await import('/test/atlas-baseline/fixture.js');app.galaxyScene.configure({pixelBudget:120000,steps:32,errorPixels:3,maxLevel:4,densityBlocks:128,maxInFlight:1});app.commands.openProject(createAtlasFixture().project);window.key=app.atlasDocuments.create('style');window.doc=app.atlasDocuments.get(key);const layout=app.workspace.getLayout();for(const area of layout.areas){if(area.id==='top'||area.id==='front'){area.editor='yaml';area.states={yaml:{target:key}};delete area.tabs;delete area.activeTab;}if(area.id==='right'){area.editor='atlasStyle';area.states={atlasStyle:{target:key}};delete area.tabs;delete area.activeTab;}}app.workspace.load(layout);${viewHelpers}return true;})()`);
 await until(`yamlEditors().length===2&&!!form()`,'two YAML views and options');
 await evaluate(`(()=>{yamlEditors()[0].setValue('# Shared chart ink\\n'+doc.getState().text.replace('New atlas style','"Evening sky" # retain'),-1);return doc.flush();})()`);
 assert.equal(await evaluate(`yamlEditors()[1].getValue()===doc.getState().text`),true);
 assert.equal(await evaluate(`form().querySelector('[aria-label="Asset name"]').value`),'Evening sky');
 await evaluate(`(()=>{window.before=app.worldStore.getSnapshot();window.undoBefore=JSON.stringify(app.history.exportState());const input=form().querySelector('[aria-label="Palette background"]');input.value='#102030';input.dispatchEvent(new Event('input'));return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolve().palette.background`),'#102030');
 assert.equal(await evaluate(`JSON.stringify(app.worldStore.getSnapshot())===JSON.stringify(before)`),true);
 assert.equal(await evaluate(`JSON.stringify(app.history.exportState())===undoBefore`),true);
 assert.equal(await evaluate(`yamlEditors().every(e=>e.getValue().includes('#102030')&&e.getValue().includes('# retain'))`),true);
 await evaluate(`clickForm('Cancel');true`);
 assert.equal(await evaluate(`doc.getState().preview`),false);assert.equal(await evaluate(`JSON.stringify(app.worldStore.getSnapshot())===JSON.stringify(before)`),true);
 await evaluate(`(()=>{const input=form().querySelector('[aria-label="Palette background"]');input.value='#102030';input.dispatchEvent(new Event('input'));clickForm('Apply');return true;})()`);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.styles[0].variants.dark.palette.background`),'#102030');
 assert.match(await evaluate(`doc.getState().text`),/# retain/);
 await evaluate(`app.commands.undo();true`);assert.equal(await evaluate(`app.atlasPresentation.resolve().palette.background`),'#181a1b');
 await evaluate(`app.commands.redo();true`);assert.equal(await evaluate(`form().querySelector('[aria-label="Palette background"]').value`),'#102030');
 console.log('PASS two YAML windows and form share source, rendered previews, comments and one undo history');

 await evaluate(`(()=>{doc.changeText('schemaVersion: [');doc.flush();return true;})()`);
 assert.equal(await evaluate(`yamlEditors().every(e=>e.getValue()==='schemaVersion: [')`),true);
 assert.equal(await evaluate(`form().querySelector('[aria-label="Palette background"]').disabled`),true);
 await evaluate(`(()=>{const a=app.worldStore.getSnapshot().atlas;a.styles[0].name='Would overwrite';try{app.commands.editAtlas(a);return false;}catch{return true;}})()`).then(result=>assert.equal(result,true));
 await evaluate(`app.liveSession.flush();true`);
 assert.equal(await evaluate(`JSON.parse(localStorage.getItem('starmap.live/'+app.liveSession.id+'/document')).atlasDrafts[0].text`),'schemaVersion: [');
 const savedKey=await evaluate(`key`);await wait(250);await call('Page.reload');
 await until(`document.querySelectorAll('.yaml-workspace-editor').length===2`,'restored YAML layout');
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');window.key=${JSON.stringify(savedKey)};window.doc=app.atlasDocuments.get(key);${viewHelpers}return true;})()`);
 assert.equal(await evaluate(`doc.getState().text`),'schemaVersion: [');assert.equal(await evaluate(`doc.getState().dirty`),true);
 assert.equal(await evaluate(`form().querySelector('[aria-label="Palette background"]').disabled`),true);
 await evaluate(`doc.reload();app.workspace.split('top','y');true`);
 assert.equal(await evaluate(`yamlEditors().length`),3);
 assert.equal(await evaluate(`JSON.stringify(app.workspace.getLayout()).includes('Shared chart ink')`),false,'layout has identities, never document data');
 await evaluate(`(()=>{const layout=app.workspace.getLayout();app.workspace.load(layout);window.doc=app.atlasDocuments.get(key);return true;})()`);
 assert.equal(await evaluate(`yamlEditors().every(e=>e.getValue()===doc.getState().text)`),true);
 // Follow selection changes only the target; the previous pinned document remains shared.
 await evaluate(`(()=>{const root=document.querySelector('.yaml-workspace-editor').closest('.workspace-area'),follow=root.querySelector('.atlas-document-target input');follow.checked=true;follow.dispatchEvent(new Event('change'));app.selectionState.setIds(['landmark']);return true;})()`);
 assert.equal(await evaluate(`document.querySelector('[aria-label="YAML document target"]').value`),'entity:landmark');
 await evaluate(`(()=>{const model=app.atlasDocuments.get('entity:landmark');model.patch(['names','visible'],false);return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolveNames({entity:app.worldStore.getEntity('landmark'),selected:true}).visible`),false);
 console.log('PASS invalid-draft guards and reload recovery, split/reopen identity and follow-selection presentation');

 await evaluate(`(()=>{window.materialKey=app.atlasDocuments.create('material');app.workspace.openEditor({editor:'material',placement:'tab',targetAreaId:'right',state:{target:materialKey}});window.material=app.atlasDocuments.get(materialKey);return true;})()`);
 await until(`!!document.querySelector('[aria-label="Pigment"]')`,'material form');
 await until(`app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)`,'material density settled');
 const revision=await evaluate(`app.galaxyScene.stats().revision`);
 await evaluate(`(()=>{const input=document.querySelector('[aria-label="Pigment"]');input.value='0.22';input.dispatchEvent(new Event('input'));return true;})()`);
 assert.equal(await evaluate(`app.galaxyScene.settings().pigment`),.22);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.materials[0].pigment`),.65);
 await evaluate(`(()=>{const root=document.querySelector('[aria-label="Pigment"]').closest('.atlas-options');[...root.querySelectorAll('button')].find(b=>b.textContent==='Apply').click();return true;})()`);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.materials[0].pigment`),.22);
 assert.equal(await evaluate(`app.galaxyScene.stats().revision`),revision,'material change does not revise density');
 await evaluate(`app.commands.undo();true`);assert.equal(await evaluate(`app.galaxyScene.settings().pigment`),.65);
 const serialized=await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');return p.serializeProject(app.worldStore.getSnapshot());})()`);
 await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');app.commands.openProject(p.parseProject(${JSON.stringify(serialized)}));return true;})()`);
 assert.equal(await evaluate(`app.atlasDocuments.get(key).getState().text.includes('# Shared chart ink')`),true);
 // Preserve an orphan draft on deliberate project replacement and make recovery visible.
 await evaluate(`(()=>{doc.changeText('schemaVersion: [');const project=app.worldStore.getSnapshot();app.commands.openProject(project);return true;})()`);
 assert.equal(await evaluate(`app.atlasDocuments.recovery().length>0`),true);
 assert.equal(await evaluate(`app.atlasDocuments.get(key).getState().dirty`),false);
 assert.deepEqual(browser.errors,[]);
 console.log('PASS live material preview/commit/undo without density rebake, JSON comment roundtrip, project-switch draft recovery; no browser/WebGL errors');
}finally{await browser.close();}
