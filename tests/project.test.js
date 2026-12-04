import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore } from "../scripts/worldStore.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createHistory } from "../scripts/history.js";
import { parseProject, serializeProject, validateProject } from "../scripts/projectData.js";
import { prepareCatalogImport, parseCSV } from "../test csv data in/catalogImport.js";
import { convertDistance } from "../scripts/units.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createCelestialLayer } from "../scripts/celestialLayer.js";

const header = "name,source_id,x,y,z,unit,frame,epoch,notes,distance_uncertainty\n";
const csv = header + '"Alpha, Test",90071992547409931234,1,2,3,pc,galactic-sun,2016.0,"Line 1\nLine 2",0.1\n';
const catalog = { name: "Synthetic tests", release: "1" };

test("JSON round trip preserves full numerical values, notes, string IDs and source measurements", () => {
    const store = createWorldStore();
    const imported = prepareCatalogImport(csv, store.getSnapshot(), catalog);
    store.replaceProject(imported.project);
    const id = imported.ids[0];
    store.updateEntity(id, { notes: "Worldbuilding edits", position: { x: 100000.12345678901, y: 0.00000000001234567, z: -2.3 } });
    const text = serializeProject(store.getSnapshot());
    assert.ok(text.includes('\n  "version": 5'));
    const loaded = parseProject(text);
    assert.deepEqual(loaded, store.getSnapshot());
    assert.equal(loaded.celestialGroups[0].source.objectId, "90071992547409931234");
    assert.deepEqual(loaded.celestialGroups[0].source.position, { x: 1, y: 2, z: 3 });
    assert.equal(loaded.celestialGroups[0].source.fields.notes, "Line 1\nLine 2");
    assert.equal(loaded.spaces[0].origin, "Sun");
});

test("invalid project replacement is atomic; versions, references, IDs and finite numbers are validated", () => {
    const store = createWorldStore();
    store.addCelestialGroup("Keep me", { x: 1, y: 2, z: 3 });
    const original = store.getSnapshot();
    for (const change of [
        p => { p.version = 99; },
        p => { p.celestialGroups[0].position.x = Infinity; },
        p => { p.celestialGroups.push(structuredClone(p.celestialGroups[0])); },
        p => { p.celestialGroups[0].spaceId = "missing"; },
        p => { p.spaces[0].unit = "feet"; },
        p => { p.spaces[0].parentGroupId = p.celestialGroups[0].id; },
        p => { p.spaces[0].epoch = "2016"; }
    ]) {
        const value = structuredClone(original); change(value);
        assert.throws(() => store.replaceProject(value));
        assert.deepEqual(store.getSnapshot(), original);
    }
    assert.throws(() => parseProject('{"broken":'), SyntaxError);
});

test("legacy snapshots gain explicit fictional conventions without changing coordinates", () => {
    const old = { version: 1, spaces: [{ id: "galaxy", name: "Old", unit: "ly", parentSystemId: null }],
        systems: [{ id: "a", spaceId: "galaxy", name: "Old star", position: { x: 1, y: 2, z: 3 } }] };
    const project = validateProject(old);
    assert.equal(project.version, 5);
    assert.equal(project.spaces[0].frame, "custom");
    assert.equal(project.celestialGroups[0].notes, "");
    assert.deepEqual(project.celestialGroups[0].position, old.systems[0].position);
});

test("history restores complete IDs, records and selections; branching discards redo and failures roll back", () => {
    const store = createWorldStore(), selection = createSelectionState();
    const history = createHistory(store, selection);
    let first, second;
    history.execute("place", () => {
        first = store.addCelestialGroup("A", { x: 1, y: 2, z: 3 });
        second = store.addCelestialGroup("B", { x: 4, y: 5, z: 6 });
        selection.setIds([first.id, second.id]);
    });
    const created = store.getSnapshot();
    history.execute("delete both", () => { store.removeEntities([first.id]); store.removeEntities([second.id]); selection.clear(); });
    assert.equal(store.getCelestialGroups().length, 0);
    history.undo();
    assert.deepEqual(store.getSnapshot(), created);
    assert.deepEqual(selection.getIds(), [first.id, second.id]);
    history.undo(); assert.equal(store.getCelestialGroups().length, 0);
    history.redo(); assert.deepEqual(store.getSnapshot(), created);
    history.execute("rename", () => store.updateEntity(first.id, { name: "Renamed" }));
    assert.equal(history.getState().redo, null);
    const beforeFailure = store.getSnapshot();
    const previousHistory = history.getState();
    assert.throws(() => history.execute("broken batch", () => {
        store.removeEntities([first.id]);
        store.updateEntity("missing", { name: "bad" });
    }));
    assert.deepEqual(store.getSnapshot(), beforeFailure);
    assert.deepEqual(history.getState(), previousHistory);
    history.clear(); assert.deepEqual(history.getState(), { undo: null, redo: null });
});

