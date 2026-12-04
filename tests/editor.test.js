import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore, GALACTIC_SPACE_ID } from "../scripts/worldStore.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createCelestialLayer } from "../scripts/celestialLayer.js";
import { createCursorController } from "../scripts/cursor.js";
import { createPositionPlacementTool } from "../scripts/positionPlacement.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createMapNavigation } from "../scripts/mapNavigation.js";
import { createGridController, gridDetail, gridRulerTicks, formatGridDistance, chooseRulerUnit, gridScaleForUnit, rulerTransition } from "../scripts/gridController.js";
import { createMapGrid, footprintSizePixels, footprintPickSizePixels, markerStyles, gridAppearance } from "../scripts/visualAssets.js";
import { worldUnitsPerPixel } from "../scripts/screenSize.js";
import { createFloorPointer } from "../scripts/floorPointer.js";
import { convertDistance } from "../scripts/units.js";
import { createCelestialVisual } from "../scripts/celestialVisual.js";
import { createRenderSettings } from "../scripts/renderSettings.js";
import { updateCameraClipping } from "../scripts/cameraClipping.js";
import { readFileSync } from 'node:fs';

test("pointer steps and screen-size conversion stay stable across extreme clipping ranges", () => {
    const origin = new THREE.Vector3(10, 2, -3);
    const distance = convertDistance(200, "km", "ly");
    const perspective = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    perspective.setViewOffset(1000, 800, 100, 50, 500, 400);
    const ortho = new THREE.OrthographicCamera(-distance, distance, distance, -distance, 0.1, 100);
    const pointer = createFloorPointer();
    const canvas = { clientHeight: 500 };
    for (const camera of [perspective, ortho]) {
        camera.position.copy(origin).add(new THREE.Vector3(0, distance, distance));
        camera.lookAt(origin);
        camera.zoom = 1.3;
        camera.updateProjectionMatrix();
        const baseline = Array.from({ length: 21 }, (_, index) => pointer.intersect(camera,
            new THREE.Vector2((index - 10) / 250, 0), origin, new THREE.Vector3()));
        const pixelSize = worldUnitsPerPixel(camera, canvas, origin);
        for (const [near, far] of [[1e-30, 1e9], [1e-24, 1e15], [0.01, 100]]) {
            camera.near = near; camera.far = far; camera.updateProjectionMatrix();
            let lastX = -Infinity;
            for (let index = 0; index < baseline.length; index++) {
                const hit = pointer.intersect(camera, new THREE.Vector2((index - 10) / 250, 0), origin, new THREE.Vector3());
                assert.ok(hit.x > lastX, `each pixel moves at ${near}–${far}`);
                assert.ok(hit.distanceTo(baseline[index]) < 1e-14);
                lastX = hit.x;
            }
            assert.ok(Math.abs(worldUnitsPerPixel(camera, canvas, origin) / pixelSize - 1) < 1e-12);
        }
    }
});

test("far clipping includes the entire zoom-scaled grid at 500 ly and beyond", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace("galaxy"));
    const scene = new THREE.Scene();
    const grid = createMapGrid();
    context.frame.add(grid); scene.add(context.frame);
    const controller = createGridController(grid, context);
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
    for (const distance of [500, 5000, 500000]) {
        camera.position.set(0, distance, distance);
        camera.lookAt(0, 0, 0);
        const view = { camera, renderer: { domElement: { clientHeight: 500 } } };
        controller.prepareForView(view);
        updateCameraClipping(scene, camera, new THREE.Vector3());
        const forward = camera.getWorldDirection(new THREE.Vector3());
        for (const x of [-1, 1]) for (const z of [-1, 1]) {
            const point = new THREE.Vector3(x, 0, z).applyMatrix4(grid.matrixWorld);
            const depth = point.sub(camera.position).dot(forward);
            if (depth > 0) assert.ok(depth < camera.far);
        }
        assert.ok(Number.isFinite(camera.far));
    }
    controller.dispose();
});

