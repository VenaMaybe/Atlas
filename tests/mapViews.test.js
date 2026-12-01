import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createMapCamera } from '../scripts/mapEditors.js';
import { createFloorPointer } from '../scripts/floorPointer.js';
import { zoomOrthographicAtPointer } from '../scripts/orthographicZoom.js';
import { createMapNavigation } from '../scripts/mapNavigation.js';
import { createEditingContext } from '../scripts/editingContext.js';
import { emptyProject } from '../scripts/projectData.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createCelestialLayer } from '../scripts/celestialLayer.js';
import { createSelectionState } from '../scripts/selectionState.js';

test('top and side cameras use perpendicular planes and keep pointer zoom anchored', () => {
    const origin = new THREE.Vector3(), pointer = new THREE.Vector2(0.4, -0.3);
    const floor = createFloorPointer();
    for (const [type, plane, normal] of [['top', 'xz', [0, -1, 0]], ['side', 'xy', [0, 0, -1]]]) {
        const camera = createMapCamera(type);
        const controls = new OrbitControls(camera, null);
        controls.enableRotate = false;
        const direction = camera.getWorldDirection(new THREE.Vector3());
        assert.ok(direction.distanceTo(new THREE.Vector3(...normal)) < 1e-10);
        const before = floor.intersect(camera, pointer, origin, new THREE.Vector3(), plane);
        assert.ok(before);
        for (let i = 0; i < 50; i++) {
            zoomOrthographicAtPointer(camera, controls.target, pointer, camera.zoom * 1.1);
            controls.update();
        }
        const after = floor.intersect(camera, pointer, origin, new THREE.Vector3(), plane);
        assert.ok(before.distanceTo(after) < 1e-8);
        assert.equal(plane === 'xy' ? after.z : after.y, 0);
    }
});

test('focus preserves the side viewing direction instead of introducing a top-down offset', () => {
    const context = createEditingContext(emptyProject().spaces[0]);
    const camera = createMapCamera('side'), controls = new OrbitControls(camera, null);
    controls.enableRotate = false;
    const navigation = createMapNavigation([{ camera, controls, plane: 'xy' }], context);
    navigation.focusAt({ x: 4, y: 7, z: -5 });
    assert.equal(camera.position.x, controls.target.x);
    assert.ok(Math.abs(camera.position.y - controls.target.y) < 1e-10);
    assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-10);
});

test('side picking and selection indicators project Y rather than the top-view Z coordinate', () => {
    const store = createWorldStore(), context = createEditingContext(store.getSnapshot().spaces[0]);
    const entity = store.addCelestialObject('High planet', 'planet', { x: 2, y: 8, z: 13 });
    const selection = createSelectionState(); selection.setIds([entity.id]);
    const scene = new THREE.Scene(), layer = createCelestialLayer(scene, store, context, selection);
    const camera = createMapCamera('side'), controls = new OrbitControls(camera, null);
    controls.enableRotate = false;
    const view = { camera, controls, plane: 'xy', renderer: { domElement: { clientWidth: 800, clientHeight: 600 } } };
    const [hit] = layer.getFootprints(view);
    assert.equal(hit.x, 2); assert.equal(hit.z, 8);
    layer.prepareForView(view);
    assert.ok(Math.abs(camera.position.y) < 1e-10, 'preparing side view must not move it above the highest body');
    let dot;
    scene.traverse(object => { if (object.userData.role === 'selection-indicator') dot = object; });
    assert.ok(dot.visible);
    assert.equal(dot.rotation.x, 0, 'selection dot faces the side camera');
    layer.dispose();
});
