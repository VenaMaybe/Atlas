import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldStore} from '../scripts/worldStore.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {createEditingContext} from '../scripts/editingContext.js';
import {createHistory} from '../scripts/history.js';
import {createEditorCommands} from '../scripts/editorCommands.js';
import {createGalaxyAuthoring} from '../scripts/galaxyAuthoring.js';
import {createAtlasDocuments} from '../scripts/atlasDocuments.js';
import {createEntityMovePlan} from '../scripts/entityMovement.js';
import {galaxyTargetPosition,targetPoint,galaxyTargetId,resolveGalaxyTarget,galaxyChildren} from '../scripts/galaxyTargets.js';
import {duplicatePart,removeParts} from '../libraries/galaxy/authoring.js';
import {createEllipsoidController} from '../libraries/interaction/profiles.js';
import {sampleChannels} from '../libraries/galaxy/operators.js';
import {serializeProject,parseProject} from '../scripts/projectData.js';
function setup(){
 const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection),context=createEditingContext(store.getSpace('galaxy'));
 let authoring,preview=null;
 const commands=createEditorCommands({store,selection,history,context,navigation:{focusAt(){},enterSpace(){},reset(){}},isBusy:()=>!!authoring?.active,cancelTools(){authoring?.cancel();}});
 const g=store.addCelestialGroup('Galaxy',{x:3,y:2,z:1},'galaxy',null,'galaxy');
 authoring=createGalaxyAuthoring({store,selection,history,commands,galaxyScene:{setDefinitionPreview(v){preview=v;}},invalidate(){}});
 const docs=createAtlasDocuments({store,selection,history,commands,atlasPresentation:{preview(){}}});
 return {store,selection,history,commands,authoring,docs,g,get preview(){return preview;},close(){docs.dispose();authoring.dispose();}};
}
const near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-8,`${a} != ${b}`));