test('free orthographic clipping retains the grid on both sides of the eye when zoomed out', () => {
    const scene=new THREE.Scene(),grid=createMapGrid();grid.scale.setScalar(15000);scene.add(grid);
    const camera=new THREE.OrthographicCamera(-15000,15000,15000,-15000,.1,1000);
    const target=new THREE.Vector3(0,0,0);
    for (const y of [-70,70]) {
        camera.position.set(70,y,40);camera.lookAt(target);
        const before=camera.position.clone();
        updateCameraClipping(scene,camera,target);
        assert.ok(camera.near<0,'the column extends behind the orthographic eye');
        const forward=camera.getWorldDirection(new THREE.Vector3());
        for (const x of [-1,1]) for (const z of [-1,1]) {
            const point=new THREE.Vector3(x,0,z).applyMatrix4(grid.matrixWorld);
            const depth=point.sub(camera.position).dot(forward);
            assert.ok(depth>camera.near && depth<camera.far,'every grid corner stays in the depth range');
        }
        assert.deepEqual(camera.position,before,'fitting depth does not pan or zoom the camera');
    }
    grid.geometry.dispose();grid.material.dispose();
});

test("near/far planes retain a close moon and a remote system without changing camera navigation", () => {
    const scene = new THREE.Scene();
    const origin = new THREE.Vector3(3, 2, 1);
    const km = convertDistance(1, "km", "ly");
    const moon = new THREE.Mesh(new THREE.SphereGeometry(10 * km), new THREE.MeshBasicMaterial());
    moon.position.copy(origin);
    const remote = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial());
    const grid = createMapGrid(); grid.scale.setScalar(5000); scene.add(grid);
    remote.position.copy(origin).add(new THREE.Vector3(0, -5000, 0));
    scene.add(moon, remote);
    for (const camera of [new THREE.PerspectiveCamera(60, 1, 0.1, 100),
        new THREE.OrthographicCamera(-1000 * km, 1000 * km, 1000 * km, -1000 * km, 0.1, 100)]) {
        camera.position.copy(origin).add(new THREE.Vector3(0, 500 * km, 0));
        camera.up.set(0, 0, -1); camera.lookAt(origin);
        const before = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), zoom: camera.zoom };
        updateCameraClipping(scene, camera, origin);
        assert.ok(camera.near < 490 * km);
        assert.ok(camera.far > 5001);
        assert.ok(Number.isFinite(camera.near) && Number.isFinite(camera.far));
        assert.deepEqual(camera.position, before.position);
        assert.deepEqual(camera.quaternion.toArray(), before.quaternion.toArray());
        assert.equal(camera.zoom, before.zoom);
        const wideFar = camera.far;
        remote.visible = false;
        grid.visible = false;
        updateCameraClipping(scene, camera, origin);
        assert.ok(camera.far < wideFar / 1000);
        remote.visible = true;
        grid.visible = true;
    }
    grid.geometry.dispose(); grid.material.dispose();
    moon.geometry.dispose(); moon.material.dispose();
    remote.geometry.dispose(); remote.material.dispose();
});

test('a ground bound crossing the saved camera does not collapse its near plane', () => {
    const snapshot = JSON.parse(readFileSync(new URL('./fixtures/group-marker-camera.json', import.meta.url), 'utf8'));
    const saved = snapshot.layout.areas.find(area => area.states.map?.projection === 'perspective').states.map;
    const scene = new THREE.Scene();
    const grid = createMapGrid(); scene.add(grid);
    const camera = new THREE.PerspectiveCamera(75, 678 / 995, 0.1, 1000);
    const target = new THREE.Vector3(...saved.target);
    const offset = new THREE.Vector3(...saved.position).sub(target);
    for (const factor of [0.5, 1, 2, 4]) {
        grid.scale.setScalar(20 * factor);
        camera.position.copy(target).addScaledVector(offset, factor); camera.lookAt(target);
        updateCameraClipping(scene, camera, target);
        assert.ok(camera.near >= offset.length() * factor * 1e-7, 'near stays above machine-epsilon distances');
        assert.ok(Math.fround(camera.projectionMatrix.elements[10]) < -1, 'float32 projection retains a distinct clipping range');
        assert.ok(camera.far > camera.position.distanceTo(target));
    }
    grid.geometry.dispose(); grid.material.dispose();
});

