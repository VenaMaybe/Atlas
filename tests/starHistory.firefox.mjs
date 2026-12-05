import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchFirefox,wait} from '../test/atlas-baseline/firefox.mjs';
const b=await launchFirefox(fileURLToPath(new URL('../',import.meta.url)));
const {call,evaluate,context}=b;
async function actions(actions){return call('input.performActions',{context,actions});}
async function click(p,button){await actions([{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',x:Math.round(p.x),y:Math.round(p.y),origin:'viewport'},{type:'pointerDown',button},{type:'pointerUp',button}]}]);}
async function key(value){await actions([{type:'key',id:'keyboard',actions:[{type:'keyDown',value:'\uE009'},{type:'keyDown',value},{type:'keyUp',value},{type:'keyUp',value:'\uE009'}]}]);await wait(100);}
try{
 await call('browsingContext.navigate',{context,url:b.origin+'/',wait:'complete'});for(let i=0;i<150;i++){if(await evaluate(`!!document.querySelector('.map-view canvas')`))break;await wait(100);}
 assert.equal(await evaluate(`document.querySelectorAll('.map-view canvas').length`),4);
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');app.workspace.load({version:1,maximized:null,areas:[{id:'map',editor:'map',states:{map:{direction:'top',projection:'orthographic'}},x:0,y:0,width:.7,height:1},{id:'add',editor:'add',states:{},x:.7,y:0,width:.3,height:1}]});return true;})()`);
 const button=await evaluate(`(()=>{const r=document.querySelector('[data-placement-type="star"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await click(button,0);
 const p=await evaluate(`(()=>{const r=document.querySelector('.map-view canvas').getBoundingClientRect();return {x:r.x+r.width*.3,y:r.y+r.height*.6};})()`);await click(p,2);await wait(100);assert.equal(await evaluate('app.worldStore.getEntities().length'),1);
 await key('z');assert.equal(await evaluate('app.worldStore.getEntities().length'),0,'Firefox Ctrl+Z undoes star');await key('y');assert.equal(await evaluate('app.worldStore.getEntities().length'),1);
 await evaluate(`(()=>{document.querySelector('.map-view canvas').addEventListener('keydown',e=>{if(e.ctrlKey&&['z','y'].includes(e.key))e.stopImmediatePropagation();});return true;})()`);
 await key('z');assert.equal(await evaluate('app.worldStore.getEntities().length'),0,'history is routed before canvas key consumers');
 await key('z');assert.match(await evaluate(`document.getElementById('workspace-status').textContent`),/Nothing to undo/);
 await key('y');assert.equal(await evaluate('app.worldStore.getEntities().length'),1);
 await evaluate(`(()=>{window.pausedKey=app.atlasDocuments.create('style');window.paused=app.atlasDocuments.get(pausedKey);paused.changeText('schemaVersion: [');paused.flush();return true;})()`);
 await key('z');assert.match(await evaluate(`document.getElementById('workspace-status').textContent`),/that action changes this document/);
 assert.equal(await evaluate(`document.querySelector('.workspace-action-error')===null`),true);assert.deepEqual(b.errors,[]);console.log('PASS Firefox '+b.version+': actual Add/star placement, Ctrl+Z/Y, capture routing, blocked/empty history handling without popups');

}finally{await b.close();}
