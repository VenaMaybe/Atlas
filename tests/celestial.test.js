import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore } from "../scripts/worldStore.js";
import { createCoordinateResolver, getRenderEntries, getDescendantIds } from "../scripts/celestialScene.js";
import { validateProject, serializeProject, parseProject } from "../scripts/projectData.js";
import { createHistory } from "../scripts/history.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createCelestialLayer } from "../scripts/celestialLayer.js";
import { createRenderSettings, markerDiameter } from "../scripts/renderSettings.js";
import { convertDistance } from "../scripts/units.js";

function fixture() {
    const store = createWorldStore();
    const stellar = store.addCelestialGroup("Stellar group", { x: 3, y: 1, z: 2 });
    const local = store.addSpace("Stellar AU", "au", stellar.id);
    const star = store.addCelestialObject("Star", "star", { x: 0, y: 0, z: 0 }, local.id, stellar.id);
    const planetary = store.addCelestialGroup("Planet and moon", { x: 8, y: 0, z: 0 }, local.id, stellar.id, "planetarySystem");
    const moonSpace = store.addSpace("Planetary km", "km", planetary.id);
    const planet = store.addCelestialObject("Planet", "planet", { x: 0, y: 0, z: 0 }, moonSpace.id, planetary.id);
    const moon = store.addCelestialObject("Moon", "moon", { x: 300000, y: 15000, z: 0 }, moonSpace.id, planetary.id);
    const rogue = store.addCelestialObject("Rogue", "planet", { x: -2, y: 0, z: 0 });
    const neighbor = store.addCelestialGroup("Neighbor", { x: -3, y: 1, z: 1 });
    return { store, stellar, local, star, planetary, moonSpace, planet, moon, rogue, neighbor };
}

function closePosition(actual, expected) {
    for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(actual[axis] - expected[axis]) < 1e-13, `${axis}: ${actual[axis]} != ${expected[axis]}`);
}

test("nested AU and km coordinates resolve into one world independently of membership", () => {
    const { store, stellar, star, planetary, moon, rogue } = fixture();
    let resolver = createCoordinateResolver(store.getSnapshot());
    closePosition(resolver.positionOf(star.id), stellar.position);
    closePosition(resolver.positionOf(planetary.id), { x: 3 + convertDistance(8, "au", "ly"), y: 1, z: 2 });
    const expected = { x: 3 + convertDistance(8, "au", "ly") + convertDistance(300000, "km", "ly"),
        y: 1 + convertDistance(15000, "km", "ly"), z: 2 };
    closePosition(resolver.positionOf(moon.id), expected);
    store.updateEntity(rogue.id, { parentGroupId: planetary.id });
    resolver = createCoordinateResolver(store.getSnapshot());
    closePosition(resolver.positionOf(rogue.id), rogue.position);
});

test("grouping systems and dissolving nested groups preserve all body positions and IDs", () => {
    const { store, stellar, planetary, neighbor, moonSpace } = fixture();
    const before = createCoordinateResolver(store.getSnapshot());
    const positions = new Map(store.getEntities().map(entity => [entity.id, before.positionOf(entity.id)]));
    const association = store.groupEntities([stellar.id, neighbor.id]);
    assert.equal(store.getEntity(stellar.id).parentGroupId, association.id);
    store.ungroupCelestialGroups([association.id]);
    store.ungroupCelestialGroups([planetary.id]);
    assert.equal(store.getSpace(moonSpace.id), null);
    let resolver = createCoordinateResolver(store.getSnapshot());
    for (const entity of store.getEntities()) closePosition(resolver.positionOf(entity.id), positions.get(entity.id));
    store.ungroupCelestialGroups([stellar.id]);
    resolver = createCoordinateResolver(store.getSnapshot());
    for (const entity of store.getEntities()) closePosition(resolver.positionOf(entity.id), positions.get(entity.id));
    assert.deepEqual(parseProject(serializeProject(store.getSnapshot())), store.getSnapshot());
});