test("ruler display units follow physical zoom scale with stable switching thresholds", () => {
    const pixels = interval => interval / 80;
    assert.equal(chooseRulerUnit(pixels(1), "ly"), "ly");
    assert.equal(chooseRulerUnit(pixels(0.01), "ly", "ly"), "ly");
    assert.equal(chooseRulerUnit(pixels(0.0099), "ly", "ly"), "au");
    assert.equal(chooseRulerUnit(pixels(0.012), "ly", "ly"), "ly");
    assert.equal(chooseRulerUnit(pixels(0.012), "ly", "au"), "au");
    assert.equal(chooseRulerUnit(pixels(0.0151), "ly", "au"), "ly");
    assert.equal(chooseRulerUnit(pixels(0.01), "au", "au"), "au");
    assert.equal(chooseRulerUnit(pixels(0.0099), "au", "au"), "km");
    assert.equal(chooseRulerUnit(pixels(0.012), "au", "km"), "km");
    assert.equal(chooseRulerUnit(pixels(0.0151), "au", "km"), "au");
    assert.equal(chooseRulerUnit(pixels(1), "km", "ly"), "km");
    // Equivalent physical scale chooses the same units regardless of the stored unit.
    for (const unit of ["ly", "pc", "au", "km"]) {
        assert.equal(chooseRulerUnit(convertDistance(pixels(1), "au", unit), unit), "au");
    }
});

test("ruler unit conversion changes text without moving ticks or changing their opacity", () => {
    const detail = gridDetail(0.002);
    const inAU = gridRulerTicks(detail, "au");
    const inKm = gridRulerTicks(detail, "au", "km");
    assert.ok(inKm.length > 0);
    for (let index = 0; index < inAU.length; index++) {
        const first = inAU[index], second = inKm[index];
        assert.equal(second.distance, first.distance);
        assert.equal(second.axis, first.axis);
        assert.equal(second.opacity, first.opacity);
        assert.equal(second.text, formatGridDistance(convertDistance(first.distance, "au", "km"), "km"));
    }
});

test("AU and km scales put round labels at their true converted positions", () => {
    for (const [interval, from, display, multiple] of [[0.09, "ly", "au", 1000], [9000, "km", "km", 1000]]) {
        const pixel = interval / 80;
        const detail = gridScaleForUnit(pixel, from, display);
        const ticks = gridRulerTicks(detail, from, display);
        assert.ok(ticks.length > 0);
        for (const tick of ticks) {
            const value = Number(tick.text.split(" ")[0]);
            assert.equal(Math.abs(value % multiple), 0);
            assert.ok(Math.abs(convertDistance(tick.distance, from, display) - value) < 1e-7);
        }
        assert.ok(Math.abs(detail.radius / pixel - gridAppearance.radiusPixels) < 1e-8);
    }
    const detail = gridScaleForUnit(0.09 / 80, "ly", "au");
    assert.ok(gridRulerTicks(detail, "ly", "au").some(tick => tick.text === "5000 AU"));
});

test("unit changes crossfade over time and keep the initial scale fully visible", () => {
    const initial = rulerTransition(undefined, "ly", 0);
    assert.equal(rulerTransition(initial, "ly", 10).blend, 1);
    const start = rulerTransition(initial, "au", 100);
    assert.equal(start.blend, 0);
    assert.equal(start.fromUnit, "ly");
    const middle = rulerTransition(start, "au", 100 + gridAppearance.unitTransitionMs / 2);
    assert.equal(middle.blend, 0.5);
    const end = rulerTransition(middle, "au", 100 + gridAppearance.unitTransitionMs);
    assert.equal(end.blend, 1);
    assert.equal(end.fromUnit, "au");
    const km = rulerTransition(end, "km", 1000);
    assert.equal(km.fromUnit, "au");
    assert.equal(km.toUnit, "km");
    assert.equal(km.blend, 0);
});

