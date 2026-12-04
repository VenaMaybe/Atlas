// Real workspace and GPU regression, with disposable profile and no saved screenshots.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {evaluate,call}=browser;
 const until=async(expr)=>{for(let i=0;i<200;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout '+expr);};
 await call('Page.navigate',{url:browser.origin+'/'});
 await until(`document.querySelectorAll('.map-view canvas').length===4`);
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');app.commands.setPlacementType('star');app.commands.placeEntity({x:0,y:0,z:0});window.worldBefore=app.worldStore.getSnapshot();window.key=app.atlasDocuments.create('style');window.doc=app.atlasDocuments.get(key);doc.changeText('# Keep symbol comments'+String.fromCharCode(10)+''+doc.getState().text);doc.flush();app.workspace.load({version:1,maximized:null,areas:[{id:'map',editor:'map',states:{},x:0,y:0,width:.5,height:1},{id:'style',editor:'atlasStyle',states:{atlasStyle:{target:key}},x:.5,y:0,width:.5,height:1}]});window.form=()=>document.querySelector('.atlas-options');window.click=text=>[...form().querySelectorAll('button')].find(b=>b.textContent===text).click();window.input=(label,value)=>{const el=form().querySelector('[aria-label="'+label+'"]');el.value=String(value);el.dispatchEvent(new Event('input'));};return true;})()`);
 await until(`!!document.querySelector('[aria-label="Symbol customization"]')`);
 await evaluate(`(()=>{const render=app.mapRendering.render;app.mapRendering.render=(view,scene,animated)=>{window.drawnScene=scene;return render(view,scene,animated);};return true;})()`);
 await evaluate(`(()=>{const category=form().querySelector('[aria-label="Symbol category"]');category.value='star';category.dispatchEvent(new Event('change'));const mode=form().querySelector('[aria-label="Symbol customization"]');mode.value='custom';mode.dispatchEvent(new Event('change'));input('Symbol Shape','star');input('Symbol Screen diameter (px)',32);input('Symbol Halo width (px)',3);return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('star').shape`),'star');
 await until(`(()=>{let found=false;window.drawnScene?.traverse(o=>{if(o.userData.role==='atlas-symbol'&&o.visible&&o.material.uniforms.diameter.value===32)found=true;});return found;})()`);
 assert.equal(await evaluate(`app.worldStore.getSnapshot().atlas.styles[0].variants.dark.symbols.star.shape`),'star','settings publish immediately');
 await evaluate(`for(let i=0;i<4;i++)app.commands.undo();true`);assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('star')`),null);
 await evaluate(`(()=>{const mode=form().querySelector('[aria-label="Symbol customization"]');mode.value='custom';mode.dispatchEvent(new Event('change'));input('Symbol Shape','ring');input('Symbol Sizing','world');input('Symbol World diameter',2);input('Symbol Outline width (px)',2);input('Symbol Halo width (px)',3);input('Symbol Orientation','xz');input('Symbol Rotation (degrees)',35);return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('star').worldDiameter`),2);
 assert.match(await evaluate(`doc.getState().text`),/# Keep symbol comments/);
 assert.deepEqual(await evaluate(`app.worldStore.getSnapshot().celestialObjects`),await evaluate(`worldBefore.celestialObjects`));
 await evaluate(`app.commands.undo();true`);assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('star').rotation`),0);await evaluate(`app.commands.redo();true`);
 const saved=await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');return p.serializeProject(app.worldStore.getSnapshot());})()`);
 await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');app.commands.openProject(p.parseProject(${JSON.stringify(saved)}));return true;})()`);
 assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('star').rotation`),35);
 console.log('PASS symbol live form edits, comment preservation, undo/redo and save/open; world records unchanged');
 await evaluate(`app.atlasDocuments.activate('style:builtin:compatibility');true`);await wait(250);
 const gpu=await evaluate(`(async()=>{
  const THREE=await import('three'),{createAtlasSymbolVisual}=await import('/scripts/atlasSymbolVisual.js'),{defaultSymbol,symbolShapes}=await import('/libraries/atlas/symbols.js');
  const renderer=new THREE.WebGLRenderer({antialias:false}),scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-64,64,64,-64,.1,100);camera.position.z=10;camera.lookAt(0,0,0);renderer.setSize(128,128);renderer.domElement.style.cssText='width:128px;height:128px';document.body.append(renderer.domElement);scene.background=new THREE.Color('#000000');
  const visual=createAtlasSymbolVisual(),second=createAtlasSymbolVisual();scene.add(visual.mesh);let materialsDisposed=0,geometryDisposed=0;visual.mesh.material.addEventListener('dispose',()=>materialsDisposed++);visual.mesh.geometry.addEventListener('dispose',()=>geometryDisposed++);
  const style={...defaultSymbol('dark'),color:'#ff0000',outlineColor:'#00ff00',haloColor:'#0000ff',sizePixels:32,outlinePixels:2,haloPixels:3};
  const draw=(patch={},dpr=1)=>{renderer.setPixelRatio(dpr);visual.prepare({camera,renderer},{...style,...patch});renderer.render(scene,camera);const gl=renderer.getContext(),pixels=new Uint8Array(128*128*dpr*dpr*4);gl.readPixels(0,0,128*dpr,128*dpr,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let count=0,hash=2166136261,min=100000,max=-1;for(let i=0;i<pixels.length;i+=4){hash=Math.imul(hash^pixels[i]^pixels[i+1]^pixels[i+2],16777619);if(pixels[i]+pixels[i+1]+pixels[i+2]>30){count++;const x=i/4%(128*dpr);min=Math.min(min,x);max=Math.max(max,x);}}return {hash:hash>>>0,count,width:(max-min+1)/dpr,radius:visual.getRadiusPixels(),center:Array.from(pixels.slice(((64*dpr)*(128*dpr)+64*dpr)*4,((64*dpr)*(128*dpr)+64*dpr)*4+3))};};
  try{
   const shapes=Object.fromEntries(symbolShapes.map(shape=>[shape,draw({shape,aspect:shape==='ellipse'?1.5:1})]));const dpr2=draw({},2),screen1=draw();camera.zoom=2;camera.updateProjectionMatrix();const screen2=draw(),world2=draw({sizing:'world',worldDiameter:32});camera.zoom=1;camera.updateProjectionMatrix();const world1=draw({sizing:'world',worldDiameter:32});
   const perspective=new THREE.PerspectiveCamera(50,1,.1,100);perspective.position.z=10;perspective.updateMatrixWorld();visual.prepare({camera:perspective,renderer},style);renderer.render(scene,perspective);const perspectiveRadius=visual.getRadiusPixels();
   const orientation=draw({orientation:'xz'});visual.dispose();const stillShared=geometryDisposed===0;second.dispose();
   return {shapes,dpr2,screen1,screen2,world1,world2,perspectiveRadius,orientation,stillShared,materialsDisposed,geometryDisposed};
  }finally{visual.dispose();second.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();}
 })()`);
 assert.equal(new Set(Object.values(gpu.shapes).map(v=>v.hash)).size,9,'all nine symbols render distinct pixels');
 assert.ok(gpu.shapes.circle.center[0]>200,'circle center has ink');assert.ok(gpu.shapes.ring.center.every(v=>v===0),'ring has a transparent center');
 assert.ok(Math.abs(gpu.screen1.width-gpu.dpr2.width)<=1,'DPR preserves CSS dimensions');assert.equal(gpu.screen1.width,gpu.screen2.width,'screen marker unchanged at different zoom');
 assert.ok(gpu.world2.width>gpu.world1.width+20,'world-sized marker grows with zoom');assert.equal(gpu.perspectiveRadius,21);
 assert.ok(gpu.orientation.count<gpu.screen1.count,'world plane orientation is applied');assert.equal(gpu.stillShared,true);assert.equal(gpu.materialsDisposed,1);assert.equal(gpu.geometryDisposed,1);
 assert.deepEqual(browser.errors,[]);
 console.log('PASS GPU shapes, ring hole, ink, DPR, screen/world sizing, perspective, orientation and shared-resource disposal; no browser errors');
}finally{await browser.close();}
