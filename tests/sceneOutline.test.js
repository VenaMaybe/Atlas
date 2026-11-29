import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFromYAML } from '../scripts/yamlScene.js';
import { projectFromOutline, synchronizeOutline, exportSceneYAML, createOutlineTracker, readOutline, OutlineMatchError } from '../scripts/sceneOutline.js';
import { createCoordinateResolver } from '../scripts/celestialScene.js';
import { parseProject, serializeProject } from '../scripts/projectData.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createHistory } from '../scripts/history.js';
import { createSelectionState } from '../scripts/selectionState.js';
const source=`# Universe
Locations:
    - name: System
      type: [Group, Star System]
      position: {x: 2, y: 0, z: 0, unit: ly}
      contains:
        - name: Dawn
          type: [Star, Main]
        - name: World
          type: [Planet]
          info: "my lore" # keep this
          culture: "extra field"
          position: {x: 3, y: 0, z: 0, unit: au}
`;
const all=p=>[...p.celestialGroups,...p.celestialObjects];
const named=(p,name)=>all(p).find(e=>e.name===name);
const initial=()=>synchronizeOutline(projectFromYAML(source));

test('clean outline omits metadata while project JSON and explicit export retain identity and placement',()=>{
    const p=initial();
    assert.ok(!/^\s*(id|position|primaries|display):/m.test(p.sceneYAML));
    assert.equal(p.sceneBindings.length,3);
    assert.ok(p.sceneYAML.includes('culture: "extra field"'));
    assert.ok(p.sceneYAML.includes('# keep this'));
    const loaded=parseProject(serializeProject(p));assert.deepEqual(loaded,p);
    const imported=projectFromYAML(exportSceneYAML(p));
    assert.equal(named(imported,'World').id,named(p,'World').id);
    assert.equal(named(imported,'World').position.x,3);
});

test('ordinary tracked renames keep identity and location without adding IDs to the source',()=>{
    const p=initial(),tracker=createOutlineTracker(p.sceneYAML,p.sceneBindings);
    const lines=p.sceneYAML.split('\n'),row=lines.findIndex(line=>line.includes('name: World'));
    const col=lines[row].indexOf('World');
    let text=p.sceneYAML.replace('name: World','name: ');
    tracker.change({action:'remove',start:{row,column:col},end:{row,column:col+5},lines:['World']},text);
    text=text.replace('name: \n','name: Renamed\n');
    tracker.change({action:'insert',start:{row,column:col},end:{row,column:col+7},lines:['Renamed']},text);
    const next=projectFromOutline(text,p,tracker.hints());
    assert.equal(named(next,'Renamed').id,named(p,'World').id);
    assert.deepEqual(named(next,'Renamed').position,named(p,'World').position);
    assert.equal(next.sceneYAML,text);
});

test('reordered and reparented uniquely named entries preserve world locations',()=>{
    const p=initial();
    const text=`Locations:
 - name: World
   type: [Planet]
 - name: System
   type: [Group, Star System]
   contains:
    - {name: Dawn, type: [Star, Main]}
`;
    const next=projectFromOutline(text,p);
    const before=createCoordinateResolver(p).positionOf(named(p,'World').id);
    const after=createCoordinateResolver(next).positionOf(named(next,'World').id);
    assert.deepEqual(after,before);
    assert.equal(named(next,'World').parentGroupId,null);
});

test('ambiguous replacement pauses rather than silently losing or stealing placement',()=>{
    const p=initial(),text=p.sceneYAML.replace('name: World','name: Another');
    let error;try{projectFromOutline(text,p);}catch(e){error=e;}
    assert.ok(error instanceof OutlineMatchError);
    assert.ok(error.candidates.some(c=>c.id===named(p,'World').id));
    const linked=projectFromOutline(text,p,new Map(),new Map([[error.path,named(p,'World').id]]));
    assert.equal(named(linked,'Another').id,named(p,'World').id);
    const fresh=projectFromOutline(text,p,new Map(),new Map([[error.path,null]]));
    assert.notEqual(named(fresh,'Another').id,named(p,'World').id);
    assert.equal(named(fresh,'Another').placed,false);
});

test('map placement is saved without changing outline text; undo restores both layers',()=>{
    const store=createWorldStore(),selection=createSelectionState(),history=createHistory(store,selection);
    store.restoreSnapshot(initial());history.beforeCommit(()=>store.restoreSnapshot(synchronizeOutline(store.getSnapshot())));
    const before=store.getSnapshot(),id=named(before,'World').id;
    history.execute('move',()=>store.updateEntity(id,{position:{x:7,y:0,z:0}}));
    assert.equal(store.getSnapshot().sceneYAML,before.sceneYAML);
    assert.equal(store.getEntity(id).position.x,7);
    const after=store.getSnapshot();history.undo();assert.deepEqual(store.getSnapshot(),before);
    history.redo();assert.deepEqual(store.getSnapshot(),after);
    history.execute('delete',()=>store.removeEntities([id]));
    assert.ok(!store.getSnapshot().sceneYAML.includes('name: World'));
});

test('deleted source nodes lose hints, while remaining and inserted nodes track their offsets',()=>{
    const p=initial(),tracker=createOutlineTracker(p.sceneYAML,p.sceneBindings);
    const entry=readOutline(p.sceneYAML).entries.find(e=>e.node.get('name')==='World');
    const before=p.sceneYAML.slice(0,entry.offset),row=before.split('\n').length-1,column=before.split('\n').at(-1).length;
    const removed=p.sceneYAML.slice(entry.offset);
    tracker.change({action:'remove',start:{row,column},end:{row:row+removed.split('\n').length-1,column:0},lines:removed.split('\n')},before);
    assert.ok(![...tracker.hints().values()].includes(named(p,'World').id));
});