test('large dimensions and spiral outer radius use shared history, YAML and save/open',()=>{const s=setup();try{
 const disk=s.authoring.addRecipePart('disk',s.g.id),profile=s.authoring.profile(disk),radius=profile.parameter(0);radius.begin();radius.update(25);radius.commit();radius.dispose();profile.dispose();
 assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),disk).value.parameters[0],25);s.commands.undo();assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),disk).value.parameters[0],.5);s.commands.redo();
 const spiral=s.authoring.addRecipePart('spiral',s.g.id),doc=s.docs.get('galaxyPart:'+spiral),control=s.authoring.scalarController(spiral,'radius',{min:1e-12});control.begin();control.update(37);control.commit();control.dispose();
 assert.equal(doc.getState().value.value.radius,37);assert.match(doc.getState().text,/radius: 37/);s.commands.undo();assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),spiral).value.radius,1);s.commands.redo();
 assert.equal(parseProject(serializeProject(s.store.getSnapshot())).celestialGroups[0].galaxy.field.components.at(-1).radius,37);
}finally{s.close();}});
test('galaxy children qualify local identity and listing leaves legacy template untouched',()=>{const s=setup();try{
 const before=s.store.getEntity(s.g.id).galaxy,g2=s.store.addCelestialGroup('Other',{x:0,y:0,z:0},'galaxy',null,'galaxy');
 const c=before.field.components[0],id=galaxyTargetId(s.g.id,{kind:'component',id:c.id}),other=galaxyTargetId(g2.id,{kind:'component',id:c.id});
 assert.notEqual(id,other);assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),id).owner.id,s.g.id);assert.deepEqual(s.store.getEntity(s.g.id).galaxy,before);
}finally{s.close();}});
test('nested shape transforms roundtrip and mixed parent/child translation happens once',()=>{const s=setup();try{
 const a=s.authoring,group=a.addRecipePart('group',s.g.id),nested=a.addRecipePart('group',group),child=a.addRecipePart('gaussian',nested);
 let p=s.store.getSnapshot(),g=p.celestialGroups.find(g=>g.id===s.g.id);g.galaxy.rotation=[.2,.4,-.1];g.galaxy.fieldUnitLy=7;
 for(const [i,v]of g.galaxy.groups.entries()){v.center=[.1*i,.3,-.1];v.rotation=[.1,.3*i,.2];v.scale=[2,3,4];}s.store.restoreSnapshot(p);
 p=s.store.getSnapshot();near(targetPoint(p,child,targetPoint(p,child,[.2,-.3,.4]),true),[.2,-.3,.4]);
 const start=galaxyTargetPosition(p,child),delta={x:2,y:-1,z:.5};
 for(const ids of [[group,child],[s.g.id,child]]){const moved=createEntityMovePlan(p,ids).translate(delta);near(Object.values(galaxyTargetPosition(moved,child)),[start.x+2,start.y-1,start.z+.5]);}
 const sibling=s.store.addCelestialObject('Station','star',{x:0,y:0,z:0});p=s.store.getSnapshot();const moved=createEntityMovePlan(p,[child]).translate(delta);assert.deepEqual(moved.celestialObjects.find(e=>e.id===sibling.id),sibling);
}finally{s.close();}});
test('shape controllers preview without persistence, cancel, commit once, undo and save/open',()=>{const s=setup();try{
 const id=s.authoring.addRecipePart('gaussian',s.g.id),before=s.store.getSnapshot(),control=s.authoring.pointController(id),pos=Object.values(galaxyTargetPosition(before,id));
 control.begin();control.update(pos.map(n=>n+1));assert.deepEqual(s.store.getSnapshot(),before);assert.ok(s.preview);control.cancel();assert.equal(s.preview,null);assert.deepEqual(s.store.getSnapshot(),before);
 control.begin();control.update(pos.map(n=>n+1));control.update(pos.map(n=>n+2));control.commit();control.dispose();const after=s.store.getSnapshot();near(Object.values(galaxyTargetPosition(after,id)),pos.map(n=>n+2));
 s.commands.undo();assert.deepEqual(s.store.getSnapshot(),before);s.commands.redo();assert.deepEqual(s.store.getSnapshot(),after);assert.deepEqual(parseProject(serializeProject(after)),after);
 const c=s.authoring.scalarController(id,'density');c.begin();c.update(2);s.selection.setIds([s.g.id]);assert.equal(c.active,false);assert.equal(s.preview,null);assert.deepEqual(s.selection.getIds(),[s.g.id]);c.dispose();
}finally{s.close();}});
test('duplicate/delete cascades group owners and channel bindings, undo restores references',()=>{const s=setup();try{
 s.authoring.enableChannels(s.g.id,'normalized');const group=s.authoring.addRecipePart('group',s.g.id),child=s.authoring.addRecipePart('curve',group),op=s.authoring.addRecipePart('carve',child);const recipe=s.store.getEntity(s.g.id).galaxy;
 recipe.operators[0].id=recipe.field.components.at(-1).id;let n=0;const result=duplicatePart(recipe,resolveGalaxyTarget(s.store.getSnapshot(),group).part,()=>`copy-${++n}`),copies=result.recipe.field.components.filter(c=>c.id.startsWith('copy-'));
 assert.equal(copies.length,1);assert.notEqual(result.recipe.operators.at(-1).id,copies[0].id);assert.equal(result.recipe.channels.bindings.filter(b=>b.componentId===copies[0].id).length,1);assert.equal(result.recipe.operators.at(-1).owner,copies[0].id);
 s.selection.setIds([group,child]);s.commands.deleteSelected();assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),op),null);s.commands.undo();assert.ok(resolveGalaxyTarget(s.store.getSnapshot(),op));
 const removed=removeParts(recipe,[{kind:'group',id:resolveGalaxyTarget(s.store.getSnapshot(),group).part.id}]);assert.equal(removed.operators.length,0);assert.equal(removed.channels.bindings.length,recipe.channels.bindings.length-1);
}finally{s.close();}});
test('ring rim and curve point/channel controllers share cancellable transactions and topology guards',()=>{const s=setup();try{
 const ringId=s.authoring.addRecipePart('ring',s.g.id),ring=s.authoring.ring(ringId);ring.rim.begin();ring.rim.update(targetPoint(s.store.getSnapshot(),ringId,[0,.7,0]));ring.rim.commit();ring.dispose();const rc=resolveGalaxyTarget(s.store.getSnapshot(),ringId).value;assert.ok(Math.abs(rc.parameters[0]-.7)<1e-9);assert.ok(Math.abs(rc.rotation[2]-Math.PI/2)<1e-9);
 const id=s.authoring.addRecipePart('curve',s.g.id),curve=s.authoring.curve(id),p=curve.point(0);p.begin();p.update([-.4,.2,0]);p.commit();p.dispose();const width=curve.channel(0,'width',{min:.001});width.begin();width.update(.08);width.cancel();width.dispose();curve.dispose();assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),id).value.curve.points[0].width,.04);
 const op=s.authoring.addRecipePart('carve',id),doc=s.docs.get('galaxyPart:'+op);doc.patch(['value','frame'],'curve');assert.throws(()=>s.authoring.topology(id,'add'),/Rebind/);s.authoring.detachCurveOperations(id);s.authoring.selectPoint(0);s.authoring.topology(id,'add');assert.equal(s.authoring.pointIndex,null);assert.equal(resolveGalaxyTarget(s.store.getSnapshot(),id).value.curve.points.length,3);
}finally{s.close();}});
test('galaxy whole/child YAML live edits preserve comments and guard conflicting drafts',()=>{const s=setup();try{
 const id=s.authoring.addRecipePart('gaussian',s.g.id),doc=s.docs.get('galaxyPart:'+id),whole=s.docs.get('galaxy:'+s.g.id);doc.changeText('# Keep my shape\n'+doc.getState().text);assert.equal(doc.flush(),true);
 assert.equal(doc.patch(['value','density'],2),true);const ctrl=s.authoring.scalarController(id,'density');ctrl.begin();ctrl.update(3);ctrl.commit();ctrl.dispose();assert.match(doc.getState().text,/# Keep my shape/);assert.equal(doc.getState().value.value.density,3);assert.equal(whole.getState().value.definition.field.components.at(-1).density,3);
 doc.changeText('schemaVersion: [');assert.equal(doc.flush(),false);const before=s.store.getSnapshot();s.selection.setIds([id]);assert.throws(()=>s.commands.deleteSelected(),/YAML|draft|invalid/i);assert.deepEqual(s.store.getSnapshot(),before);doc.reload();whole.patch(['definition','rotation'],[.1,.2,.3]);assert.deepEqual(s.store.getEntity(s.g.id).galaxy.rotation,[.1,.2,.3]);
}finally{s.close();}});
test('profile library validates bounds, owns one handle and restores the baseline on cancellation',()=>{
 let value=[1,2,3,0],commits=0;const profile=createEllipsoidController({read:()=>value,preview:v=>value=v,commit(){commits++;}}),x=profile.parameter(0),y=profile.parameter(1);
 x.begin();x.update(4);assert.throws(()=>y.begin(),/owns/);assert.throws(()=>x.update(NaN),/finite/i);x.cancel();assert.deepEqual(value,[1,2,3,0]);y.begin();y.update(5);y.commit();assert.deepEqual(value,[1,5,3,0]);assert.equal(commits,1);profile.dispose();
});


test('exposing transformed imported recipes leaves canonical field/channel probes unchanged',()=>{const s=setup();try{
 for(const mode of ['legacy','normalized']){
  if(mode==='normalized')s.authoring.enableChannels(s.g.id,'normalized');
  const group=s.authoring.addRecipePart('group',s.g.id),id=s.authoring.addRecipePart('curve',group);s.authoring.addRecipePart('noise',id);s.authoring.addRecipePart('brush',s.g.id);
  const p=s.store.getSnapshot(),g=p.celestialGroups.find(g=>g.id===s.g.id),c=g.galaxy.field.components.at(-1);g.galaxy.groups.at(-1).rotation=[.1,.4,.2];g.galaxy.groups.at(-1).scale=[2,.8,1.2];c.rotation=[.2,.1,.3];c.center=[.1,.1,0];c.density=-.4;s.store.restoreSnapshot(p);
  const recipe=s.store.getEntity(s.g.id).galaxy,points=Array.from({length:25},(_,i)=>[i/24-0.5,Math.sin(i)*.1,Math.cos(i)*.2]),before=points.map(v=>sampleChannels(recipe,v));
  const children=galaxyChildren(s.store.getSnapshot(),s.g.id);for(const child of children){resolveGalaxyTarget(s.store.getSnapshot(),child.id);s.docs.get('galaxyPart:'+child.id).getState();galaxyTargetPosition(s.store.getSnapshot(),child.id);}s.docs.get('galaxy:'+s.g.id).getState();
  assert.deepEqual(s.store.getEntity(s.g.id).galaxy,recipe);assert.deepEqual(points.map(v=>sampleChannels(s.store.getEntity(s.g.id).galaxy,v)),before);
 }
}finally{s.close();}});


test('switching back to a curve preserves its point editor through parameter commits and history',()=>{const s=setup();try{
 const id=s.authoring.addRecipePart('curve',s.g.id);s.selection.setIds([s.g.id]);s.commands.moveEntities([s.g.id],{x:1,y:0,z:0});s.selection.setIds([id]);s.authoring.selectPoint(1);
 const curve=s.authoring.curve(id),width=curve.channel(1,'width',{min:.001});width.begin();width.update(.09);width.commit();width.dispose();curve.dispose();assert.equal(s.authoring.pointIndex,1);
 s.commands.undo();assert.equal(s.authoring.pointIndex,1);s.commands.redo();assert.equal(s.authoring.pointIndex,1);
 s.authoring.topology(id,'add');assert.equal(s.authoring.pointIndex,null);
}finally{s.close();}});
