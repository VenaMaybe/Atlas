import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore, GALACTIC_SPACE_ID } from "../scripts/worldStore.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createSelectionState } from "../scripts/selectionState.js";
import { createCelestialLayer } from "../scripts/celestialLayer.js";
import { createSelectionTool, footprintOverlapsBounds } from "../scripts/selectionTool.js";

class Canvas extends EventTarget {
    clientWidth = 500;
    clientHeight = 500;
    captured = new Set();
    getBoundingClientRect() { return { left: 40, top: 60, width: 500, height: 500 }; }
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) {
        this.captured.delete(id);
        send(this, "lostpointercapture", { pointerId: id });
    }
}

function send(target, type, properties = {}) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, properties);
    target.dispatchEvent(event);
    return event;
}

function setup(t) {
    const previousWindow = globalThis.window;
    globalThis.window = new EventTarget();
    const scene = new THREE.Scene();
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    context.setOrigin({ x: 100, y: 20, z: 50 });
    const selection = createSelectionState();
    const layer = createCelestialLayer(scene, store, context, selection);
    store.subscribe(() => layer.refresh());
    const first = store.addCelestialGroup("High", { x: 99, y: 90, z: 49 });
    const second = store.addCelestialGroup("Below", { x: 102, y: -10, z: 52 });
    const outside = store.addCelestialGroup("Outside", { x: 108, y: 0, z: 58 });
    const otherSpace = store.addSpace("Other space", "ly");
    store.addCelestialGroup("Other-space neighbor", { x: 90, y: 0, z: 40 }, otherSpace.id);
    const top = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    top.position.set(100, 70, 50);
    top.up.set(0, 0, -1);
    top.lookAt(100, 20, 50);
    const perspective = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
    perspective.position.set(110, 35, 65);
    perspective.lookAt(100, 20, 50);
    const views = [top, perspective].map(camera => ({
        camera, renderer: { domElement: new Canvas() }, controls: { enabled: true }
    }));
    let blocked = false;
    const focused = [];
    const tool = createSelectionTool({
        scene, views, context, targets: layer, selection,
        onFocus: id => { focused.push(id); context.setOrigin(store.getEntity(id).position); },
        isBlocked: () => blocked
    });
    const box = scene.children.find(child => child.userData.role === "selection-box");
    const visual = id => scene.children.find(child => child.userData.entityId === id);
    const dot = id => visual(id).children.find(child => child.userData.role === "selection-indicator");

    function position(viewIndex, x, z) {
        const view = views[viewIndex];
        view.camera.updateMatrixWorld();
        const point = new THREE.Vector3(x, context.getOrigin().y, z).project(view.camera);
        return { clientX: 40 + (point.x + 1) * 250, clientY: 60 + (1 - point.y) * 250 };
    }
    function pointer(type, x, z, { view = 0, shift = false, button = 0, pointerId = 1 } = {}) {
        return send(views[view].renderer.domElement, type, {
            ...position(view, x, z), button, pointerId, shiftKey: shift,
            ctrlKey: false, metaKey: false, altKey: false
        });
    }
    function click(x, z, view = 0) {
        pointer("pointerdown", x, z, { view });
        pointer("pointerup", x, z, { view });
    }
    function drag(x1, z1, x2, z2, view = 0) {
        pointer("pointerdown", x1, z1, { shift: true, view });
        pointer("pointermove", x2, z2, { shift: true, view });
        pointer("pointerup", x2, z2, { shift: true, view });
    }
    t.after(() => {
        tool.dispose();
        layer.dispose();
        globalThis.window = previousWindow;
    });
    return { scene, store, context, selection, layer, views, tool, first, second, outside,
        focused, box, dot, pointer, click, drag, setBlocked: value => { blocked = value; } };
}

test("selection state returns copies and does not notify for equivalent membership", () => {
    const selection = createSelectionState();
    let changes = 0;
    selection.subscribe(ids => { changes++; ids.length = 0; });
    selection.setIds(["a", "a", "b"]);
    selection.getIds().push("outside");
    selection.setIds(["b", "a"]);
    assert.deepEqual(selection.getIds(), ["a", "b"]);
    assert.equal(changes, 1);
});

test("single-click selects a ground footprint in either view despite system height", t => {
    const { selection, first, second, click, dot, box } = setup(t);
    click(99, 49);
    assert.deepEqual(selection.getIds(), [first.id]);
    assert.equal(dot(first.id).visible, true);
    assert.equal(dot(second.id).visible, false);
    assert.equal(box.visible, false);
    click(102, 52, 1);
    assert.deepEqual(selection.getIds(), [second.id]);
    assert.equal(dot(first.id).visible, false);
    assert.equal(dot(second.id).visible, true);
    click(95, 45);
    assert.deepEqual(selection.getIds(), []);
});