test("group triangles stay hollow, face each camera and keep their preset size throughout the body-size blend", () => {
    const store = createWorldStore();
    const group = store.addCelestialGroup("Triangle group", { x: 0, y: 2, z: 0 });
    const visual = createCelestialVisual(group);
    const size = markerStyles.celestialGroup.sizePixels;
    const settings = createRenderSettings();
    const canvas = { clientHeight: 500 };
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    ortho.position.set(0, 20, 0); ortho.up.set(0, 0, -1); ortho.lookAt(0, 0, 0);
    const perspective = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    perspective.position.set(6, 5, 10); perspective.lookAt(0, 2, 0);
    for (const camera of [ortho, perspective, ortho]) {
        for (const compression of [1, 0, 0.5]) {
            settings.update({ compression });
            visual.scaleForView({ camera, renderer: { domElement: canvas } }, settings, "ly");
            const units = worldUnitsPerPixel(camera, canvas, new THREE.Vector3(0, 2, 0));
            assert.ok(Math.abs(visual.marker.scale.x / units - size) < 1e-10);
            assert.ok(visual.marker.quaternion.angleTo(camera.quaternion) < 1e-7);
        }
    }
    // Check the actual outline surface: the center is a hole, and an edge is solid.
    const marker = visual.marker.clone();
    marker.position.set(0, 0, 0); marker.quaternion.identity(); marker.scale.setScalar(size);
    marker.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    assert.equal(ray.intersectObject(marker).length, 0);
    ray.ray.origin.y = size * 2 / 3;
    assert.ok(ray.intersectObject(marker).length > 0);
    marker.geometry.computeBoundingBox();
    const height = marker.geometry.boundingBox.max.y - marker.geometry.boundingBox.min.y;
    assert.ok(Math.abs(height * size - (size + 1.5 * markerStyles.celestialGroup.borderPixels)) < 1e-5);
    visual.dispose();
});

test("planetary-scale pointer rays retain individual mouse steps far from the project origin", () => {
    const origin = new THREE.Vector3(10, 2, -3);
    const distance = convertDistance(200, "km", "ly");
    const camera = new THREE.PerspectiveCamera(60, 1, distance * 0.0001, 100);
    camera.position.copy(origin).add(new THREE.Vector3(0, distance, distance));
    camera.lookAt(origin);
    const pointer = createFloorPointer();
    let previous = -Infinity;
    // 1 CSS-pixel steps in a 500-pixel view, where unprojecting in absolute
    // coordinates would round the near-plane point back onto the camera.
    for (let pixel = -10; pixel <= 10; pixel++) {
        const hit = pointer.intersect(camera, new THREE.Vector2(pixel / 250, 0), origin, new THREE.Vector3());
        assert.ok(hit);
        assert.ok(hit.x > previous, `pixel ${pixel} must move the cursor`);
        assert.equal(hit.y, origin.y);
        const expectedOffset = pixel / 250 * camera.position.distanceTo(origin) * Math.tan(Math.PI / 6);
        assert.ok(Math.abs(hit.x - origin.x - expectedOffset) < 5e-15);
        previous = hit.x;
    }
    const ortho = new THREE.OrthographicCamera(-distance, distance, distance, -distance, 1e-15, 100);
    ortho.position.copy(origin).add(new THREE.Vector3(0, 20, 0));
    ortho.up.set(0, 0, -1); ortho.lookAt(origin);
    const left = pointer.intersect(ortho, new THREE.Vector2(-0.01, 0), origin, new THREE.Vector3());
    const right = pointer.intersect(ortho, new THREE.Vector2(0.01, 0), origin, new THREE.Vector3());
    assert.ok(right.x > left.x);
});

