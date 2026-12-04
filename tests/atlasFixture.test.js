import test from 'node:test';
import assert from 'node:assert/strict';
import { createAtlasFixture } from '../test/atlas-baseline/fixture.js';
import { cameraPoses, cameraPaths, sampleCameraPath, createFixtureLayout } from '../test/atlas-baseline/cameras.js';
import { validateProject, serializeProject, parseProject } from '../scripts/projectData.js';
import { sampleChannels } from '../libraries/galaxy/operators.js';
import { readLayout } from '../libraries/blender-workspace/layout.js';

test('atlas fixture is deterministic, independent and survives the real project save/open contract', () => {
    const a = createAtlasFixture(), b = createAtlasFixture();
    assert.deepEqual(a, b);
    assert.deepEqual(parseProject(serializeProject(a.project)), a.project);
    assert.deepEqual(validateProject(a.project), a.project);
    a.project.celestialObjects[0].position.x = 1e9;
    a.metadata.labels.landmark.importance = 0;
    assert.deepEqual(createAtlasFixture(), b);
});

test('atlas fixture covers sparse/dense labels with future intent kept outside saved project data', () => {
    const { project, metadata } = createAtlasFixture();
    assert.equal(project.celestialObjects.length, 281);
    const entities = [...project.celestialGroups, ...project.celestialObjects];
    const ids = new Set(entities.map(entity => entity.id));
    assert.equal(ids.size, entities.length);
    assert.equal(project.celestialObjects.filter(e => e.id.startsWith('dense-')).length, 240);
    assert.equal(project.celestialObjects.filter(e => e.id.startsWith('sparse-')).length, 36);
    assert.ok(project.celestialObjects.some(e => e.name.includes('α')));
    assert.ok(project.celestialObjects.some(e => e.name.includes('北')));
    assert.ok(project.celestialObjects.some(e => e.name.length > 30));
    for (const id of Object.keys(metadata.labels)) assert.ok(ids.has(id));
    assert.ok(metadata.labels.landmark.importance > metadata.labels['dense-0'].importance);
    for (const path of metadata.paths) for (const id of path.endpointIds) assert.ok(ids.has(id));
    for (const id of metadata.selectedIds) assert.ok(ids.has(id));
    assert.deepEqual(metadata.regions.map(r => r.geometry), ['planar', 'spherical', 'volume']);
    assert.ok(!('metadata' in project));
    assert.ok(entities.every(e => !('importance' in e) && !('atlas' in e)));
});

test('atlas galaxy fixture retains real independent dust/emission channels through validation', () => {
    const { project } = createAtlasFixture(), recipe = project.celestialGroups[0].galaxy;
    assert.equal(recipe.version, 2);
    const dust = sampleChannels(recipe, [0.38, 0, 0]);
    const emission = sampleChannels(recipe, [-0.25, 0.03, 0.2]);
    assert.ok(dust.dust > 0.79);
    assert.ok(emission.emission >= 0.6);
    assert.equal(sampleChannels(recipe, [-0.8, 0, -0.8]).dust, 0);
    assert.equal(project.celestialGroups[1].galaxy.version, 1);
});

test('atlas camera paths have reproducible endpoints and never cross their look target', () => {
    for (const [name, path] of Object.entries(cameraPaths)) {
        assert.deepEqual(sampleCameraPath(name, 0), cameraPoses[path.poses[0]]);
        assert.deepEqual(sampleCameraPath(name, 1), cameraPoses[path.poses.at(-1)]);
        for (let i = 0; i <= 200; i++) {
            const pose = sampleCameraPath(name, i / 200);
            assert.ok([...pose.position, ...pose.target].every(Number.isFinite));
            assert.ok(Math.hypot(...pose.position.map((n, axis) => n - pose.target[axis])) > 1000);
        }
    }
    assert.throws(() => sampleCameraPath('unknown', 0));
    assert.throws(() => sampleCameraPath('toString', 0));
    for (const value of [-1, 2, NaN, Infinity]) assert.throws(() => sampleCameraPath('approach', value));
    const a = sampleCameraPath('approach', 0); a.position[0] = -1;
    assert.notEqual(cameraPoses.exterior.position[0], -1);
});

test('all named poses produce valid four-window layouts without mutating shared poses', () => {
    for (const pose of Object.values(cameraPoses)) {
        const layout = createFixtureLayout(pose);
        assert.equal(readLayout(layout).areas.length, 4);
        assert.deepEqual(layout.areas.map(a => a.id), ['top', 'front', 'right', 'map']);
        layout.areas[3].states.map.position[0] = -999999;
        assert.notEqual(pose.position[0], -999999);
    }
});
