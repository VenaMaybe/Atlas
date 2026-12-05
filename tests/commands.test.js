import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore } from "../scripts/worldStore.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createCelestialLayer } from "../scripts/celestialLayer.js";
import { createHistory } from "../scripts/history.js";
import { createEditorCommands } from "../scripts/editorCommands.js";
import { prepareCatalogImport } from "../test csv data in/catalogImport.js";
import { projectFromYAML } from '../scripts/yamlScene.js';

function setup() {
    const store = createWorldStore();
    const selection = createSelectionState();
    const context = createEditingContext(store.getSpace("galaxy"));
    const history = createHistory(store, selection);
    const navigated = [];
    let busy = false;
    const commands = createEditorCommands({
        store, selection, history, context,
        navigation: {
            focusAt: position => navigated.push(position),
            enterSpace: (space, position) => { context.setSpace(space); context.setOrigin(position); navigated.push("home"); },
            reset: () => navigated.push("reset")
        },
        cancelTools: ({preserveSelection=false}={}) => {if(!preserveSelection)selection.clear();},
        isBusy: () => busy
    });
    return { store, selection, context, history, commands, navigated, setBusy: value => { busy = value; } };
}

test('enter-selected requires one placed group and leaving follows the parent hierarchy', () => {
    const { store, selection, context, commands, setBusy } = setup();
    const parent = store.addCelestialGroup('Parent', { x: 2, y: 0, z: 1 });
    const child = store.addCelestialGroup('Child', { x: 3, y: 0, z: 1 }, 'galaxy', parent.id);
    const body = store.addCelestialObject('Star', 'star', { x: 0, y: 0, z: 0 });
    for (const ids of [[], [parent.id, child.id], [body.id]]) {
        selection.setIds(ids);
        assert.equal(commands.canEnterSelectedGroup(), false);
        assert.throws(commands.enterSelectedGroup, /one placed celestial group/);
    }
    store.updateEntity(child.id, { placed: false }); selection.setIds([child.id]);
    assert.equal(commands.canEnterSelectedGroup(), false);
    store.updateEntity(child.id, { placed: true });
    const positions = store.getEntities().map(entity => entity.position);
    selection.setIds([parent.id]); commands.enterSelectedGroup();
    assert.equal(context.focusGroupId, parent.id);
    assert.equal(commands.canEnterSelectedGroup(), false);
    selection.setIds([child.id]); commands.enterSelectedGroup();
    assert.equal(context.focusGroupId, child.id);
    setBusy(true); assert.throws(commands.leaveCelestialGroup, /Finish/); setBusy(false);
    commands.leaveCelestialGroup(); assert.equal(context.focusGroupId, parent.id);
    commands.leaveCelestialGroup(); assert.equal(context.focusGroupId, null);
    commands.leaveCelestialGroup(); assert.equal(context.focusGroupId, null);
    assert.deepEqual(store.getEntities().map(entity => entity.position), positions);
});

test('entering a selected visible body resolves its nearest containing celestial group', () => {
    const { store, selection, context, commands } = setup();
    const parent = store.addCelestialGroup('Parent', { x: 0, y: 0, z: 0 });
    const nested = store.addCelestialGroup('Nested', { x: 1, y: 0, z: 0 }, 'galaxy', parent.id);
    const main = store.addCelestialObject('Visible main star', 'star', { x: 1, y: 0, z: 0 }, 'galaxy', nested.id);
    selection.setIds([main.id]);
    assert.equal(commands.canEnterSelectedGroup(), true);
    commands.enterSelectedGroup();
    assert.equal(context.focusGroupId, nested.id);
    assert.equal(commands.canEnterSelectedGroup(), false);
    commands.leaveCelestialGroup(); assert.equal(context.focusGroupId, parent.id);
    commands.leaveCelestialGroup(); assert.equal(context.focusGroupId, null);
    assert.equal(commands.canEnterSelectedGroup(), true);
    assert.deepEqual(selection.getIds(), [main.id]);
});

test('C enters planetary containers and X walks every YAML parent back to the root', () => {
    const { store, selection, context, commands } = setup();
    store.restoreSnapshot(projectFromYAML(`Locations:
  - name: System
    type: [Star System]
    position: {x: 1, y: 0, z: 0}
    contains:
      - name: Sun
        type: [Star, Main]
        contains:
          - name: Planetary group
            type: [Planetary System]
            position: {x: 1, y: 0, z: 0}
            contains:
              - name: Planet
                type: [Planet, Main]
                contains:
                  - name: Moon
                    type: [Moon]
                    position: {x: 1000, y: 0, z: 0}
`));
    const named = name => store.getEntities().find(entity => entity.name === name);
    assert.equal(named('Planetary group').kind, 'celestialGroup');
    assert.equal(named('Planetary group').type, 'planetarySystem');
    for (const name of ['System', 'Sun', 'Planetary group', 'Planet']) {
        selection.setIds([named(name).id]);
        assert.equal(commands.canEnterSelectedGroup(), true, `can enter ${name}`);
        commands.enterSelectedGroup();
        assert.equal(context.focusGroupId, named(name).id);
        assert.equal(context.unit, ['System', 'Sun'].includes(name) ? 'au' : 'km');
        assert.equal(commands.canEnterSelectedGroup(), false, 'C does not navigate upward from the active container');
    }
    selection.setIds([named('Moon').id]);
    assert.equal(commands.canEnterSelectedGroup(), false, 'leaf belongs to the already open planet');
    for (const name of ['Planetary group', 'Sun', 'System', null]) {
        commands.leaveCelestialGroup();
        assert.equal(context.focusGroupId, name ? named(name).id : null);
    }
    selection.setIds([named('Moon').id]);
    commands.enterSelectedGroup();
    assert.equal(context.focusGroupId, named('Planet').id, 'leaf selection enters its immediate body container');
});