test("a body behind the camera cannot leave its footprint at another view's scale or height", () => {
    const store = createWorldStore();
    const record = store.addCelestialObject("High body", "planet", { x: 0, y: 1000, z: 0 });
    const visual = createCelestialVisual(record);
    visual.setSelected(true);
    const settings = createRenderSettings();
    const canvas = { clientHeight: 500 };
    const wide = new THREE.OrthographicCamera(-1e6, 1e6, 1e6, -1e6, 0.1, 1e8);
    wide.position.set(0, 2000, 0); wide.lookAt(0, 0, 0);
    visual.scaleForView({ camera: wide, renderer: { domElement: canvas } }, settings, "ly");
    const previousScale = visual.footprint.scale.x;
    const close = new THREE.PerspectiveCamera(60, 1, 0.0001, 10000);
    close.position.set(0, 2, 5); close.lookAt(0, 0, 0);
    visual.scaleForView({ camera: close, renderer: { domElement: canvas } }, settings, "ly");
    assert.equal(visual.marker.visible, false);
    assert.equal(visual.footprint.visible, true);
    assert.ok(visual.footprint.scale.x < previousScale / 10000);
    assert.ok(visual.footprint.position.y < 0.01);
    close.lookAt(0, 3, 10);
    visual.scaleForView({ camera: close, renderer: { domElement: canvas } }, settings, "ly");
    assert.equal(visual.footprint.visible, false);
    close.lookAt(0, 0, 0);
    visual.scaleForView({ camera: close, renderer: { domElement: canvas } }, settings, "ly");
    assert.equal(visual.footprint.visible, true);
    visual.dispose();
});

test("focusing recenters the circular grid and editing floor while retaining camera zoom", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    const grid = createMapGrid();
    context.frame.add(grid);
    const drawing = createGridController(grid, context);
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.01, 1000);
    camera.position.set(0, 50, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.zoom = 40;
    camera.updateProjectionMatrix();
    const view = { camera, renderer: { domElement: { clientHeight: 500 } }, controls: {
        target: new THREE.Vector3(), update() {}, saveState() {}, reset() {}
    } };
    const navigation = createMapNavigation([view], context);
    const before = store.getSnapshot();
    for (const position of [{ x: 100, y: 20, z: 50 }, { x: -3, y: -8, z: 4 }]) {
        navigation.focusAt(position);
        drawing.prepareForView(view);
        context.frame.updateMatrixWorld(true);
        assert.deepEqual(grid.getWorldPosition(new THREE.Vector3()).toArray(), Object.values(position));
        assert.equal(context.getPlane().distanceToPoint(new THREE.Vector3(...Object.values(position))), 0);
        assert.equal(camera.zoom, 40);
        const cellWorld = grid.getWorldScale(new THREE.Vector3()).x;
        const cellPixels = cellWorld / worldUnitsPerPixel(camera, view.renderer.domElement, context.getOrigin());
        assert.ok(Math.abs(cellPixels - 500) < 1e-8);
    }
    assert.deepEqual(store.getSnapshot(), before);
    grid.geometry.dispose(); grid.material.dispose();
});

test("grid stays readable per view across AU/km spaces without changing coordinate conversions", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    const grid = createMapGrid();
    context.frame.add(grid);
    const drawing = createGridController(grid, context);
    const camera = new THREE.PerspectiveCamera(60, 1, 1e-24, 1000);
    const view = { camera, renderer: { domElement: { clientHeight: 500 } } };
    for (const unit of ["ly", "au", "km"]) {
        context.setSpace(store.addSpace(`Test ${unit}`, unit));
        context.setGridSpacing(100000);
        context.setOrigin({ x: 3, y: 0, z: 1 });
        for (const depth of [context.unitScale * 100, context.unitScale * 100000]) {
            camera.position.copy(context.getOrigin()).add(new THREE.Vector3(0, depth, depth));
            camera.lookAt(context.getOrigin());
            const localBefore = context.toWorld({ x: 1, y: 2, z: 3 });
            drawing.prepareForView(view);
            context.frame.updateMatrixWorld(true);
            const units = worldUnitsPerPixel(camera, view.renderer.domElement, context.getOrigin());
            const pixels = grid.getWorldScale(new THREE.Vector3()).x / units;
            assert.ok(Math.abs(pixels - 500) < 1e-8, `${unit}: ${pixels} pixels radius`);
            assert.deepEqual(context.toWorld({ x: 1, y: 2, z: 3 }), localBefore);
        }
    }
    grid.geometry.dispose(); grid.material.dispose();
});