test("multiple primary bodies can represent a group, including a planet instead of its star", () => {
    const { store, stellar, star, planet, moon, rogue } = fixture();
    let entries = getRenderEntries(store.getSnapshot(), "expanded");
    for (const id of [star.id, planet.id, moon.id, rogue.id]) assert.ok(entries.some(entry => entry.entity.id === id));
    store.updateEntity(stellar.id, { primaryObjectIds: [planet.id, moon.id], displayMode: "primary" });
    entries = getRenderEntries(store.getSnapshot(), "expanded");
    const proxies = entries.filter(entry => entry.selectionId === stellar.id);
    assert.deepEqual(new Set(proxies.map(entry => entry.entity.id)), new Set([planet.id, moon.id]));
    assert.equal(entries.some(entry => entry.entity.id === star.id), false);
    assert.ok(entries.some(entry => entry.entity.id === rogue.id));
    store.updateEntity(stellar.id, { displayMode: "expanded" });
    assert.ok(getRenderEntries(store.getSnapshot(), "primary").some(entry => entry.entity.id === star.id));
});

test("collapsed groups use their own symbol until primary bodies are explicitly chosen", () => {
    const { store, stellar, star, planetary, planet, moon, rogue, neighbor } = fixture();
    const representedBy = mode => getRenderEntries(store.getSnapshot(), mode)
        .filter(entry => entry.selectionId === stellar.id).map(entry => entry.entity.id);
    assert.deepEqual(representedBy("primary"), [stellar.id]);
    store.updateEntity(stellar.id, { displayMode: "primary" });
    assert.deepEqual(representedBy("expanded"), [stellar.id]);
    store.updateEntity(stellar.id, { primaryObjectIds: [planet.id, moon.id] });
    assert.deepEqual(new Set(representedBy("expanded")), new Set([planet.id, moon.id]));
    store.updateEntity(stellar.id, { primaryObjectIds: [] });
    assert.deepEqual(representedBy("expanded"), [stellar.id]);
    const collapsed = getRenderEntries(store.getSnapshot(), "expanded");
    assert.ok(collapsed.some(entry => entry.entity.id === rogue.id));
    assert.ok(collapsed.some(entry => entry.entity.id === neighbor.id));
    store.updateEntity(stellar.id, { displayMode: "expanded" });
    const expanded = getRenderEntries(store.getSnapshot(), "primary");
    // The parent expands, while its nested group still follows the global collapsed mode.
    for (const id of [star.id, planetary.id]) assert.ok(expanded.some(entry => entry.entity.id === id));
    assert.ok(!expanded.some(entry => entry.entity.id === stellar.id));
});

test("focus inside a nested group never filters the other celestial objects", () => {
    const { store, local, moonSpace, planetary, star, planet, moon, rogue, neighbor } = fixture();
    const context = createEditingContext(store.getSpace("galaxy"));
    const scene = new THREE.Scene(), selection = createSelectionState();
    const layer = createCelestialLayer(scene, store, context, selection);
    const idsBefore = new Set(layer.getFootprints().map(footprint => footprint.id));
    for (const id of [star.id, planet.id, moon.id, rogue.id, neighbor.id]) assert.ok(idsBefore.has(id));
    context.setSpace(local);
    context.setSpace(moonSpace);
    context.setOrigin(createCoordinateResolver(store.getSnapshot()).positionOf(planetary.id));
    assert.deepEqual(new Set(layer.getFootprints().map(footprint => footprint.id)), idsBefore);
    layer.dispose();
});

test("group/ungroup, physical data and multiple primaries round-trip through undo and JSON", () => {
    const { store, star, planet, stellar } = fixture();
    const selection = createSelectionState(), history = createHistory(store, selection);
    selection.setIds([stellar.id]);
    history.execute("physical properties", () => store.updateEntity(star.id, {
        properties: { massKg: 1e30, luminosityW: 1e26, temperatureK: 5000, radiusKm: 500000, ageYears: 2e9 }
    }));
    history.execute("primaries", () => store.updateEntity(stellar.id, { primaryObjectIds: [star.id, planet.id] }));
    const original = store.getSnapshot();
    history.execute("ungroup", () => store.ungroupCelestialGroups([stellar.id]));
    history.undo(); assert.deepEqual(store.getSnapshot(), original);
    history.redo(); assert.equal(store.getEntity(stellar.id), null);
    history.undo(); assert.deepEqual(parseProject(serializeProject(store.getSnapshot())), original);
});

