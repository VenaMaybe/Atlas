import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
const {call,evaluate}=browser;
try{
 await call('Page.navigate',{url:browser.origin+'/libraries/interaction/demo/'});await wait(900);
 const state=()=>evaluate(`import('/libraries/interaction/demo/demo.js').then(m=>m.inspect())`);
 const select=async(kind,view='top')=>evaluate(`(()=>{for(const [id,value]of [['kind',${JSON.stringify(kind)}],['view',${JSON.stringify(view)}]]){const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change'));}})()`);
 const drag=async(id,dx=30,dy=-10,cancel=false,modifiers=0)=>{
  const p=await evaluate(`(()=>{const e=document.querySelector('[data-handle="${id}"]');if(!e)throw Error('Missing ${id}');const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await wait(60);await call('Input.dispatchMouseEvent',{type:'mouseMoved',...p});await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',buttons:1,clickCount:1,modifiers});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+dx,y:p.y+dy,button:'left',buttons:1,modifiers});
  if(cancel){await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});}
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x+dx,y:p.y+dy,button:'left',buttons:0,clickCount:1,modifiers});
 };
 assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#kind optgroup'),e=>e.label)`),['Fundamental controllers','Shape presets','Parameter examples']);
 await select('spiral');await drag('shape:parameter:0',0,100);assert.equal((await state()).model.shapes.spiral.parameters[0],1,'spiral arm rail clamps at one');
 await evaluate(`document.getElementById('undo').click()`);assert.equal((await state()).model.shapes.spiral.parameters[0],3,'spiral arm undo');
 for(const kind of ['ellipsoid','bar','void','disk','spiral','group','operator','brush','weights']){
  await select(kind);const before=await state();const id=kind==='group'?'shape:center':kind==='weights'?'shape:weight:stellar':kind==='operator'||kind==='brush'?'shape:amount':'shape:parameter:0';
  await drag(id);const after=await state();assert.equal(after.undo,before.undo+1,kind+' commits '+await evaluate(`document.getElementById('status').textContent`));assert.notDeepEqual(after.model.shapes[kind],before.model.shapes[kind],kind+' changes');
  await evaluate(`document.getElementById('undo').click()`);assert.deepEqual((await state()).model,before.model,kind+' undo');
  await evaluate(`document.getElementById('redo').click()`);assert.deepEqual((await state()).model,after.model,kind+' redo');
  await drag(id,20,-10,true);assert.deepEqual((await state()).model,after.model,kind+' cancel');
  for(const view of ['front','right','free']){await select(kind,view);assert.ok(await evaluate(`document.querySelectorAll('#viewport [data-handle]').length>0`));}
 }
 assert.equal(await evaluate(`!!document.querySelector('#kind option[value="atlas-curve"]')`),false,'one curve interaction model');
 await select('ring');await drag('ring:width');assert.ok((await state()).model.ring.width>.8);
 await select('curve');const before=await state();await drag('density:1');assert.ok((await state()).model.curve[1].channels.density>before.model.curve[1].channels.density);
 await select('disk','free');await evaluate(`document.getElementById('transform').click()`);const center=(await state()).model.shapes.disk.center;await drag('shape:center');assert.notDeepEqual((await state()).model.shapes.disk.center,center);
 // Ring dimensions follow their guides, including end-on fallbacks and transforms.
 for(const view of ['top','front','right','free']){
  await evaluate(`document.getElementById('reset').click()`);await select('ring',view);
  await evaluate(`(()=>{const e=document.getElementById('transform');e.checked=true;e.dispatchEvent(new Event('change'));})()`);
  for(const key of ['width','thickness']){
   if(await evaluate(`document.querySelector('[data-handle="ring:${key}"]').getAttribute('aria-disabled')==='true'`)){
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-handle="ring:${key}"]')).pointerEvents`),'none','collapsed dimension does not steal center/rim dragging');continue;
   }
   const delta=await evaluate(`(()=>{const e=document.querySelector('[data-handle="ring:${key}"]'),d=e.previousElementSibling.getAttribute('d').match(/-?[0-9.]+/g).map(Number),x=d[2]-d[0],y=d[3]-d[1],n=Math.hypot(x,y);return {x:x/n*24,y:y/n*24};})()`);
   const before=await state();await drag('ring:'+key,delta.x,delta.y);const after=await state();
   assert.ok(after.model.ring[key]>before.model.ring[key],view+' '+key+' follows guide');
   const expected={...before.model.ring,[key]:after.model.ring[key]};assert.deepEqual(after.model.ring,expected,'dimension leaves other parameters unchanged');assert.deepEqual(after.camera,before.camera);
   await evaluate(`document.getElementById('undo').click()`);assert.deepEqual((await state()).model.ring,before.model.ring);
   await drag('ring:'+key,delta.x,delta.y,false,8);const fine=await state();assert.ok(Math.abs((fine.model.ring[key]-before.model.ring[key])/(after.model.ring[key]-before.model.ring[key])-.1)<1e-6,'dimension Shift precision');
   await drag('ring:'+key,delta.x,delta.y,true);assert.deepEqual((await state()).model.ring,fine.model.ring,'dimension cancellation');
  }
  const before=await state();await drag('ring:strength',0,52);const after=await state();assert.ok(after.model.ring.strength<0,'signed density channel');
  assert.deepEqual(after.model.ring,{...before.model.ring,strength:after.model.ring.strength});assert.deepEqual(after.camera,before.camera);
  await evaluate(`document.getElementById('undo').click()`);assert.deepEqual((await state()).model.ring,before.model.ring);
 }
 // Every demo parameter advertises exactly the guide used by its drag adapter.
 await evaluate(`(()=>{const e=document.getElementById('transform');e.checked=false;e.dispatchEvent(new Event('change'));})()`);
 for(const kind of ['point','ring','curve','ellipsoid','bar','void','disk','spiral','operator','brush','weights']){
  await evaluate(`document.getElementById('reset').click()`);await select(kind,'free');
  const handles=await evaluate(`Array.from(document.querySelectorAll('#viewport [data-axis-x]'),e=>({id:e.getAttribute('data-handle'),x:Number(e.getAttribute('data-axis-x')),y:Number(e.getAttribute('data-axis-y'))}))`);
  assert.ok(handles.length,kind+' exposes parameter guides');
  for(const h of handles){
   const before=await state();await drag(h.id,-h.y*12,h.x*12);assert.deepEqual((await state()).model,before.model,h.id+' ignores perpendicular movement');
   await drag(h.id,h.x*12,h.y*12);assert.notDeepEqual((await state()).model,before.model,h.id+' follows displayed guide');
   await evaluate(`document.getElementById('undo').click()`);assert.deepEqual((await state()).model,before.model,h.id+' undo');
  }
 }
 assert.deepEqual(browser.errors,[]);console.log('Galaxy controller gallery: profile, group, operation, paint, weight, ring and atlas curve gestures; undo/redo/cancel; lenses and transformed movement passed.');
}finally{await browser.close();}