test("grid subdivision handoffs preserve existing lines and fade new ones continuously", () => {
    const boundary = 1 / 80;
    const before = gridDetail(boundary * (1 + 1e-8));
    const after = gridDetail(boundary * (1 - 1e-8));
    assert.ok(Math.abs(before.spacing - 10 * after.spacing) < 1e-12);
    assert.ok(before.fineOpacity > 0.999999);
    assert.ok(after.fineOpacity < 1e-12);
    assert.ok(before.labelOpacity > 0.999999);
    assert.equal(after.labelOpacity, 0);
    assert.ok(Math.abs(before.radius - after.radius) < 1e-6);
    const fading = gridDetail(0.1 / 25);
    assert.ok(fading.fineOpacity > 0 && fading.fineOpacity < 1);
    // The same physical ticks survive a power-of-ten handoff, with no duplicate labels.
    const first = gridRulerTicks(before, "au");
    const second = gridRulerTicks(after, "au");
    const keys = ticks => ticks.map(tick => `${tick.axis}:${tick.text}`).sort();
    assert.deepEqual(keys(first), keys(second));
    assert.equal(new Set(keys(first)).size, first.length);
    assert.ok(first.some(tick => tick.distance < 0 && tick.axis === "z"));
    assert.equal(formatGridDistance(0.0000001, "au"), "1e-7 AU");
    assert.equal(formatGridDistance(0.30000000000000004, "ly"), "0.3 ly");
});

test("footprint picking agrees with the enlarged on-screen rings in both views", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    const scene = new THREE.Scene();
    store.addCelestialObject("Test star", "star", { x: 0, y: 2, z: 0 });
    const layer = createCelestialLayer(scene, store, context, createSelectionState());
    for (const camera of [new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100),
        new THREE.PerspectiveCamera(60, 1, 0.1, 100)]) {
        camera.position.set(0, 20, 20);
        camera.lookAt(0, 0, 0);
        const view = { camera, controls: { target: new THREE.Vector3() }, renderer: { domElement: { clientHeight: 500 } } };
        layer.prepareForView(view);
        const [hit] = layer.getFootprints(view);
        const units = worldUnitsPerPixel(camera, view.renderer.domElement, new THREE.Vector3());
        assert.equal(hit.radius / units, footprintSizePixels / 2);
        assert.equal(hit.pickRadius / units, footprintPickSizePixels / 2);
    }
    layer.dispose();
});

test("store edits notify independently copied records and export only plain data", () => {
    const store = createWorldStore();
    const changes = [];
    store.subscribe(change => { if (change.entity) change.entity.position.x = 999; });
    const unsubscribe = store.subscribe(change => changes.push(change));
    const input = { x: 3, y: 4, z: 5 };
    const system = store.addCelestialGroup("Eidolon", input);
    input.x = 100;
    system.position.x = 200;
    assert.equal(store.getEntity(system.id).position.x, 3);
    assert.equal(changes[0].entity.position.x, 3);
    store.updateEntity(system.id, { name: "Eidolon II", position: { x: 6, y: 7, z: 8 } });
    assert.equal(store.getEntity(system.id).name, "Eidolon II");
    const snapshot = JSON.parse(JSON.stringify(store.getSnapshot()));
    assert.equal(snapshot.spaces[0].unit, "ly");
    assert.deepEqual(snapshot.celestialGroups[0].position, { x: 6, y: 7, z: 8 });
    assert.equal(store.removeEntities([system.id]), 1);
    assert.equal(store.getCelestialGroups().length, 0);
    assert.deepEqual(changes.map(change => change.type), ["entity-added", "entity-updated", "entity-removed"]);
    unsubscribe();
    store.addCelestialGroup("Unobserved", { x: 0, y: 0, z: 0 });
    assert.equal(changes.length, 3);
});

