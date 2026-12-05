import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSource,patchSource,mergeValues,formatSource} from '../libraries/atlas/documents.js';
import {createAtlasDocuments} from '../scripts/atlasDocuments.js';
import {createWorldStore} from '../scripts/worldStore.js';
import {createHistory} from '../scripts/history.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {createYAMLDocument} from '../scripts/yamlDocument.js';
import {parseProject,serializeProject} from '../scripts/projectData.js';
import {validateAtlas,compileAtlas} from '../libraries/atlas/styles.js';

function setup(){
 const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
 let preview=null;
 const commands={requireIdle(){},cancelPendingPlacement(){},undo:history.undo,redo:history.redo,
  editAtlas(atlas){history.execute('edit atlas style',()=>store.updateAtlas(atlas),undefined,'atlas');}};
 const scene=createYAMLDocument({store,selection,history,commands});
 const docs=createAtlasDocuments({store,history,commands,atlasPresentation:{preview(value){preview=value;}}});
 return {store,history,scene,commands,docs,get preview(){return preview;},close(){docs.dispose();scene.dispose();}};
}

test('reference art direction creates an editable pair in one undo step, preserving old assets and world data',()=>{
 const s=setup();try{
  const old=s.docs.create('style');s.docs.get(old).patch(['variants','light','palette','grid'],'#123456');
  const before=s.store.getSnapshot(),target=s.docs.createReferencePreset(),after=s.store.getSnapshot();
  assert.equal(after.atlas.styles.length,before.atlas.styles.length+1);
  assert.equal(after.atlas.materials.length,(before.atlas.materials?.length??0)+1);
  assert.deepEqual(after.atlas.styles[0],before.atlas.styles[0]);
  assert.deepEqual(after.celestialObjects,before.celestialObjects);
  assert.deepEqual(after.celestialGroups,before.celestialGroups);
  assert.equal(s.docs.get(target).getState().readOnly,false);
  for(const variant of ['light','dark']){
   const c=compileAtlas(after.atlas,variant);
   assert.equal(c.resolveSymbol('star').shape,'circle');
   assert.equal(c.resolveSymbol('star').sizing,'luminosity');
   assert.equal(c.resolveSymbol('star').missing,'screen');
   assert.equal(c.resolveSymbol('celestialGroup').shape,'ring');
   assert.equal(c.typography.sizePixels,10);
   assert.match(c.palette.nameBackground,/00$/);
  }
  s.commands.undo();assert.deepEqual(s.store.getSnapshot(),before);
  s.commands.redo();assert.deepEqual(s.store.getSnapshot(),after);
  assert.deepEqual(parseProject(serializeProject(after)).atlas,after.atlas);
  s.docs.get(target).patch(['variants','light','typography','sizePixels'],13);
  assert.equal(compileAtlas(s.store.getSnapshot().atlas,'light').typography.sizePixels,13);
 }finally{s.close();}
});
test('AST patches keep authored comments, scalar quotes, unrelated lists; merge conflicts identify their path',()=>{
 const source='# Atlas\nname: "Night" # keep this\nvariants:\n  dark:\n    palette:\n      background: "#123456"\nlist: [a, b] # also keep\n';
 const value=parseSource(source),next=structuredClone(value);next.name='Day';next.variants.dark.palette.grid='#234567';
 const patched=patchSource(source,value,next);assert.match(patched,/name: "Day" # keep this/);assert.match(patched,/# Atlas/);assert.match(patched,/\[ a, b \] # also keep/);assert.match(formatSource(patched),/# keep this/);
 assert.deepEqual(mergeValues({a:1,b:2},{a:3,b:2},{a:1,b:4}),{a:3,b:4});
 assert.throws(()=>mergeValues({a:{b:1}},{a:{b:2}},{}),/\$\.a/);
 assert.throws(()=>parseSource('a: 1\na: 2'),/unique/);assert.throws(()=>parseSource('a: ['),/line/);
});
test('shared style drafts, form patches, comments and JSON all undo in the same history',()=>{
 const s=setup();try{
  const key=s.docs.create('style'),doc=s.docs.get(key);assert.equal(doc,s.docs.get(key));
  doc.changeText('# My ink\n'+doc.getState().text.replace('New atlas style','"Deep sky" # name comment'));assert.equal(doc.flush(),true);
  assert.equal(doc.patch(['variants','dark','palette','background'],'#123456'),true);
  assert.match(doc.getState().text,/# My ink/);assert.match(doc.getState().text,/# name comment/);
  const after=s.store.getSnapshot();assert.match(after.atlas.sources[key],/# My ink/);assert.deepEqual(parseProject(serializeProject(after)),after);
  s.history.undo();assert.equal(s.store.getSnapshot().atlas.styles[0].variants.dark,undefined);assert.match(doc.getState().text,/# name comment/);
  s.history.redo();assert.equal(s.store.getSnapshot().atlas.styles[0].variants.dark.palette.background,'#123456');
  const ordered=doc.getState().text;const lines=ordered.split('\n');const index=lines.findIndex(l=>l.startsWith('schemaVersion:'));const [schema]=lines.splice(index,1);doc.changeText(lines.join('\n')+'\n'+schema+' # schema last\n');assert.equal(doc.flush(),true);assert.match(doc.getState().text,/# schema last/);assert.match(doc.getState().text,/# name comment/);
 }finally{s.close();}
});
test('invalid drafts protect only overlapping targets; invalid Scene still protects scene mutations',()=>{
 const s=setup();try{
  const key=s.docs.create('style'),doc=s.docs.get(key);doc.changeText('schemaVersion: [');assert.equal(doc.flush(),false);assert.ok(doc.getState().diagnostics.length);
  s.history.execute('place',()=>s.store.addCelestialObject('Star','star',{x:1,y:2,z:3},'galaxy',null));
  const material=s.docs.create('material');assert.ok(material.startsWith('material:'));
  const a=s.store.getSnapshot().atlas;a.styles[0].name='Overwritten';assert.throws(()=>s.commands.editAtlas(a),/Finish the draft/);assert.equal(doc.getState().dirty,true);
  s.history.undo();assert.equal(s.store.getSnapshot().atlas.materials?.length??0,0);s.history.undo();assert.equal(s.store.getEntities().length,0);assert.equal(doc.getState().text,'schemaVersion: [');s.history.redo();assert.equal(s.store.getEntities().length,1);s.history.undo();assert.throws(()=>s.history.undo(),/draft for/);assert.throws(()=>doc.patch(['name'],'Form overwrite'),/draft/);
  doc.reload();const draft=s.scene.exportDraft();draft.text='Locations: [';draft.dirty=true;s.scene.restoreDraft(draft);
  assert.throws(()=>s.history.execute('place',()=>s.store.addCelestialObject('Blocked','star',{x:0,y:0,z:0},'galaxy',null)),/incomplete YAML/);
  const atlas=s.store.getSnapshot().atlas;atlas.styles[0].name='Separate style';s.commands.editAtlas(atlas);assert.equal(s.scene.exportDraft().text,'Locations: [');
  s.scene.undo();assert.equal(s.scene.hasDraft(),false);
 }finally{s.close();}
});
test('preview is transient, validates before display, cancels exactly and commits once',()=>{
 const s=setup();try{
  const key=s.docs.create('material'),doc=s.docs.get(key),before=s.store.getSnapshot(),history=s.history.exportState();
  doc.preview('form',['pigment'],.3);assert.equal(s.preview.materials[0].pigment,.3);assert.deepEqual(s.store.getSnapshot(),before);assert.deepEqual(s.history.exportState(),history);
  assert.throws(()=>doc.preview('other',['grain'],.1),/draft/);assert.throws(()=>doc.preview('form',['grain'],3),/0–1/);
  doc.cancelOwnedPreview('form');assert.equal(s.preview,null);assert.deepEqual(s.store.getSnapshot(),before);
  doc.preview('form',['pigment'],.4);doc.preview('form',['grain'],.6);assert.equal(doc.commitPreview('form'),true);
  assert.equal(s.store.getSnapshot().atlas.materials[0].grain,.6);s.history.undo();assert.deepEqual(s.store.getSnapshot(),before);
 }finally{s.close();}
});
test('stale and deleted targets retain drafts, never overwrite newer state, and survive project switching',()=>{
 const s=setup();try{
  const key=s.docs.create('style'),doc=s.docs.get(key);doc.changeText(doc.getState().text.replace('New atlas style','My draft'));
  const atlas=s.store.getSnapshot().atlas;atlas.styles[0].name='Remote';s.store.updateAtlas(atlas);
  assert.equal(doc.flush(),false);assert.match(doc.getState().status,/Conflict.*name/);assert.equal(s.store.getSnapshot().atlas.styles[0].name,'Remote');
  const saved=s.docs.exportDrafts();const second=setup();try{second.store.replaceProject(s.store.getSnapshot());second.docs.restoreDrafts(saved);assert.equal(second.docs.get(key).getState().text,doc.getState().text);assert.equal(second.docs.get(key).flush(),false);}finally{second.close();}
  const p=s.store.getSnapshot();p.atlas.activeStyleId='builtin:compatibility';p.atlas.styles=[];s.store.restoreSnapshot(p);
  assert.equal(doc.flush(),false);assert.match(doc.getState().status,/deleted/);assert.equal(doc.getState().dirty,true);
  s.store.replaceProject(p);assert.equal(s.docs.recovery().length,1);assert.equal(doc.getState().missing,true);assert.equal(doc.getState().dirty,false);
  s.docs.recover(0);assert.equal(doc.getState().dirty,true);
 }finally{s.close();}
});
test('builtins are immutable; asset references, limits and object presentation validate',()=>{
 const s=setup();try{
  assert.throws(()=>s.docs.get('style:builtin:atlas').changeText('bad'),/Duplicate/);
  const key=s.docs.create('style','style:builtin:atlas',true),id=key.slice(6);const another=s.docs.create('style');
  s.docs.remove(key);assert.equal(s.docs.get(another).getState().value.extends,null);s.history.undo();s.docs.activate(key);s.docs.remove(key);assert.equal(s.store.getSnapshot().atlas.activeStyleId,'builtin:compatibility');s.history.undo();
  const object=s.store.addCelestialObject('Name','star',{x:0,y:0,z:0},'galaxy',null);
  const doc=s.docs.get('entity:'+object.id);assert.equal(doc.patch(['names','visible'],false),true);assert.equal(s.store.getSnapshot().atlas.entityOverrides[0].names.visible,false);
  const atlas=s.store.getSnapshot().atlas;atlas.activeMaterialId='nope';assert.throws(()=>validateAtlas(atlas),/material/);
  assert.ok(id&&another);
 }finally{s.close();}
});
test('nonoverlapping stale values merge while concurrent authored comments require review; imports keep source and remap identity',()=>{
 const s=setup();try{
  const key=s.docs.create('style'),doc=s.docs.get(key),text=doc.getState().text,base=parseSource(text);
  const local={...base,name:'Local name'};doc.changeText(patchSource(text,base,local));
  const remote={...base,variants:{dark:{palette:{grid:'#123456'}}}},atlas=s.store.getSnapshot().atlas;
  atlas.styles[0].variants=remote.variants;atlas.sources={[key]:patchSource(text,base,remote)};s.store.updateAtlas(atlas);
  assert.equal(doc.flush(),true);assert.equal(s.store.getSnapshot().atlas.styles[0].name,'Local name');assert.equal(s.store.getSnapshot().atlas.styles[0].variants.dark.palette.grid,'#123456');
  const next=doc.getState().text;doc.changeText('# Local comment\n'+next);
  const a=s.store.getSnapshot().atlas;a.sources[key]='# Remote comment\n'+next;s.store.updateAtlas(a);
  assert.equal(doc.flush(),false);assert.match(doc.getState().status,/comments/);doc.reload();
  const imported=s.docs.importAsset('style',doc.getState().text);assert.notEqual(imported,key);assert.match(s.docs.get(imported).getState().text,/# Remote comment/);
  const duplicate=s.docs.create('style',imported,true);assert.match(s.docs.get(duplicate).getState().text,/# Remote comment/);
  const before=s.store.getSnapshot();assert.throws(()=>s.docs.importAsset('material',doc.getState().text));assert.deepEqual(s.store.getSnapshot(),before);
 }finally{s.close();}
});
test('new material and visibility properties keep comments through preview/cancel, undo, and JSON',()=>{
 const s=setup();try{
  const materialKey=s.docs.create('material'),material=s.docs.get(materialKey);
  material.changeText('# Keep my pigment\n'+material.getState().text);assert.equal(material.flush(),true);
  const before=s.store.getSnapshot();material.preview('form',['color'],'#ff0033');material.preview('form',['quantization'],.5);material.preview('form',['bandCount'],12);assert.deepEqual(s.store.getSnapshot(),before);material.cancelOwnedPreview('form');assert.deepEqual(s.store.getSnapshot(),before);
  material.preview('form',['color'],'#ff0033');material.preview('form',['quantization'],.5);material.preview('form',['bandCount'],12);assert.equal(material.commitPreview('form'),true);assert.match(material.getState().text,/# Keep my pigment/);s.history.undo();assert.deepEqual(s.store.getSnapshot(),before);s.history.redo();
  const key=s.docs.create('style'),doc=s.docs.get(key);assert.equal(doc.patch(['variants','dark','visibility','grid'],false),true);assert.equal(doc.patch(['variants','dark','visibility','names'],false),true);
  const snapshot=s.store.getSnapshot();assert.deepEqual(parseProject(serializeProject(snapshot)),snapshot);s.store.replaceProject(parseProject(serializeProject(snapshot)));assert.equal(s.docs.get(materialKey).getState().value.color,'#ff0033');assert.match(s.docs.get(materialKey).getState().text,/# Keep my pigment/);
 }finally{s.close();}
});
test('legacy material migration retains selector comments and exposes independent controls',()=>{
 const s=setup();try{
  const key=s.docs.create('material'),project=s.store.getSnapshot();
  const old={id:project.atlas.materials[0].id,name:'Old ink',renderer:'compatibility-watercolor',pigment:.65,contours:1,grain:.25,exposure:1,color:'#123456',interpretation:'contour'};
  project.atlas.materials=[old];project.atlas.sources={[key]:`# Keep this header\nschemaVersion: 1\nid: ${old.id}\nname: Old ink\nrenderer: compatibility-watercolor\npigment: 0.65\ncontours: 1 # strong ink\ngrain: 0.25\nexposure: 1\ncolor: "#123456"\n# Keep this choice\ninterpretation: contour # contour-only look\n`};
  s.store.replaceProject(project);const doc=s.docs.get(key),text=doc.getState().text;
  assert.match(text,/# Keep this header/);assert.match(text,/# Keep this choice/);assert.match(text,/# contour-only look/);assert.match(text,/# strong ink/);assert.doesNotMatch(text,/interpretation:/);
  assert.equal(doc.getState().value.contours,1);assert.equal(doc.getState().value.washOpacity,.12);assert.equal(doc.getState().value.quantization,0);
  assert.equal(doc.patch(['quantization'],.5),true);assert.match(doc.getState().text,/# contour-only look/);s.history.undo();assert.equal(s.docs.get(key).getState().value.quantization,0);
 }finally{s.close();}
});
test('deleting an active material restores default atomically and undo restores asset, comments and reference',()=>{
 const s=setup();try{
  const key=s.docs.create('material'),doc=s.docs.get(key);
  doc.changeText('# Custom pigment\n'+doc.getState().text);assert.equal(doc.flush(),true);
  const before=s.store.getSnapshot();assert.equal(s.docs.remove(key),'material:builtin:watercolor');
  assert.equal(s.store.getSnapshot().atlas.activeMaterialId,'builtin:watercolor');assert.equal(s.store.getSnapshot().atlas.materials?.length??0,0);assert.equal(s.store.getSnapshot().atlas.sources[key],undefined);assert.equal(doc.getState().missing,true);
  s.history.undo();assert.deepEqual(s.store.getSnapshot(),before);assert.match(doc.getState().text,/# Custom pigment/);
  s.history.redo();assert.equal(doc.getState().missing,true);
  assert.throws(()=>s.docs.remove('material:builtin:watercolor'),/Built-in/);
  const inactive=s.docs.create('material'),active=s.docs.create('material');s.docs.remove(inactive);assert.equal(s.store.getSnapshot().atlas.activeMaterialId,active.slice('material:'.length));
  const activeDoc=s.docs.get(active);activeDoc.preview('form',['pigment'],.2);const saved=s.store.getSnapshot();s.docs.remove(active);assert.equal(s.preview,null);assert.equal(activeDoc.getState().preview,false);assert.equal(s.docs.recovery().length,1);assert.match(s.docs.recovery()[0].text,/pigment: 0.2/);s.history.undo();assert.deepEqual(s.store.getSnapshot(),saved);
  activeDoc.changeText('schemaVersion: [');s.docs.remove(active);assert.equal(activeDoc.getState().dirty,false);assert.equal(s.docs.recovery()[1].text,'schemaVersion: [');s.history.undo();assert.deepEqual(s.store.getSnapshot(),saved);
 }finally{s.close();}
});

test('shared style deletion recovers parent/child drafts, preserves child comments and is exactly undoable',()=>{
 const s=setup();try{
  const parent=s.docs.create('style'),parentDoc=s.docs.get(parent);parentDoc.patch(['variants','dark','palette','background'],'#123456');
  const child=s.docs.create('style'),childDoc=s.docs.get(child);childDoc.changeText('# Keep dependent comments\n'+childDoc.getState().text);assert.equal(childDoc.flush(),true);
  const before=s.store.getSnapshot();childDoc.changeText('schemaVersion: [');parentDoc.preview('form',['variants','dark','palette','grid'],'#ff0000');
  assert.equal(s.docs.assetState(parent).canDelete,true);assert.equal(s.docs.remove(parent),child);
  assert.equal(parentDoc.getState().missing,true);assert.equal(childDoc.getState().dirty,false);assert.equal(parentDoc.getState().preview,false);assert.equal(s.preview,null);assert.equal(s.docs.recovery().length,2);
  assert.equal(childDoc.getState().value.extends,null);assert.equal(childDoc.getState().value.variants.dark.palette.background,'#123456');assert.match(childDoc.getState().text,/# Keep dependent comments/);
  s.history.undo();assert.deepEqual(s.store.getSnapshot(),before);s.history.redo();assert.equal(childDoc.getState().value.extends,null);
  assert.equal(s.docs.assetState('style:builtin:compatibility').canDelete,false);
 }finally{s.close();}
});
test('failed asset removal leaves drafts, previews and recovery untouched',()=>{
 const s=setup();try{
  const key=s.docs.create('style'),doc=s.docs.get(key);doc.preview('form',['name'],'Unfinished name');const before=s.store.getSnapshot(),draft=doc.exportDraft(),preview=structuredClone(s.preview);
  s.commands.editAtlas=()=>{throw Error('Rejected transaction');};assert.throws(()=>s.docs.remove(key),/Rejected/);
  assert.deepEqual(s.store.getSnapshot(),before);assert.deepEqual(doc.exportDraft(),draft);assert.deepEqual(s.preview,preview);assert.equal(s.docs.recovery().length,0);
 }finally{s.close();}
});
