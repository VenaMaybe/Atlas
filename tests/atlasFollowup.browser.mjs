// Real rendered pigment/modes and visibility. Uses one bounded galaxy view; no retained images.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {evaluate,call}=browser;
 const until=async(expr,label)=>{for(let i=0;i<300;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout: '+label);};
 await call('Page.navigate',{url:browser.origin+'/test/atlas-baseline/'});
 await until(`document.getElementById('fixture-state')?.textContent.includes('atlas-p00a-v1')`,'fixture');
 await evaluate(`(async()=>{window.api=await(await import('/test/atlas-baseline/browser.js')).ready;window.app=api.app;api.setPose('exterior');window.materialKey=app.atlasDocuments.create('material');window.styleKey=app.atlasDocuments.create('style');window.material=app.atlasDocuments.get(materialKey);window.style=app.atlasDocuments.get(styleKey);const layout=app.workspace.getLayout();for(const area of layout.areas){if(area.id!=='map'){area.editor=area.id==='top'?'yaml':area.id==='front'?'material':'atlasStyle';area.states={[area.editor]:{target:area.id==='right'?styleKey:materialKey}};delete area.tabs;delete area.activeTab;}}app.workspace.load(layout);
 const original=app.mapRendering.render;app.mapRendering.render=(view,scene,animated)=>{window.drawnScene=scene;return original(view,scene,animated);};
 const renderer=app.mapRendering.renderer,draw=renderer.render.bind(renderer);window.capture=false;window.pixels=null;
 renderer.render=(scene,camera)=>{draw(scene,camera);if(capture&&scene.children.some(o=>o.material?.uniforms?.ink&&o.material?.uniforms?.quantization)){const gl=renderer.getContext(),pixels=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);const sums=[0,0,0];let hash=2166136261;for(let i=0;i<pixels.length;i++){hash=Math.imul(hash^pixels[i],16777619);if(i%4<3)sums[i%4]+=pixels[i];}window.samplePixels=pixels;window.pixels={hash:hash>>>0,sums};capture=false;}};
 window.materialForm=()=>document.querySelector('[aria-label="Pigment color"]').closest('.atlas-options');window.styleForm=()=>document.querySelector('[aria-label="Show grid"]').closest('.atlas-options');window.click=(form,text)=>[...form.querySelectorAll('button')].find(b=>b.textContent===text).click();return true;})()`);
 await until(`app.galaxyScene.stats().cache.queued===0&&app.galaxyScene.stats().cache.inFlight===0&&app.galaxyScene.stats().pigment.views.length===1&&app.galaxyScene.stats().pigment.views.every(v=>v.current&&v.ready)`,'settled single view');
 const before=await evaluate(`({revision:app.galaxyScene.stats().revision,uploads:app.galaxyScene.stats().atlas.uploads,quality:app.galaxyScene.settings(),project:app.worldStore.getSnapshot()})`);
 const frame=async()=>{await until(`pixels!==null&&!capture`,'composite readback');return await evaluate(`pixels`);};
 const color=async(value)=>{await evaluate(`(()=>{pixels=null;capture=true;const input=materialForm().querySelector('[aria-label="Pick pigment color"]');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input'));return true;})()`);return frame();};
 const red=await color('#ff0000'),green=await color('#00ff00');
 assert.ok(red.sums[0]>green.sums[0]&&green.sums[1]>red.sums[1],'actual framebuffer responds to pigment color');
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.materials[0].color`),'#00ff00','pigment changes commit live');
 assert.deepEqual(await evaluate(`app.worldStore.getSnapshot().celestialGroups`),before.project.celestialGroups,'presentation edits preserve world data');
 await evaluate(`for(let i=0;i<2&&app.galaxyScene.settings().color!=='#7fa9b5';i++)app.commands.undo();true`);assert.equal(await evaluate(`app.galaxyScene.settings().color`),'#7fa9b5');
 await color('#cc9966');
 const control=async(label,value)=>{await evaluate(`(()=>{pixels=null;capture=true;const input=materialForm().querySelector('[aria-label="${label}"]');input.value='${value}';input.dispatchEvent(new Event('input'));return true;})()`);return frame();};
 assert.equal(await evaluate(`!!materialForm().querySelector('[aria-label="Watercolor interpretation"]')`),false);
 await control('Grain',0);await control('Contour strength',0);
 const smooth=await control('Quantization',0),half=await control('Quantization',.5),full=await control('Quantization',1);
 assert.equal(new Set([smooth.hash,half.hash,full.hash]).size,3,'continuous, partial and full quantization produce distinct pixels');
 const few=await control('Band count',3),many=await control('Band count',16);assert.notEqual(few.hash,many.hash,'band count changes actual tonal steps');
 await control('Wash opacity',.12);await control('Quantization',0);await control('Contour strength',1);
 await evaluate(`window.calibratedPixels=samplePixels;true`);
 // Render the original contour shader with intensity 1 using the same field image.
 await evaluate(`(async()=>{const THREE=await import('three'),{cartographicAlphaBody,watercolorAlphaBody}=await import('/libraries/galaxy/material.js');const renderer=app.mapRendering.renderer,draw=renderer.render;window.legacyCheck=true;renderer.render=(scene,camera)=>{const object=scene.children.find(o=>o.material?.uniforms?.ink&&o.material?.uniforms?.quantization);if(legacyCheck&&object){const current=object.material,legacy=current.clone();legacy.fragmentShader=current.fragmentShader.replace(watercolorAlphaBody,cartographicAlphaBody).replace('uniform int debugMode;','uniform int style,debugMode;');legacy.uniforms.map.value=current.uniforms.map.value;legacy.uniforms.style={value:1};legacy.uniforms.contour.value=1;object.material=legacy;try{draw(scene,camera);}finally{object.material=current;legacy.dispose();legacyCheck=false;}}else draw(scene,camera);};pixels=null;capture=true;app.mapRendering.invalidate();return true;})()`);
 await frame();
 assert.equal(await evaluate(`(()=>{let difference=0;for(let i=0;i<samplePixels.length;i++)difference=Math.max(difference,Math.abs(samplePixels[i]-calibratedPixels[i]));return difference;})()`),0,'contour strength 1 exactly matches the old Density contours shader at maximum intensity');
 await control('Wash opacity',1);await control('Contour strength',.4);await control('Band count',12);await control('Quantization',.6);
 await evaluate(`true`);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.materials[0].quantization`),.6);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.materials[0].color`),'#cc9966');
 assert.equal(await evaluate(`app.galaxyScene.stats().revision`),before.revision,'color/modes reuse integrated image');
 assert.equal(await evaluate(`app.galaxyScene.stats().atlas.uploads`),before.uploads,'color/modes reuse density pages');
 await evaluate(`app.commands.undo();true`);assert.equal(await evaluate(`app.galaxyScene.settings().quantization`),0);
 await evaluate(`app.commands.redo();true`);assert.equal(await evaluate(`app.galaxyScene.settings().quantization`),.6);
 console.log('PASS pigment RGB, continuous/partial/full quantization and band count, exact legacy contour-strength calibration, preview/undo and cache reuse');

 await evaluate(`(()=>{const a=app.worldStore.getSnapshot().atlas;a.entityOverrides=[{entityId:'landmark',names:{visible:true}}];app.commands.editAtlas(a);window.visibilityBefore=app.worldStore.getSnapshot();return true;})()`);
 await evaluate(`(()=>{for(const label of ['Show grid','Show object names']){const input=styleForm().querySelector('[aria-label="'+label+'"]');input.checked=false;input.dispatchEvent(new Event('change'));}return true;})()`);
 await wait(200);
 const hidden=await evaluate(`(()=>{const grid=[],names=[];drawnScene.traverse(o=>{if(o.material?.uniforms?.gridColor)grid.push(o.visible);if(o.isSprite&&o.parent?.userData.selectionId==='landmark')names.push(o.visible);});return {grid,names};})()`);
 assert.ok(hidden.grid.length>0&&hidden.grid.every(v=>!v),'actual grid hidden');assert.ok(hidden.names.length>0&&hidden.names.every(v=>!v),'ordinary name sprites hidden despite entity override');
 assert.notDeepEqual(await evaluate(`app.worldStore.getSnapshot()`),await evaluate(`visibilityBefore`));
 await evaluate(`app.commands.undo();app.commands.undo();true`);await wait(100);
 assert.equal(await evaluate(`app.atlasPresentation.resolve().visibility.grid`),true);
 await evaluate(`(()=>{for(const label of ['Show grid','Show object names']){const input=styleForm().querySelector('[aria-label="'+label+'"]');input.checked=false;input.dispatchEvent(new Event('change'));}return true;})()`);
 await evaluate(`app.commands.undo();true`);assert.equal(await evaluate(`app.atlasPresentation.resolve().visibility.names`),true);
 await evaluate(`app.commands.redo();true`);assert.equal(await evaluate(`app.atlasPresentation.resolve().visibility.names`),false);
 const saved=await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');return p.serializeProject(app.worldStore.getSnapshot());})()`);
 await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');app.commands.openProject(p.parseProject(${JSON.stringify(saved)}));return true;})()`);
 assert.equal(await evaluate(`app.galaxyScene.settings().quantization`),.6);assert.equal(await evaluate(`app.galaxyScene.settings().color`),'#cc9966');assert.equal(await evaluate(`app.atlasPresentation.resolve().visibility.grid`),false);
 // Keep target identity and comment-aware YAML path shared with the forms.
 await evaluate(`(()=>{style.changeText(${JSON.stringify('# Visibility choices\n')}+style.getState().text);return style.flush();})()`);
 assert.equal(await evaluate(`style.patch(['variants','dark','visibility','grid'],true)`),true);
 assert.match(await evaluate(`style.getState().text`),/# Visibility choices/);
 assert.equal(await evaluate(`styleForm().querySelector('[aria-label="Show grid"]').checked`),true);
 assert.deepEqual(browser.errors,[]);
 console.log('PASS real grid/name visibility, layer gate, transient preview, undo/JSON reopen and YAML/form synchronization; no browser/WebGL errors');
}finally{await browser.close();}
