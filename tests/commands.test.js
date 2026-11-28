import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore } from "../scripts/worldStore.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createSystemLayer } from "../scripts/systemLayer.js";
import { createHistory } from "../scripts/history.js";
import { createEditorCommands } from "../scripts/editorCommands.js";
import { prepareCatalogImport } from "../scripts/catalogImport.js";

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
            home: () => navigated.push("home"),
            reset: () => navigated.push("reset")
        },
        cancelTools: () => selection.clear(),
        isBusy: () => busy
    });
    return { store, selection, context, history, commands, navigated, setBusy: value => { busy = value; } };
}

test("shared commands place, edit, delete and navigate through a consistent history", () => {
    const { store, selection, commands, history, navigated, setBusy } = setup();
    commands.placeSystem({ x: 10, y: 2, z: 3 });
    const [id] = selection.getIds();
    commands.editSystem(id, { name: "Eidolon", notes: "A settlement", position: { x: 10, y: 2, z: 3 } });
    commands.focusSystem(id);
    assert.deepEqual(navigated, [{ x: 10, y: 2, z: 3 }]);
    commands.editProject({ title: "World", description: "Description" });
    assert.equal(store.getSnapshot().project.title, "World");
    assert.equal(commands.deleteSelected(), 1);
    assert.equal(store.getSystems().length, 0);
    commands.undo();
    assert.equal(store.getSystem(id).name, "Eidolon");
    assert.deepEqual(selection.getIds(), [id]);
    commands.redo();
    assert.equal(store.getSystems().length, 0);
    setBusy(true);
    assert.throws(() => commands.undo(), /current drag/);
    assert.equal(history.getState().undo, "delete systems");
    setBusy(false);
    commands.openProject(createWorldStore().getSnapshot());
    assert.equal(navigated.at(-1), "home");
    assert.deepEqual(history.getState(), { undo: null, redo: null });
});

test("metadata changes, imports and undo preserve unaffected scene objects", () => {
    const { store, selection, context, commands } = setup();
    const scene = new THREE.Scene();
    const layer = createSystemLayer(scene, store, context, selection);
    commands.placeSystem({ x: 1, y: 2, z: 3 });
    const first = scene.children[0];
    const id = first.userData.systemId;
    commands.editProject({ title: "Renamed world", description: "No mesh changes" });
    assert.equal(scene.children[0], first);
    commands.undo();
    assert.equal(scene.children[0], first);
    commands.editSystem(id, { name: "Changed", notes: "", position: { x: 2, y: 3, z: 4 } });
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

test("a rejected batch deletion restores records and selection without losing protected contents", () => {
    const { store, selection, commands } = setup();
    const first = store.addSystem("Ordinary", { x: 0, y: 0, z: 0 });
    const parent = store.addSystem("Has contents", { x: 1, y: 0, z: 0 });
    store.addSpace("Contents", "au", parent.id);
    selection.setIds([first.id, parent.id]);
    const original = store.getSnapshot();
    assert.throws(() => commands.deleteSelected(), /internal coordinate space/);
    assert.deepEqual(store.getSnapshot(), original);
    assert.deepEqual(selection.getIds(), [first.id, parent.id]);
});
