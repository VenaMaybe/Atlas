import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const b=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {evaluate,call}=b;
async function key(k,shift=false){await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17,modifiers:2});if(shift)await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Shift',code:'ShiftLeft',windowsVirtualKeyCode:16,modifiers:10});await call('Input.dispatchKeyEvent',{type:'keyDown',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0),modifiers:shift?10:2});await call('Input.dispatchKeyEvent',{type:'keyUp',key:k,code:'Key'+k.toUpperCase(),windowsVirtualKeyCode:k.toUpperCase().charCodeAt(0),modifiers:shift?10:2});if(shift)await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Shift',code:'ShiftLeft',windowsVirtualKeyCode:16,modifiers:2});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17});await wait(100);}
try{
 await call('Page.navigate',{url:b.origin+'/'});for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.map-view canvas')`))break;await wait(80);}
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');app.workspace.load({version:1,maximized:null,areas:[{id:'map',editor:'map',states:{map:{direction:'top',projection:'orthographic'}},x:0,y:0,width:.7,height:1},{id:'add',editor:'add',states:{},x:.7,y:0,width:.3,height:1}]});})()`);
 await evaluate(`document.querySelector('[data-placement-type="star"]').click();true`);
 const p=await evaluate(`(()=>{const r=document.querySelector('.map-view canvas').getBoundingClientRect();return {x:r.x+r.width*.3,y:r.y+r.height*.6};})()`);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...p});await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'right',buttons:2,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'right',buttons:0,clickCount:1});await wait(150);
 assert.equal(await evaluate('app.worldStore.getEntities().length'),1,'trusted right-click places a star');
 await key('z');
 assert.equal(await evaluate('app.worldStore.getEntities().length'),0,'Ctrl+Z undoes the placed star');await key('y');assert.equal(await evaluate('app.worldStore.getEntities().length'),1);
 await evaluate(`window.styleKey=app.atlasDocuments.create('style');window.paused=app.atlasDocuments.get(styleKey);paused.changeText('schemaVersion: [');paused.flush();true`);
 await evaluate(`document.querySelector('[data-placement-type="star"]').click();true`);
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'right',buttons:2,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'right',buttons:0,clickCount:1});await wait(80);
 assert.equal(await evaluate('app.worldStore.getEntities().length'),2);await key('z');assert.equal(await evaluate('app.worldStore.getEntities().length'),1,'an unrelated paused style draft must not block undoing star placement');assert.equal(await evaluate('paused.getState().text'),'schemaVersion: [');await key('y');assert.equal(await evaluate('app.worldStore.getEntities().length'),2);await key('z');await key('z');assert.equal(await evaluate('app.worldStore.getEntities().length'),1);assert.equal(await evaluate('paused.getState().text'),'schemaVersion: [');assert.match(await evaluate(`document.getElementById('workspace-status').textContent`),/that action changes this document/);
 assert.deepEqual(b.errors,[]);console.log('PASS Add star / actual Control+Z and Control+Y with unrelated invalid YAML preserved and overlapping history protected');
}finally{await b.close();}
