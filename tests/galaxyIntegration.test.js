import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldStore} from '../scripts/worldStore.js';
import {emptyProject,validateProject,serializeProject,parseProject} from '../scripts/projectData.js';
import {templateGalaxy,maxGalaxies} from '../libraries/galaxy/definition.js';
import {resolveGalaxies,galaxyToWorld,worldToGalaxy,sampleWorldDensity,galaxyWorldBounds} from '../scripts/galaxyField.js';
import {sampleField} from '../libraries/galaxy/field.js';
import {convertDistance} from '../scripts/units.js';
import {projectFromOutline,synchronizeOutline} from '../scripts/sceneOutline.js';
import {createHistory} from '../scripts/history.js';
import {createSelectionState} from '../scripts/selectionState.js';
import {galaxyFixtures} from '../libraries/galaxy/fixtures.js';

function fixture(){const store=createWorldStore();const a=store.addCelestialGroup('A',{x:10000,y:100,z:-20000},'galaxy',null,'galaxy');const b=store.addCelestialGroup('B',a.position,'galaxy',null,'galaxy');return {store,a,b};}
const close=(a,b,tolerance=1e-10)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
test('world density combines overlapping recipes before pigment, independent of group order',()=>{
 const {store,a,b}=fixture();const recipe=templateGalaxy();recipe.rotation=[.4,-.6,.2];recipe.field.seed=42;store.updateEntity(b.id,{galaxy:recipe});
 const project=store.getSnapshot(),galaxies=resolveGalaxies(project);
 for(const p of [[.4,.02,.1],[.1,0,.2],[0,.02,0],[1.2,0,1.1]]){
  const world=galaxyToWorld(galaxies.find(g=>g.id===a.id),p);
  const expected=Math.min(1,galaxies.reduce((n,g)=>n+sampleField(g.definition.field,worldToGalaxy(g,world)),0));
  close(sampleWorldDensity(galaxies,world),expected);
  close(sampleWorldDensity(resolveGalaxies({...project,celestialGroups:[...project.celestialGroups].reverse()}),world),expected);
 }
 assert.equal(sampleWorldDensity(galaxies,a.position),1);
});
test('transformed density keeps physical dimensions across root units, nested anchors and grid-independent queries',()=>{
 for(const unit of ['ly','pc','au','km']){
  const store=createWorldStore(),project=emptyProject();project.spaces[0].unit=unit;store.replaceProject(project);
  const anchor=store.addCelestialGroup('Anchor',{x:convertDistance(100000,'ly',unit),y:0,z:0});
  const local=store.addSpace('Local','pc',anchor.id);
  const galaxy=store.addCelestialGroup('G',{x:10,y:20,z:30},local.id,anchor.id,'galaxy');
  const definition=templateGalaxy();definition.rotation=[.6,.3,-.2];definition.fieldUnitLy=32000;store.updateEntity(galaxy.id,{galaxy:definition});
  const g=resolveGalaxies(store.getSnapshot())[0],point=[.24,.02,-.1],world=galaxyToWorld(g,point);
  worldToGalaxy(g,world).forEach((n,i)=>close(n,point[i]));
  close(sampleWorldDensity([g],world),sampleField(definition.field,point));
  const bounds=galaxyWorldBounds(g);assert.ok(bounds.max.every((n,i)=>n>bounds.min[i]));
 }
});
test('distant galaxies retain local support and moving previews leave no old contribution',()=>{
 const {store,a,b}=fixture();const project=store.getSnapshot(),before=resolveGalaxies(project),preview=new Map([[a.id,{x:1e12,y:0,z:1e12}],[b.id,{x:-1e12,y:0,z:-1e12}]]);
 const moved=resolveGalaxies(project,preview);
 assert.deepEqual(moved.map(g=>g.bounds),before.map(g=>g.bounds));
 assert.equal(sampleWorldDensity(moved,a.position),0);
 assert.equal(sampleWorldDensity(moved,preview.get(a.id)),sampleWorldDensity([before.find(g=>g.id===a.id)],a.position));
 assert.deepEqual(store.getEntity(a.id).position,a.position);
});
test('current project version validates recipes atomically, preserves old migrations and excludes transient resources',()=>{
 const {store,a}=fixture(),snapshot=store.getSnapshot();assert.equal(snapshot.version,7);
 assert.deepEqual(parseProject(serializeProject(snapshot)),snapshot);
 const old={...emptyProject(),version:3};assert.equal(validateProject(old).version,7);assert.equal(validateProject(old).celestialGroups.length,0);
 const malformed=structuredClone(snapshot);malformed.celestialGroups[0].galaxy.fieldUnitLy=0;
 assert.throws(()=>store.replaceProject(malformed),/galaxy definition/);assert.deepEqual(store.getSnapshot(),snapshot);
 const definition=templateGalaxy();definition.field.components[0].density=-1;definition.gpuTexture='discard';
 store.updateEntity(a.id,{galaxy:definition});assert.equal(store.getEntity(a.id).galaxy.gpuTexture,undefined);
});
test('project capacity is independent of the old eight-sampler renderer',()=>{
 const store=createWorldStore(),project=emptyProject();project.celestialGroups=galaxyFixtures(1024);store.replaceProject(project);
 const snapshot=store.getSnapshot();assert.equal(snapshot.celestialGroups.length,1024);assert.ok(maxGalaxies>=10000);
 const malformed=structuredClone(snapshot);malformed.celestialGroups[1000].galaxy.fieldUnitLy=0;
 assert.throws(()=>store.replaceProject(malformed),/galaxy definition/);assert.deepEqual(store.getSnapshot(),snapshot);
});
test('clean YAML renames, reorders, reparents and reclassifies groups without losing density; undo restores legacy storage',()=>{
 const {store,a,b}=fixture();store.updateEntity(a.id,{galaxy:{...templateGalaxy(),fieldUnitLy:24000}});
 const clean=synchronizeOutline(store.getSnapshot());const changed=projectFromOutline(clean.sceneYAML.replace('name: A','name: Renamed'),clean,new Map(),new Map([['0',a.id]]));
 assert.deepEqual(changed.celestialGroups.find(g=>g.id===a.id).galaxy,clean.celestialGroups.find(g=>g.id===a.id).galaxy);
 assert.ok(!changed.sceneYAML.includes('fieldUnitLy'));
 const reclassified=projectFromOutline(changed.sceneYAML.replace(/type: \[Group, galaxy\]/,'type: [Group]'),changed);
 assert.equal(reclassified.celestialGroups.find(g=>g.id===a.id).galaxy,undefined);
 assert.deepEqual(reclassified.celestialGroups.find(g=>g.id===a.id).density,changed.celestialGroups.find(g=>g.id===a.id).galaxy);
 const selection=createSelectionState(),history=createHistory(store,selection);history.execute('reclassify',()=>store.restoreSnapshot(reclassified));history.undo();assert.ok(store.getEntity(a.id).galaxy);
 history.execute('delete galaxy',()=>store.removeEntities([a.id]));assert.equal(store.getEntity(a.id),null);history.undo();assert.ok(store.getEntity(a.id).galaxy);assert.ok(store.getEntity(b.id));
});