test("coordinate-space membership is explicit and invalid edits do not change the world", () => {
    const store = createWorldStore();
    assert.throws(() => store.addCelestialGroup("Invalid", { x: NaN, y: 0, z: 0 }), /finite/);
    assert.throws(() => store.addCelestialGroup("Invalid", { x: 0, y: 0, z: 0 }, "missing"), /Unknown/);
    const parent = store.addCelestialGroup("Binary system", { x: 0, y: 0, z: 0 });
    const space = store.addSpace("Local contents", "au", parent.id);
    assert.equal(space.parentGroupId, parent.id);
    assert.equal(store.getCelestialGroups(space.id).length, 0);
    assert.equal(store.getCelestialGroups(GALACTIC_SPACE_ID).length, 1);
    assert.throws(() => store.updateEntity(parent.id, { position: { x: Infinity, y: 0, z: 0 } }), /finite/);
    assert.equal(store.getEntity(parent.id).position.x, 0);
    assert.equal(store.removeEntities([parent.id]), 1);
    assert.equal(store.getSpace(space.id), null);
});

test("changing editing origin moves the plane and stems, never the stored world positions", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    const scene = new THREE.Scene();
    const layer = createCelestialLayer(scene, store, context, createSelectionState());
    store.subscribe(() => layer.refresh());
    const record = store.addCelestialGroup("Anchor", { x: 100, y: 20, z: 50 });
    const visual = scene.children.find(child => child.userData.entityId === record.id);
    context.setOrigin(record.position);
    assert.deepEqual(context.toWorld({ x: 3, y: 2, z: -2 }).toArray(), [103, 22, 48]);
    assert.deepEqual(context.toLocal({ x: 103, y: 22, z: 48 }).toArray(), [3, 2, -2]);
    assert.equal(context.getPlane().distanceToPoint(new THREE.Vector3(100, 20, 50)), 0);
    assert.deepEqual(store.getEntity(record.id).position, record.position);
    scene.updateMatrixWorld(true);
    assert.deepEqual(visual.children[0].getWorldPosition(new THREE.Vector3()).toArray(), [100, 20, 50]);
    store.updateEntity(record.id, { position: { x: 110, y: -3, z: 60 } });
    scene.updateMatrixWorld(true);
    assert.deepEqual(visual.children[0].getWorldPosition(new THREE.Vector3()).toArray(), [110, -3, 60]);
    store.removeEntities([record.id]);
    assert.equal(scene.children.length, 0);
    layer.dispose();
    store.addCelestialGroup("No visual after teardown", { x: 0, y: 0, z: 0 });
    assert.equal(scene.children.length, 0);
});

class Canvas extends EventTarget {
    clientWidth = 200;
    clientHeight = 200;
    captured = new Set();
    getBoundingClientRect() { return { left: 40, top: 60, width: 200, height: 200 }; }
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) {
        this.captured.delete(id);
        send(this, "lostpointercapture", { pointerId: id });
    }
}

function send(target, name, properties = {}) {
    const event = new Event(name, { cancelable: true });
    Object.assign(event, properties);
    target.dispatchEvent(event);
    return event;
}

function setupPlacement(t) {
    const previousWindow = globalThis.window;
    globalThis.window = new EventTarget();
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    context.setOrigin({ x: 100, y: 20, z: 50 });
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    camera.position.set(100, 70, 50);
    camera.up.set(0, 0, -1);
    camera.lookAt(100, 20, 50);
    const views = [true, false].map(enabled => ({
        camera, renderer: { domElement: new Canvas() }, controls: { enabled }
    }));
    const cursor = createCursorController(scene, views, context);
    const committed = [];
    const tool = createPositionPlacementTool({
        scene, views, cursor, context, onConfirm: position => committed.push(position)
    });
    t.after(() => {
        tool.dispose();
        cursor.dispose();
        globalThis.window = previousWindow;
    });
    const canvas = views[0].renderer.domElement;
    const down = (pointerId = 1) => send(canvas, "pointerdown", {
        button: 2, pointerId, clientX: 140, clientY: 160
    });
    const up = (pointerId = 1) => send(canvas, "pointerup", { button: 2, pointerId });
    return { scene, context, views, cursor, tool, committed, canvas, down, up };
}

