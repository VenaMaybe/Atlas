import assert from 'node:assert/strict';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {fileURLToPath} from 'node:url';
const b=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {evaluate,call}=b;
async function key(k,shift=false){await call('Input.dispatchKeyEvent',{type:'keyDown',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0),modifiers:2+(shift?8:0)});await call('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0),modifiers:2+(shift?8:0)});await wait(60);}
try{
 await call('Page.navigate',{url:b.origin+'/'});for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.map-view canvas')`))break;await wait(80);}
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');app.galaxyScene.configure({densityBlocks:48,maxLevel:1,steps:24,pixelBudget:50000});const g=app.worldStore.addCelestialGroup('History galaxy',{x:0,y:0,z:0},'galaxy',null,'galaxy');window.gid=g.id;app.commands.editEntity(gid,{galaxy:{...g.galaxy,fieldUnitLy:2}});window.id=app.galaxyAuthoring.add('curve',gid);app.workspace.load({version:1,maximized:null,areas:[{id:'map',editor:'map',states:{map:{direction:'top',projection:'orthographic'}},x:0,y:0,width:.6,height:1},{id:'form',editor:'galaxy',states:{},x:.6,y:0,width:.4,height:1}]});app.commands.frameSelected();window.field=name=>document.querySelector('.galaxy-editor [aria-label="'+name+'"]');})()`);await wait(150);
 await evaluate(`window.before=app.worldStore.getSnapshot();field('Density / signed source strength').focus();field('Density / signed source strength').value='2';field('Density / signed source strength').dispatchEvent(new Event('input'));true`);
 await key('z');assert.equal(await evaluate(`app.galaxyAuthoring.target(id).value.density`),1,'Ctrl+Z while a live form input is focused must undo its committed value');
 assert.equal(await evaluate(`field('Density / signed source strength').value`),'1','the still-focused form reflects undo');
 await key('z',true);assert.equal(await evaluate(`app.galaxyAuthoring.target(id).value.density`),2);assert.equal(await evaluate(`field('Density / signed source strength').value`),'2');
 await evaluate(`app.galaxyAuthoring.selectPoint(0);const c=app.galaxyAuthoring.curve(id),p=c.point(0);p.begin();p.update([-.4,.1,.2]);p.commit();c.dispose();document.querySelector('.map-view canvas').focus();true`);
 await key('z');assert.equal(await evaluate(`app.galaxyAuthoring.pointIndex`),0,'undo must keep curve point editing active');assert.deepEqual(await evaluate(`app.selectionState.getIds()`),[await evaluate('id')]);await key('y');assert.equal(await evaluate(`app.galaxyAuthoring.pointIndex`),0);

 await evaluate(`app.selectionState.setIds([gid]);app.commands.frameSelected();document.querySelector('[aria-label="Move"]').click();window.beforeMove=app.worldStore.getSnapshot();true`);await wait(120);
 const rootPoint=await evaluate(`(()=>{const r=document.querySelector('.galaxy-edit-handles .spatial-body').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...rootPoint});await call('Input.dispatchMouseEvent',{type:'mousePressed',...rootPoint,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:rootPoint.x+35,y:rootPoint.y+20,button:'left',buttons:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:rootPoint.x+35,y:rootPoint.y+20,button:'left',buttons:0,clickCount:1});await wait(80);
 assert.notDeepEqual(await evaluate(`app.worldStore.getEntity(gid).position`),{x:0,y:0,z:0},'Move with the Galaxy selected must move the whole galaxy rather than a coincident child handle');
 await evaluate(`window.afterMove=app.worldStore.getSnapshot();document.querySelector('.map-view canvas').focus();true`);
 for(let i=0;i<3;i++){await key('z');assert.deepEqual(await evaluate('app.worldStore.getSnapshot()'),await evaluate('beforeMove'));assert.equal(await evaluate(`document.querySelector('[aria-label="Move"]').getAttribute('aria-pressed')`),'true');assert.deepEqual(await evaluate('app.selectionState.getIds()'),[await evaluate('gid')]);await key('y');assert.deepEqual(await evaluate('app.worldStore.getSnapshot()'),await evaluate('afterMove'));}

 await evaluate(`app.selectionState.setIds([id]);app.galaxyAuthoring.selectPoint(0);app.commands.frameSelected();window.beforeDrag=app.worldStore.getSnapshot();true`);await wait(100);
 const point=await evaluate(`(()=>{const r=document.querySelector('.galaxy-edit-handles [data-role="point"][data-part="body"][data-index="0"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1,modifiers:2});await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+25,y:point.y+12,button:'left',buttons:1,modifiers:2});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+25,y:point.y+12,button:'left',buttons:0,clickCount:1,modifiers:2});await wait(80);
 await evaluate(`window.afterDrag=app.worldStore.getSnapshot();document.querySelector('.map-view canvas').focus();true`);assert.notDeepEqual(await evaluate('afterDrag'),await evaluate('beforeDrag'));
 for(let i=0;i<3;i++){await key('z');assert.deepEqual(await evaluate('app.worldStore.getSnapshot()'),await evaluate('beforeDrag'));assert.equal(await evaluate('app.galaxyAuthoring.pointIndex'),0);await key('z',true);assert.deepEqual(await evaluate('app.worldStore.getSnapshot()'),await evaluate('afterDrag'));assert.equal(await evaluate('app.galaxyAuthoring.pointIndex'),0);}
 await call('Runtime.evaluate',{expression:`window.peer=window.open(location.origin+'/?mapSession='+encodeURIComponent(app.liveSession.id),'galaxy-history-peer');`,userGesture:true});
 for(let i=0;i<150;i++){if(await evaluate(`!!window.peer&&!peer.closed&&!!peer.document.querySelector('.map-view canvas')`))break;await wait(100);}
 await evaluate(`(async()=>{window.peerApp=await peer.eval('import("/scripts/map.js")');})()`);await wait(100);
 assert.deepEqual(await evaluate('peerApp.selectionState.getIds()'),[await evaluate('id')],'linked windows retain child reference selection');
 await evaluate(`peerApp.galaxyAuthoring.selectPoint(0);true`);
 await evaluate(`(()=>{const c=app.galaxyAuthoring.curve(id),p=c.point(0);p.begin();p.update([-.55,.2,.1]);p.commit();c.dispose();return true;})()`);await wait(200);
 assert.equal(await evaluate('peerApp.galaxyAuthoring.pointIndex'),0,'incoming commits preserve the selected curve handle');
 await evaluate(`app.commands.undo();true`);await wait(200);assert.deepEqual(await evaluate('peerApp.worldStore.getSnapshot()'),await evaluate('app.worldStore.getSnapshot()'));assert.deepEqual(await evaluate('peerApp.selectionState.getIds()'),[await evaluate('id')]);assert.equal(await evaluate('peerApp.galaxyAuthoring.pointIndex'),0);
 await evaluate(`peerApp.commands.redo();true`);await wait(200);assert.deepEqual(await evaluate('peerApp.worldStore.getSnapshot()'),await evaluate('app.worldStore.getSnapshot()'));assert.deepEqual(await evaluate('app.selectionState.getIds()'),[await evaluate('id')]);await evaluate(`peer.close();true`);
 assert.deepEqual(b.errors,[]);console.log('PASS focused forms, point/controller gestures, whole-galaxy movement, repeated keyboard undo/redo, and linked-window history/selection');
}finally{await b.close();}
