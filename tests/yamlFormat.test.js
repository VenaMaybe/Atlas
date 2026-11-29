import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSceneYAML } from '../scripts/yamlFormat.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { synchronizeOutline } from '../scripts/sceneOutline.js';

const expected = `Locations:
    - name: Heliacal Sphere
      type: [Group, Main]
      info: "Empire's circle of influence"
      contains:
        - name: Noor
          type: [City, Planet]
          info: ""
`;

test('formatter expands outline collections and leaves type tags inline with quoted descriptions', () => {
    const compact = `Locations: [{name: Heliacal Sphere, type: [Group, Main], info: "Empire's circle of influence", contains: [{name: Noor, type: [City, Planet], info: ""}]}]`;
    assert.equal(formatSceneYAML(compact), expected);
    assert.equal(formatSceneYAML(expected), expected);
});

test('adding objects to an empty scene generates block YAML rather than a flow list', () => {
    const store = createWorldStore();
    store.restoreSnapshot(synchronizeOutline(store.getSnapshot()));
    store.addCelestialGroup('First', {x:0,y:0,z:0});
    store.restoreSnapshot(synchronizeOutline(store.getSnapshot()));
    store.addCelestialObject('Second', 'planet', {x:1,y:0,z:0});
    const result = synchronizeOutline(store.getSnapshot());
    assert.ok(result.sceneYAML.startsWith('Locations:\n    - name: First\n'));
    assert.ok(result.sceneYAML.includes('    - name: Second\n      type: [Planet]\n      info: ""'));
    assert.ok(!result.sceneYAML.includes('position:'));
});

test('formatter preserves comments, custom fields and null children and rejects invalid syntax', () => {
    const text = '# lore\nLocations: [{name: Region, type: [Label], info: note, culture: retained, contains: null}]\n';
    const result = formatSceneYAML(text);
    assert.ok(result.includes('# lore'));
    assert.ok(result.includes('info: "note"'));
    assert.ok(result.includes('contains: null'));
    assert.ok(result.includes('culture: retained'));
    assert.throws(() => formatSceneYAML('Locations: ['));
});