test('reparenting and reordering clean Galaxy entries preserves anchored world positions and scoped components',()=>{
 const {store,a,b}=fixture();store.addCelestialGroup('Parent',{x:-1000,y:10,z:2000},'galaxy',null,'custom');
 const clean=synchronizeOutline(store.getSnapshot());
 const outline='Locations:\n    - name: B\n      type: [Galaxy]\n    - name: Parent\n      type: [Group]\n      contains:\n        - name: A\n          type: [Galaxy]\n';
 const changed=projectFromOutline(outline,clean),before=resolveGalaxies(clean),after=resolveGalaxies(changed);
 for(const id of [a.id,b.id]){
  assert.deepEqual(after.find(g=>g.id===id).position,before.find(g=>g.id===id).position);
  assert.deepEqual(changed.celestialGroups.find(g=>g.id===id).galaxy,clean.celestialGroups.find(g=>g.id===id).galaxy);
 }
 assert.equal(changed.celestialGroups.find(g=>g.id===a.id).parentGroupId,changed.celestialGroups.find(g=>g.name==='Parent').id);
 assert.equal(after.length,2);
});

test('new unplaced YAML galaxies wait for placement; classification preserves fields and deleting removes them',()=>{
 const base=emptyProject(),created=projectFromOutline('Locations:\n    - name: New galaxy\n      type: [Galaxy]\n',base);
 assert.equal(created.celestialGroups[0].type,'galaxy');assert.ok(created.celestialGroups[0].galaxy);
 assert.equal(resolveGalaxies(created).length,0);
 const store=createWorldStore();store.replaceProject(created);const id=created.celestialGroups[0].id;
 store.updateEntity(id,{position:{x:0,y:0,z:0},placed:true});assert.equal(resolveGalaxies(store.getSnapshot()).length,1);
 store.updateEntity(id,{type:'custom'});assert.equal(store.getEntity(id).galaxy,undefined);assert.ok(store.getEntity(id).density);assert.equal(resolveGalaxies(store.getSnapshot()).length,1);
 store.removeEntities([id]);assert.equal(store.getEntities().length,0);
});
