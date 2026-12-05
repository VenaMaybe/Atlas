// Two actual Ace views and a form for every atlas document kind; no persistent artifacts.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 const {call,evaluate}=browser;
 const until=async(expr)=>{for(let i=0;i<150;i++){if(await evaluate(expr))return;await wait(100);}throw Error('Timeout '+expr);};
 await call('Page.navigate',{url:browser.origin+'/'});await until(`document.querySelectorAll('.map-view canvas').length===4`);
 await evaluate(`(async()=>{window.app=await import('/scripts/map.js');window.sources=await import('/libraries/atlas/documents.js');app.commands.setPlacementType('star');app.commands.placeEntity({x:0,y:0,z:0});window.entityId=app.selectionState.getIds()[0];window.editors=()=>[...document.querySelectorAll('[data-yaml-element="yaml-input"]')].map(el=>ace.edit(el));return true;})()`);
 for(const [kind,editor,label,path,yamlValue,formValue]of [
  ['style','atlasStyle','Palette background',['variants','dark','palette','background'],'#123456','#abcdef'],
  ['material','material','Pigment',['pigment'],.3,.7],
  ['entity','objectPresentation','Bayer designation',['metadata','bayer'],'α Test','β Test']
 ]){
  await evaluate(`(()=>{window.key=${kind==='entity'?'"entity:"+entityId':`app.atlasDocuments.create(${JSON.stringify(kind)})`};window.doc=app.atlasDocuments.get(key);app.workspace.load({version:1,maximized:null,areas:[{id:'a',editor:'yaml',states:{yaml:{target:key,followSelection:false}},x:0,y:0,width:.5,height:.5},{id:'b',editor:'yaml',states:{yaml:{target:key,followSelection:false}},x:0,y:.5,width:.5,height:.5},{id:'form',editor:${JSON.stringify(editor)},states:{${editor}:{target:key}},x:.5,y:0,width:.5,height:1}]});window.form=()=>document.querySelector('.atlas-options');return true;})()`);
  await until(`editors().length===2&&!!form().querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']')`);
  const field=`form().querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']')`;
  await evaluate(`(()=>{const text=doc.getState().text,before=sources.parseSource(text),after=structuredClone(before);let node=after;const path=${JSON.stringify(path)};for(const key of path.slice(0,-1))node=node[key]??={};node[path.at(-1)]=${JSON.stringify(yamlValue)};editors()[0].setValue('# Keep live comments'+String.fromCharCode(10)+sources.patchSource(text,before,after),-1);return true;})()`);
  await until(`!doc.getState().dirty&&${field}.value===${JSON.stringify(String(yamlValue))}`);
  assert.equal(await evaluate(`editors().every(e=>e.getValue()===doc.getState().text&&!e.getReadOnly())`),true,kind+' YAML is shared and writable');
  assert.equal(await evaluate(`[...form().querySelectorAll('button')].some(b=>['Apply','Cancel','Apply YAML draft'].includes(b.textContent))`),false,'no staged form workflow');
  await evaluate(`window.before=app.worldStore.getSnapshot();(()=>{const input=${field};input.focus();input.value=${JSON.stringify(kind==='style'?'#fedcba':kind==='material'?'.5':'Intermediate')};input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));input.value=${JSON.stringify(String(formValue))};input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));return true;})()`);
  assert.equal(await evaluate(`doc.getState().dirty||doc.getState().preview`),false,kind+' setting is committed immediately');
  assert.equal(await evaluate(`editors().every(e=>e.getValue()===doc.getState().text&&e.getValue().includes(${JSON.stringify(String(formValue))})&&!e.getReadOnly())`),true);
  assert.match(await evaluate(`doc.getState().text`),/# Keep live comments/);
  await evaluate(`app.commands.undo();true`);assert.deepEqual(await evaluate(`app.worldStore.getSnapshot()`),await evaluate(`before`));
  assert.equal(await evaluate(`${field}.value`),String(yamlValue));
  await evaluate(`app.commands.redo();window.goodText=doc.getState().text;editors()[0].setValue('schemaVersion: [',-1);true`);
  await until(`doc.getState().diagnostics.length>0`);
  assert.equal(await evaluate(`editors()[1].getValue()`),'schemaVersion: [');assert.equal(await evaluate(`${field}.disabled`),true);
  await evaluate(`editors()[1].setValue(goodText,-1);true`);await until(`!doc.getState().dirty&&!${field}.disabled`);
  assert.equal(await evaluate(`${field}.value`),String(formValue));
  console.log('PASS '+kind+': Ace → form, form → both writable Ace views, immediate persistence, undo/redo, comments and invalid-draft recovery without Apply');
 }
 assert.deepEqual(browser.errors,[]);
}finally{await browser.close();}