test("invalid membership, primary references, properties and coordinate cycles are rejected atomically", () => {
    const { store, stellar, planetary, rogue, star, local } = fixture();
    const original = store.getSnapshot();
    assert.throws(() => store.updateEntity(stellar.id, { parentGroupId: planetary.id }), /Cyclic/);
    assert.throws(() => store.updateEntity(stellar.id, { primaryObjectIds: [rogue.id] }), /descendant/);
    const cyclic = store.getSnapshot();
    cyclic.celestialGroups.find(group => group.id === stellar.id).spaceId = local.id;
    assert.throws(() => validateProject(cyclic), /Cyclic/);
    assert.throws(() => store.updateEntity(star.id, { properties: { ...store.getEntity(star.id).properties, radiusKm: -1 } }), /positive/);
    assert.deepEqual(store.getSnapshot(), original);
});

test("size blend preserves physical and uniform endpoints and interpolates monotonically", () => {
    const settings = createRenderSettings();
    settings.update({ markerPixels: 24 });
    assert.equal(markerDiameter(0.000001, 0.01, settings.get()), 0.24);
    settings.update({ compression: 0 });
    assert.equal(markerDiameter(0.000001, 0.01, settings.get()), 0.000001);
    assert.equal(markerDiameter(null, 0.01, settings.get()), 0.24);
    settings.update({ compression: 0.5 });
    const small = markerDiameter(0.000001, 0.01, settings.get());
    const large = markerDiameter(0.001, 0.01, settings.get());
    assert.ok(small > 0.000001 && small < large && large < 0.24);
    settings.update({ compression: 0 });
    assert.ok(Math.abs(markerDiameter(0.001, 0.01, settings.get()) - 0.001) < 1e-17);
    settings.update({ compression: 1 });
    assert.ok(Math.abs(markerDiameter(0.001, 0.01, settings.get()) - 0.24) < 1e-16);
});

test("grouping selected ancestors once and ungrouping nested containers together preserves positions", () => {
    const { store, stellar, star, planetary, rogue } = fixture();
    const resolver = createCoordinateResolver(store.getSnapshot());
    const positions = new Map(store.getEntities().map(entity => [entity.id, resolver.positionOf(entity.id)]));
    const group = store.groupEntities([stellar.id, star.id, rogue.id]);
    assert.equal(store.getEntity(star.id).parentGroupId, stellar.id);
    assert.equal(store.getEntity(stellar.id).parentGroupId, group.id);
    assert.equal(store.getEntity(rogue.id).parentGroupId, group.id);
    store.ungroupCelestialGroups([stellar.id, planetary.id]);
    const after = createCoordinateResolver(store.getSnapshot());
    for (const entity of store.getEntities().filter(entity => positions.has(entity.id))) {
        closePosition(after.positionOf(entity.id), positions.get(entity.id));
    }
});

test("deleting group contents safely rebases independent objects using its nested coordinate spaces", () => {
    const { store, stellar, local, moonSpace, rogue } = fixture();
    const independent = store.addCelestialObject("Independent body", "smallBody", { x: 100, y: 50, z: 0 }, moonSpace.id);
    const expected = createCoordinateResolver(store.getSnapshot()).positionOf(independent.id);
    store.removeEntities([stellar.id]);
    assert.equal(store.getSpace(local.id), null);
    assert.equal(store.getSpace(moonSpace.id), null);
    assert.equal(store.getCelestialObjects().length, 2);
    assert.ok(store.getEntity(rogue.id));
    assert.equal(store.getEntity(independent.id).spaceId, "galaxy");
    closePosition(createCoordinateResolver(store.getSnapshot()).positionOf(independent.id), expected);
});
