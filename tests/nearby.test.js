import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareCatalogImport } from "../test csv data in/catalogImport.js";
import { emptyProject, parseProject, serializeProject } from "../scripts/projectData.js";
import { convertDistance } from "../scripts/units.js";
import { createWorldStore } from "../scripts/worldStore.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createHistory } from "../scripts/history.js";

const read = name => readFile(new URL(`../examples/${name}`, import.meta.url), "utf8");
const csv = await read("nearby-systems.csv");
const project = parseProject(await read("nearby-systems.json"));
const original = JSON.parse(await read("nearby-hyg-source.json"));
const catalog = { name: "HYG Solar-neighborhood sample", release: "4.1" };

test("real nearby catalog imports 13 curated systems with matching JSON and provenance", () => {
    const result = prepareCatalogImport(csv, emptyProject(), catalog);
    assert.equal(result.count, 13);
    assert.equal(result.project.spaces[0].epoch, 2000);
    assert.equal(result.project.spaces[0].frame, "galactic-sun");
    assert.equal(result.project.spaces[0].origin, "Sun");
    for (const saved of project.celestialGroups) {
        const imported = result.project.celestialGroups.find(s => s.source.objectId === saved.source.objectId);
        assert.equal(imported.name, saved.name);
        assert.deepEqual(imported.position, saved.position);
        assert.equal(imported.source.fields.source_url, original.url);
        assert.equal(imported.source.fields.license, "CC BY-SA 4.0");
        assert.equal(imported.source.uncertainty, null);
    }
    assert.equal(project.celestialGroups.filter(s => s.name.includes("Alpha Centauri")).length, 1);
    assert.equal(project.celestialGroups.some(s => s.source.objectId === "70666" || s.source.objectId === "71453"), false);
    assert.deepEqual(parseProject(serializeProject(project)), project);
});

test("rotation and pc-to-ly conversion preserve source XYZ lengths and keep differing catalog distances", () => {
    for (const system of project.celestialGroups) {
        const row = original.records.find(r => r.id === system.source.objectId);
        const position = system.position;
        const distance = Math.hypot(position.x, position.y, position.z);
        const originalLength = row.id === "0" ? 0 : Math.hypot(Number(row.x), Number(row.y), Number(row.z));
        const expected = convertDistance(originalLength, "pc", "ly");
        assert.ok(Math.abs(distance - expected) < 1e-13, `${system.name}: ${distance} vs ${expected}`);
        assert.equal(system.source.fields.hyg_dist_pc, row.dist);
        assert.equal(system.source.fields.hyg_equatorial_x_pc, row.x);
        assert.equal(system.source.fields.hyg_equatorial_y_pc, row.y);
        assert.equal(system.source.fields.hyg_equatorial_z_pc, row.z);
    }
    const sun = project.celestialGroups.find(s => s.name === "Solar System");
    assert.equal(Math.hypot(sun.position.x, sun.position.y, sun.position.z), 0);
    assert.equal(sun.source.fields.hyg_equatorial_x_pc, "0.000005"); // Explicitly retained plotting offset.
    const ross = project.celestialGroups.find(s => s.name === "Ross 248");
    const listedDistance = convertDistance(Number(ross.source.fields.hyg_dist_pc), "pc", "ly");
    assert.ok(Math.abs(Math.hypot(...Object.values(ross.position)) - listedDistance) > 0.01,
        "Known HYG distance/XYZ discrepancy remains visible; importing must not silently rescale the observation");
    const alpha = project.celestialGroups.find(s => s.name === "Alpha Centauri");
    const p = alpha.position;
    const longitude = (Math.atan2(-p.z, p.x) * 180 / Math.PI + 360) % 360;
    const latitude = Math.atan2(p.y, Math.hypot(p.x, p.z)) * 180 / Math.PI;
    assert.ok(Math.abs(longitude - 315.7) < 0.1);
    assert.ok(Math.abs(latitude - (-0.68)) < 0.1);
    assert.ok(p.x > 0 && p.z > 0 && p.y < 0, "Alpha Centauri falls below the local Galactic plane in the correct quadrant");
});

test("real dataset supports import undo/redo, deleting all selected records, and immutable source observations", () => {
    const store = createWorldStore(), selection = createSelectionState();
    const history = createHistory(store, selection);
    const imported = prepareCatalogImport(csv, store.getSnapshot(), catalog);
    history.execute("import", () => { store.replaceProject(imported.project); selection.setIds(imported.ids); });
    const snapshot = store.getSnapshot();
    history.undo(); assert.equal(store.getCelestialGroups().length, 0);
    history.redo(); assert.deepEqual(store.getSnapshot(), snapshot);
    history.execute("delete neighborhood", () => { for (const id of selection.getIds()) store.removeEntities([id]); selection.clear(); });
    assert.equal(store.getCelestialGroups().length, 0);
    history.undo(); assert.deepEqual(store.getSnapshot(), snapshot); assert.equal(selection.getIds().length, 13);
    const alpha = store.getCelestialGroups().find(s => s.name === "Alpha Centauri");
    history.execute("worldbuilding move", () => store.updateEntity(alpha.id, { position: { x: 100, y: 20, z: 30 } }));
    assert.deepEqual(store.getEntity(alpha.id).source, alpha.source);
    history.undo(); assert.deepEqual(store.getSnapshot(), snapshot);
    assert.throws(() => prepareCatalogImport(csv, snapshot, catalog), /duplicate/);
});