test("fresh right-click hit + wheel + release commits once at a nonzero origin", t => {
    const fixture = setupPlacement(t);
    const { down, up, canvas, views, tool, committed } = fixture;
    down(); // No preceding mousemove: the click itself must determine the footprint.
    assert.equal(tool.isActive(), true);
    assert.equal(views[0].controls.enabled, false);
    const wheel = send(canvas, "wheel", { deltaY: -100, deltaMode: 0, shiftKey: false });
    assert.equal(wheel.defaultPrevented, true);
    up(99); // A different pointer cannot confirm this operation.
    assert.equal(committed.length, 0);
    up();
    assert.equal(committed.length, 1);
    assert.ok(Math.abs(committed[0].x - 100) < 1e-9);
    assert.ok(Math.abs(committed[0].y - 25) < 1e-9);
    assert.ok(Math.abs(committed[0].z - 50) < 1e-9);
    assert.equal(tool.isActive(), false);
    assert.equal(views[0].controls.enabled, true);
    assert.equal(views[1].controls.enabled, false); // Restore, do not blindly enable everything.
    up();
    assert.equal(committed.length, 1);
    assert.equal(send(canvas, "wheel", { deltaY: 100 }).defaultPrevented, false);
});

test("placement wheel follows orthographic zoom, canvas height and Shift precision, not grid spacing", t => {
    const { down, up, canvas, views, committed, context } = setupPlacement(t);
    context.setGridSpacing(100);
    for (const [zoom, pixels, shift, delta, mode, expected] of [
        [1, 200, false, -100, 0, 5],
        [10, 200, false, -100, 0, 0.5],
        [10, 200, true, -100, 0, 0.05],
        [1, 400, false, -100, 0, 2.5],
        [1, 200, false, -6.25, 1, 5],
        [1, 200, false, -0.5, 2, 5]
    ]) {
        views[0].camera.zoom = zoom;
        views[0].camera.updateProjectionMatrix();
        canvas.clientHeight = pixels;
        down();
        const startHeight = committed.length;
        send(canvas, "wheel", { deltaY: delta, deltaMode: mode, shiftKey: shift });
        up();
        assert.equal(committed.length, startHeight + 1);
        assert.ok(Math.abs(committed.at(-1).y - 20 - expected) < 1e-9);
    }
});

test("placement wheel follows perspective depth and field of view", t => {
    const { down, up, canvas, views, committed } = setupPlacement(t);
    for (const [depth, fov] of [[100, 60], [10, 60], [10, 30]]) {
        const camera = new THREE.PerspectiveCamera(fov, 1, 0.01, 1000);
        camera.position.set(100, 20 + depth / Math.SQRT2, 50 + depth / Math.SQRT2);
        camera.lookAt(100, 20, 50);
        views[0].camera = camera;
        down();
        send(canvas, "wheel", { deltaY: -100, deltaMode: 0, shiftKey: false });
        up();
        const expected = 50 * (2 * depth * Math.tan(fov * Math.PI / 360)) / 200;
        assert.ok(Math.abs(committed.at(-1).y - 20 - expected) < 1e-9);
    }
});

test("Escape cancels and releasing the button afterwards never commits", t => {
    const { down, up, canvas, tool, committed } = setupPlacement(t);
    down();
    send(canvas, "wheel", { deltaY: -100, deltaMode: 0, shiftKey: true });
    send(window, "keydown", { key: "Escape" });
    assert.equal(tool.isActive(), false);
    assert.equal(canvas.hasPointerCapture(1), false);
    up();
    assert.equal(committed.length, 0);
});

test("lost capture, context change, and disposal cancel safely and unregister input", t => {
    const { down, up, canvas, context, tool, committed } = setupPlacement(t);
    down();
    canvas.releasePointerCapture(1);
    assert.equal(tool.isActive(), false);
    down();
    context.setOrigin({ x: 0, y: -10, z: 0 });
    up();
    assert.equal(committed.length, 0);
    down();
    tool.dispose();
    assert.equal(tool.isActive(), false);
    down();
    up();
    assert.equal(committed.length, 0);
});