test("live edits to one field undo as one action, with separate sessions kept separate", () => {
    const { store, commands } = setup();
    const record = store.addCelestialGroup("Original", { x: 0, y: 0, z: 0 });
    commands.editEntity(record.id, { name: "N" }, "name:1");
    commands.editEntity(record.id, { name: "Ne" }, "name:1");
    commands.editEntity(record.id, { name: "New" }, "name:1");
    commands.editEntity(record.id, { notes: "A note" }, "notes:2");
    commands.undo();
    assert.equal(store.getEntity(record.id).name, "New");
    assert.equal(store.getEntity(record.id).notes, "");
    commands.undo();
    assert.equal(store.getEntity(record.id).name, "Original");
    commands.redo();
    assert.equal(store.getEntity(record.id).name, "New");
    commands.editEntity(record.id, { name: "Different" }, "name:1");
    commands.undo();
    assert.equal(store.getEntity(record.id).name, "New");
});

test("shared commands place, edit, delete and navigate through a consistent history", () => {
    const { store, selection, commands, history, navigated, setBusy } = setup();
    commands.placeEntity({ x: 10, y: 2, z: 3 });
    const [id] = selection.getIds();
    commands.editEntity(id, { name: "Eidolon", notes: "A settlement", position: { x: 10, y: 2, z: 3 } });
    commands.focusEntity(id);
    assert.deepEqual(navigated, [{ x: 10, y: 2, z: 3 }]);
    commands.editProject({ title: "World", description: "Description" });
    assert.equal(store.getSnapshot().project.title, "World");
    assert.equal(commands.deleteSelected(), 1);
    assert.equal(store.getCelestialGroups().length, 0);
    commands.undo();
    assert.equal(store.getEntity(id).name, "Eidolon");
    assert.deepEqual(selection.getIds(), [id]);
    commands.redo();
    assert.equal(store.getCelestialGroups().length, 0);
    setBusy(true);
    assert.throws(() => commands.undo(), /current drag/);
    assert.equal(history.getState().undo, "delete celestial entities");
    setBusy(false);
    commands.openProject(createWorldStore().getSnapshot());
    assert.equal(navigated.at(-1), "home");
    assert.deepEqual(history.getState(), { undo: null, redo: null });
});

test("metadata changes, imports and undo preserve unaffected scene objects", () => {
    const { store, selection, context, commands } = setup();
    const scene = new THREE.Scene();
    const layer = createCelestialLayer(scene, store, context, selection);
    store.subscribe(() => layer.refresh());
    commands.placeEntity({ x: 1, y: 2, z: 3 });
    const first = scene.children[0];
    const id = first.userData.entityId;
    commands.editProject({ title: "Renamed world", description: "No mesh changes" });
    assert.equal(scene.children[0], first);
    commands.undo();
    assert.equal(scene.children[0], first);
    commands.editEntity(id, { name: "Changed", notes: "", position: { x: 2, y: 3, z: 4 } });
    assert.equal(scene.children[0], first);
    commands.undo();
    assert.equal(scene.children[0], first);
    assert.equal(layer.getFootprints()[0].x, 1);

    const csv = "name,source_id,x,y,z,unit,frame,epoch\nNeighbor,external-1,3,0,2,ly,project,\n";
    const preview = prepareCatalogImport(csv, store.getSnapshot(), { name: "Test catalog", release: "1" });
    commands.importCatalog(preview);
    assert.equal(scene.children.length, 2);
    assert.ok(scene.children.includes(first));
    commands.undo();
    assert.deepEqual(scene.children, [first]);
    commands.redo();
    assert.equal(scene.children.length, 2);
    assert.ok(scene.children.includes(first));
    layer.dispose();
});

test("deleting a celestialGroup removes its local space and undo restores the complete container", () => {
    const { store, selection, commands } = setup();
    const first = store.addCelestialGroup("Ordinary", { x: 0, y: 0, z: 0 });
    const parent = store.addCelestialGroup("Has contents", { x: 1, y: 0, z: 0 });
    store.addSpace("Contents", "au", parent.id);
    selection.setIds([first.id, parent.id]);
    const original = store.getSnapshot();
    commands.deleteSelected();
    assert.equal(store.getEntities().length, 0);
    commands.undo();
    assert.deepEqual(store.getSnapshot(), original);
    assert.deepEqual(selection.getIds(), [first.id, parent.id]);
});


test('undo/redo cleanup preserves selection and an absent placement emits no palette change',()=>{
 const {store,selection,commands,history}=setup();commands.setPlacementType('galaxy');commands.placeEntity({x:0,y:0,z:0});const id=selection.getIds()[0];commands.editEntity(id,{name:'Edited'});
 const selections=[],palette=[];const us=selection.subscribe(ids=>selections.push(ids)),up=commands.subscribePlacement(()=>palette.push(true));
 commands.undo();assert.equal(store.getEntity(id).name,'Unnamed galaxy');commands.redo();assert.equal(store.getEntity(id).name,'Edited');assert.deepEqual(selection.getIds(),[id]);assert.deepEqual(selections,[]);assert.deepEqual(palette,[]);
 const guard=history.beforeAction(()=>{if(history.getDomain()==='undo')throw Error('Draft guard');});assert.throws(commands.undo,/Draft guard/);assert.deepEqual(selection.getIds(),[id]);assert.deepEqual(selections,[]);guard();us();up();
});
