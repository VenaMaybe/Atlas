import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {evaluate,call}=browser;
async function until(expr){for(let i=0;i<300;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout: '+expr);}
async function begin(kind,x=.5,y=.5){
    await evaluate(`document.querySelector('[data-galaxy-add="${kind}"]').click()`);
    const p=await evaluate(`(()=>{const r=document.querySelector('.map-view canvas').getBoundingClientRect();return {x:r.x+r.width*${x},y:r.y+r.height*${y}};})()`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...p});
    await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'right',buttons:2,clickCount:1});
    await wait(80);return p;
}
async function end(p){await call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'right',buttons:0,clickCount:1});}
try{
    await call('Page.navigate',{url:browser.origin+'/'});await until(`!!document.querySelector('.map-view canvas')`);
    await evaluate(`(async()=>{window.app=await import('/scripts/map.js');window.THREE=await import('three');app.galaxyScene.configure({densityBlocks:64,maxLevel:3,steps:32,pixelBudget:20000});
        app.workspace.load({version:1,maximized:null,areas:[
            {id:'map',editor:'map',states:{map:{direction:'top',projection:'orthographic'}},x:0,y:0,width:.5,height:1},
            {id:'add',editor:'add',states:{},x:.5,y:0,width:.25,height:.5},
            {id:'props',editor:'properties',states:{},x:.5,y:.5,width:.25,height:.5},
            {id:'tree',editor:'outliner',states:{},x:.75,y:0,width:.25,height:1}
        ]});
        window.a=app.worldStore.addCelestialGroup('Ordinary group',{x:0,y:0,z:0},'galaxy',null,'custom');app.selectionState.setIds([a.id]);
        window.field=name=>document.querySelector('.properties-editor [aria-label="'+name+'"]');
        const render=app.mapRendering.renderer.render.bind(app.mapRendering.renderer);app.mapRendering.renderer.render=(scene,camera)=>{const preview=scene.getObjectByName('Density placement preview');if(preview){preview.updateWorldMatrix(true,true);const line=preview.children[0],points=line?Array.from({length:line.geometry.attributes.position.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(line.geometry.attributes.position,i).applyMatrix4(line.matrixWorld).project(camera).x):[];window.preview={visible:preview.visible,scale:preview.scale.x,width:points.length?(Math.max(...points)-Math.min(...points))*document.querySelector('.map-view canvas').clientWidth/2:0};}return render(scene,camera);};
        return true;})()`);
    assert.equal(await evaluate(`document.querySelectorAll('.add-editor .tile-shelf').length`),1,'all addable objects share one list');
    assert.equal(await evaluate(`document.querySelectorAll('[data-galaxy-add="group"]').length`),0,'the ordinary group tile is not duplicated');
    let p=await begin('gaussian');
    assert.equal(await evaluate(`document.querySelector('[data-placement-type="star"]').getAttribute('aria-pressed')`),'false');
    assert.equal(await evaluate(`app.galaxyAuthoring.pending().owner`),'','selecting a group does not enter it');
    assert.equal(await evaluate(`app.worldStore.getCelestialObjects().length`),0,'preview does not write the project');
    assert.equal(await evaluate(`preview.visible`),true);
    const initial=await evaluate(`preview.scale`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+20,y:p.y,button:'right',buttons:2});await wait(80);
    assert.ok(Math.abs(await evaluate(`preview.scale`)/initial-Math.exp(.2))<1e-6);
    const previewWidth=await evaluate('preview.width');
    await end({x:p.x+20,y:p.y});await until(`!!field('Sigma X')`);
    await evaluate(`window.cloud=app.selectionState.getIds()[0]`);
    const outlineWidth=await evaluate(`document.querySelector('.galaxy-edit-handles path.shape[data-handle="'+cloud+'"]').getBBox().width`);
    assert.ok(Math.abs(outlineWidth-previewWidth)<1,'released editing outline matches the visible placement preview');
    assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('other',cloud).shape`),'diamond');
    assert.equal(await evaluate(`app.atlasPresentation.resolveSymbol('other',cloud).sizePixels`),6);
    assert.equal(await evaluate(`app.worldStore.getCelestialGroups().length`),1,'no density wrapper was created');
    assert.equal(await evaluate(`app.worldStore.getEntity(cloud).parentGroupId`),null);
    assert.equal(await evaluate(`app.worldStore.getEntity(a.id).density??null`),null);
    assert.equal(await evaluate(`document.querySelector('[data-scene-target="'+cloud+'"]').getAttribute('aria-level')`),'1');
    assert.ok(await evaluate(`!!document.querySelector('.galaxy-edit-handles [data-handle="'+cloud+'"][data-role="parameter"]')`));
    await evaluate(`field('Sigma X').value='.3';field('Sigma X').dispatchEvent(new Event('input'));`);
    assert.equal(await evaluate(`app.galaxyAuthoring.target(cloud).value.parameters[0]`),.3);await evaluate(`app.commands.undo()`);
    const size=await evaluate(`app.worldStore.getEntity(cloud).density.fieldUnitLy`);
    await evaluate(`app.commands.enterCelestialGroup(a.id)`);
    p=await begin('ring',.7,.7);await call('Input.dispatchMouseEvent',{type:'mouseWheel',...p,deltaX:0,deltaY:120,modifiers:8});await end(p);
    assert.ok(Math.abs(await evaluate(`app.worldStore.getEntity(app.selectionState.getIds()[0]).position.y`))>0,'wheel height remains available during sizing');
    assert.equal(await evaluate(`app.worldStore.getEntity(app.selectionState.getIds()[0]).parentGroupId`),await evaluate(`a.id`));
    await evaluate(`app.commands.home()`);
    assert.equal(await evaluate(`app.worldStore.getEntity(cloud).density.fieldUnitLy`),size);
    p=await begin('disk',.2,.7);const fineInitial=await evaluate(`preview.scale`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+20,y:p.y,button:'right',buttons:2,modifiers:8});await wait(80);
    assert.ok(Math.abs(await evaluate(`preview.scale`)/fineInitial-Math.exp(.02))<1e-6);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});await end({x:p.x+20,y:p.y});
    assert.equal(await evaluate(`app.worldStore.getCelestialObjects().length`),2,'cancelled preview creates no object');
    await evaluate(`window.mask=app.galaxyAuthoring.add('mask','',app.worldStore.getEntity(cloud).position,app.worldStore.getEntity(cloud).density.fieldUnitLy*2,cloud);app.atlasDocuments.get('galaxyPart:'+mask).patch(['value','amount'],.5);app.selectionState.setIds([mask]);`);
    await until(`!!field('Operation target')`);
    assert.equal(await evaluate(`field('Operation target').value`),await evaluate(`cloud`));
    assert.equal(await evaluate(`app.worldStore.getEntity(mask).parentGroupId`),null);
    await until(`app.galaxyScene.stats().prepared&&app.galaxyScene.stats().cache?.queued===0&&app.galaxyScene.stats().cache?.inFlight===0`);
    assert.equal(await evaluate(`document.querySelector('.map-galaxy-status')?.textContent.includes('source-strength preview')??false`),false);
    await until(`(()=>{try{window.gpu=app.galaxyScene.probeChannels([app.worldStore.getEntity(cloud).position,{x:1e6,y:1e6,z:1e6}]);return true;}catch{return false;}})()`);
    assert.ok(await evaluate(`gpu[0].normalized.stellar>.3&&gpu[0].normalized.stellar<.7`),'scoped composition reaches the actual GPU atlas: '+JSON.stringify(await evaluate('gpu')));
    assert.equal(await evaluate(`gpu[1].normalized.stellar`),0);
    await evaluate(`app.atlasDocuments.get('galaxyPart:'+mask).patch(['value','amount'],.2);`);await wait(200);
    await until(`app.galaxyScene.stats().cache?.queued===0&&app.galaxyScene.stats().cache?.inFlight===0`);
    const updated=await evaluate(`({value:app.galaxyScene.probeChannels([app.worldStore.getEntity(cloud).position])[0].normalized.stellar,initial:gpu[0].normalized.stellar,amount:app.galaxyAuthoring.target(mask).value.amount})`);assert.ok(updated.value>updated.initial+.15&&updated.value<updated.initial+.4,'changing a scoped operation updates resident GPU density: '+JSON.stringify(updated));
    await evaluate(`window.saved=app.worldStore.getSnapshot();`);
    await evaluate(`(async()=>{const p=await import('/scripts/projectData.js');app.commands.openProject(p.parseProject(p.serializeProject(saved)));app.selectionState.setIds([cloud]);return true;})()`);
    assert.equal(await evaluate(`app.worldStore.getEntity(cloud).density.fieldUnitLy`),size);
    assert.equal(await evaluate(`app.worldStore.getEntity(mask).densityTarget`),await evaluate(`cloud`));
    assert.deepEqual(browser.errors,[]);
    console.log('PASS native root/group shapes, no wrappers, trusted preview/resize/Shift/cancel, Properties/Outliner, explicit scope, actual GPU composition and save/reopen');
}finally{await browser.close();}