test('Shift-click toggles membership across views without clearing on press or small pointer motion', t => {
    const { selection, first, second, click, pointer, views } = setup(t);
    click(99, 49);
    pointer('pointerdown', 102, 52, { shift: true, view: 1 });
    assert.deepEqual(selection.getIds(), [first.id]);
    pointer('pointermove', 102.01, 52, { shift: true, view: 1 });
    assert.deepEqual(selection.getIds(), [first.id]);
    pointer('pointerup', 102.01, 52, { shift: true, view: 1 });
    assert.deepEqual(new Set(selection.getIds()), new Set([first.id, second.id]));
    pointer('pointerdown', 99, 49, { shift: true });
    pointer('pointerup', 99, 49, { shift: true });
    assert.deepEqual(selection.getIds(), [second.id]);
    pointer('pointerdown', 95, 45, { shift: true });
    pointer('pointerup', 95, 45, { shift: true });
    assert.deepEqual(selection.getIds(), [second.id]);
    assert.ok(views.every(view => view.controls.enabled));
    click(99, 49);
    assert.deepEqual(selection.getIds(), [first.id]);
});

test("Shift-drag selects overlapping footprints and keeps the box in both views until cleared", t => {
    const { selection, first, second, outside, drag, box, dot, views } = setup(t);
    drag(97, 47, 104, 54);
    assert.deepEqual(new Set(selection.getIds()), new Set([first.id, second.id]));
    assert.equal(dot(first.id).visible, true);
    assert.equal(dot(outside.id).visible, false);
    assert.equal(box.visible, true);
    assert.equal(box.position.y, 20);
    assert.ok(Math.abs(box.scale.x - 7) < 1e-8);
    assert.ok(Math.abs(box.scale.z - 7) < 1e-8);
    assert.ok(views.every(view => view.controls.enabled));
    drag(98, 48, 100, 50, 1);
    assert.deepEqual(selection.getIds(), [first.id]);
    assert.equal(box.visible, true);
    send(window, "keydown", { key: "Escape" });
    assert.deepEqual(selection.getIds(), []);
    assert.equal(box.visible, false);
});

test("rectangle overlap includes a partial ring and excludes a footprint outside the bounds", () => {
    const bounds = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };
    assert.equal(footprintOverlapsBounds({ x: 2.1, z: 1, radius: 0.19 }, bounds), true);
    assert.equal(footprintOverlapsBounds({ x: 2.3, z: 1, radius: 0.19 }, bounds), false);
});

test("Enter focuses exactly one selection; focusing clears the old plane's box", t => {
    const { selection, first, second, focused, click, drag, box, context } = setup(t);
    drag(97, 47, 104, 54);
    send(window, "keydown", { key: "Enter", repeat: false });
    assert.equal(focused.length, 0);
    assert.equal(selection.getIds().length, 2);
    click(first.position.x, first.position.z);
    send(window, "keydown", { key: "Enter", repeat: false });
    assert.deepEqual(focused, [first.id]);
    assert.deepEqual(context.getOrigin().toArray(), [99, 90, 49]);
    assert.deepEqual(selection.getIds(), [first.id]);
    assert.equal(box.visible, false);
    assert.notEqual(first.id, second.id);
});

test("camera navigation preserves selection and its box; actual clicks still replace it", t => {
    const { click, pointer, drag, selection, box, views, tool, first, second, setBlocked } = setup(t);
    click(99, 49);
    pointer("pointerdown", 99, 49);
    pointer("pointermove", 102, 52);
    pointer("pointermove", 99, 49);
    pointer("pointerup", 99, 49);
    assert.deepEqual(selection.getIds(), [first.id]); // Returning to the start still counts as an orbit drag.
    drag(97, 47, 104, 54);
    send(views[0].renderer.domElement, "wheel");
    assert.equal(box.visible, true);
    assert.deepEqual(new Set(selection.getIds()), new Set([first.id, second.id]));
    for (const view of [0, 1]) {
        pointer("pointerdown", 95, 45, { view, button: 1 });
        pointer("pointermove", 96, 46, { view, button: 1 });
        pointer("pointerup", 96, 46, { view, button: 1 });
    }
    send(window, "keydown", { key: " ", code: "Space" });
    send(window, "blur");
    assert.equal(box.visible, true);
    assert.deepEqual(new Set(selection.getIds()), new Set([first.id, second.id]));
    click(95, 45);
    assert.equal(box.visible, false);
    assert.deepEqual(selection.getIds(), []);
    click(99, 49);
    pointer("pointerdown", 99, 49, { button: 2 });
    assert.deepEqual(selection.getIds(), []);
    setBlocked(true);
    drag(97, 47, 104, 54);
    assert.equal(tool.isActive(), false);
    assert.deepEqual(selection.getIds(), []);
    setBlocked(false);
    drag(97, 47, 104, 54);
    send(window, "pointerdown"); // Click outside the canvases.
    assert.deepEqual(selection.getIds(), []);
});

test("Escape during a drag restores control states and deletion removes stale selections", t => {
    const { views, pointer, tool, selection, first, click, store, dot } = setup(t);
    views[1].controls.enabled = false;
    pointer("pointerdown", 97, 47, { shift: true });
    pointer("pointermove", 104, 54, { shift: true });
    assert.equal(tool.isActive(), true);
    send(window, "keydown", { key: "Escape" });
    assert.equal(tool.isActive(), false);
    assert.equal(views[0].controls.enabled, true);
    assert.equal(views[1].controls.enabled, false);
    pointer("pointerup", 104, 54, { shift: true });
    assert.deepEqual(selection.getIds(), []);
    click(99, 49);
    assert.equal(dot(first.id).visible, true);
    store.removeEntities([first.id]);
    assert.deepEqual(selection.getIds(), []);
    tool.dispose();
    click(102, 52);
    assert.deepEqual(selection.getIds(), []);
});
