import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFromYAML } from '../scripts/yamlScene.js';
import { getUnplacedItems } from '../scripts/unplacedItems.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createSelectionState } from '../scripts/selectionState.js';
import { createHistory } from '../scripts/history.js';
import { createEditingContext } from '../scripts/editingContext.js';
import { createEditorCommands } from '../scripts/editorCommands.js';
import { createYAMLDocument } from '../scripts/yamlDocument.js';

const outline=`Locations:
  - name: System
    type: [Group, Star System]
    contains:
      - name: Sun
        type: [Star, Main]
        contains:
          - name: Planet
            type: [Planet]
            contains:
              - name: Coast
                type: [Label, Surface]
      - name: Neighbor
        type: [Star]
`;

test('unplaced list orders parents first and points through Main to the ancestor needing placement',()=>{
    const project=projectFromYAML(outline),items=getUnplacedItems(project);
    assert.deepEqual(items.map(item=>item.entity.name),['System','Planet','Neighbor']);
    assert.equal(items[0].blocked,false);
    assert.equal(items[1].blocked,true); assert.equal(items[1].blocker.name,'System');
    assert.equal(items[1].path,'System › Sun');
    project.celestialGroups.find(entity=>entity.name==='System').placed=true;
    const next=getUnplacedItems(project);
    assert.deepEqual(next.map(item=>item.entity.name),['Planet','Neighbor']);
    assert.ok(next.every(item=>!item.blocked));
    project.celestialObjects.find(entity=>entity.name==='Planet').placed=true;
    assert.deepEqual(getUnplacedItems(project).map(item=>item.entity.name),['Neighbor']);
});

test('Place preparation frames the parent on request and placement/undo retain existing identities',()=>{
    const store=createWorldStore();store.restoreSnapshot(projectFromYAML(outline));
    const selection=createSelectionState(),history=createHistory(store,selection),context=createEditingContext(store.getSpace('galaxy')),calls=[];
    const commands=createEditorCommands({store,selection,history,context,isBusy:()=>false,cancelTools(){},navigation:{
        enterSpace(space,position,spacing,options){context.setSpace(space);context.setOrigin(position);calls.push({space:space.id,options});}
    }});
    const document=createYAMLDocument({store,selection,history,commands});
    const named=name=>store.getEntities().find(entity=>entity.name===name);
    const system=named('System'),planet=named('Planet'),sun=named('Sun'),count=store.getEntities().length;
    assert.equal(document.getState().unplacedCount,3);
    assert.throws(()=>commands.beginPlacement(planet.id,{frameParent:true}),/parent first/);
    commands.beginPlacement(system.id);commands.placeEntity({x:0,y:0,z:0});
    assert.equal(document.getState().unplacedCount,2);
    calls.length=0;commands.beginPlacement(planet.id,{frameParent:true});
    assert.equal(context.focusGroupId,sun.id);
    assert.equal(calls[0].options,undefined,'explicit choice frames the parent');
    assert.deepEqual(calls.at(-1).options,{preserveView:true},'the final editing frame belongs to the item');
    assert.equal(commands.getPendingPlacementId(),planet.id);
    commands.placeEntity({x:0,y:0,z:0});
    assert.equal(store.getEntities().length,count);
    assert.equal(store.getEntity(planet.id).parentGroupId,sun.id);
    assert.equal(document.getState().unplacedCount,1);
    commands.undo();assert.equal(store.getEntity(planet.id).placed,false);
    assert.equal(document.getState().unplacedCount,2);
    commands.redo();assert.equal(store.getEntity(planet.id).placed,true);
    document.dispose();
});