test("whole-project reload and history rebuild both visible data and footprints without stale meshes", () => {
    const store = createWorldStore(), selection = createSelectionState();
    const context = createEditingContext(store.getSpace("galaxy"));
    const scene = new THREE.Scene(), layer = createCelestialLayer(scene, store, context, selection);
    store.subscribe(() => layer.refresh());
    const history = createHistory(store, selection);
    const first = store.addCelestialGroup("A", { x: 3, y: 5, z: 2 });
    selection.setIds([first.id]);
    history.execute("import", () => {
        const next = store.getSnapshot(); next.celestialGroups = [];
        store.replaceProject(next);
    });
    assert.equal(layer.getFootprints().length, 0);
    assert.equal(scene.children.length, 0);
    history.undo();
    assert.equal(layer.getFootprints()[0].id, first.id);
    const dot = scene.children[0].children.find(c => c.userData.role === "selection-indicator");
    assert.equal(dot.visible, true);
    history.redo(); assert.equal(scene.children.length, 0);
    layer.dispose();
});

test("unit conversion and Galactic-to-scene axes have known numerical results", () => {
    assert.ok(Math.abs(convertDistance(1, "pc", "ly") - 3.2615637771674333) < 1e-14);
    assert.equal(convertDistance(1, "au", "km"), 149597870.7);
    assert.equal(convertDistance(123.45678901234567, "ly", "ly"), 123.45678901234567);
    assert.ok(Math.abs(convertDistance(convertDistance(7, "pc", "ly"), "ly", "pc") - 7) < 1e-14);
    const imported = prepareCatalogImport(csv, createWorldStore().getSnapshot(), catalog);
    const factor = convertDistance(1, "pc", "ly");
    assert.deepEqual(imported.project.celestialGroups[0].position, { x: factor, y: 3 * factor, z: -2 * factor });
    assert.equal(imported.project.spaces[0].epoch, 2016);
    assert.throws(() => convertDistance(Infinity, "pc", "ly"));
});

test("CSV parser preserves multiline/quoted fields and rejects malformed input and missing coordinates", () => {
    assert.equal(parseCSV(csv)[0].name, "Alpha, Test");
    assert.equal(parseCSV(csv.replace('Alpha, Test', 'Alpha ""A"", Test'))[0].name, 'Alpha "A", Test');
    const store = createWorldStore();
    for (const invalid of [csv.replace(',1,2,3,', ',,2,3,'), csv.replace(',1,2,3,', ',NaN,2,3,'),
        csv.replace(',pc,', ',meters,'), csv.replace(',0.1', ',-0.1'), csv + '"unclosed', csv.replace('source_id', 'wrong')]) {
        assert.throws(() => prepareCatalogImport(invalid, store.getSnapshot(), catalog));
        assert.equal(store.getCelestialGroups().length, 0);
    }
});

test("catalog import rejects mixed origins, mixed epochs and duplicate source IDs without changing input", () => {
    const store = createWorldStore();
    store.addCelestialGroup("Fictional", { x: 0, y: 0, z: 0 });
    assert.throws(() => prepareCatalogImport(csv, store.getSnapshot(), catalog), /fictional/);
    const empty = createWorldStore().getSnapshot();
    const imported = prepareCatalogImport(csv, empty, catalog);
    assert.throws(() => prepareCatalogImport(csv, imported.project, catalog), /duplicate/);
    assert.throws(() => prepareCatalogImport(csv.replace('2016.0', '2000.0'), imported.project, { name: 'Other', release: '1' }), /epoch/);
    const mixed = header + "A,1,0,0,0,ly,project,2016,,\nB,2,1,0,0,ly,project,2000,,\n";
    assert.throws(() => prepareCatalogImport(mixed, empty, catalog), /same reference epoch/);
    assert.equal(empty.celestialGroups.length, 0);
    assert.equal(empty.spaces[0].frame, "custom");
});
