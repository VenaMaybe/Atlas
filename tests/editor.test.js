import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createWorldStore, GALACTIC_SPACE_ID } from "../scripts/worldStore.js";
import { createEditingContext } from "../scripts/editingContext.js";
import { createSystemLayer } from "../scripts/systemLayer.js";
import { createCursorController } from "../scripts/cursor.js";
import { createPositionPlacementTool } from "../scripts/positionPlacement.js";

test("store edits notify independently copied records and export only plain data", () => {
    const store = createWorldStore();
    const changes = [];
    store.subscribe(change => { if (change.system) change.system.position.x = 999; });
    const unsubscribe = store.subscribe(change => changes.push(change));
    const input = { x: 3, y: 4, z: 5 };
    const system = store.addSystem("Eidolon", input);
    input.x = 100;
    system.position.x = 200;
    assert.equal(store.getSystem(system.id).position.x, 3);
    assert.equal(changes[0].system.position.x, 3);
    store.updateSystem(system.id, { name: "Eidolon II", position: { x: 6, y: 7, z: 8 } });
    assert.equal(store.getSystem(system.id).name, "Eidolon II");
    const snapshot = JSON.parse(JSON.stringify(store.getSnapshot()));
    assert.equal(snapshot.spaces[0].unit, "ly");
    assert.deepEqual(snapshot.systems[0].position, { x: 6, y: 7, z: 8 });
    assert.equal(store.removeSystem(system.id), true);
    assert.equal(store.getSystems().length, 0);
    assert.deepEqual(changes.map(change => change.type), ["system-added", "system-updated", "system-removed"]);
    unsubscribe();
    store.addSystem("Unobserved", { x: 0, y: 0, z: 0 });
    assert.equal(changes.length, 3);
});

test("coordinate-space membership is explicit and invalid edits do not change the world", () => {
    const store = createWorldStore();
    assert.throws(() => store.addSystem("Invalid", { x: NaN, y: 0, z: 0 }), /finite/);
    assert.throws(() => store.addSystem("Invalid", { x: 0, y: 0, z: 0 }, "missing"), /Unknown/);
    const parent = store.addSystem("Binary system", { x: 0, y: 0, z: 0 });
    const space = store.addSpace("Local contents", "au", parent.id);
    assert.equal(space.parentSystemId, parent.id);
    assert.equal(store.getSystems(space.id).length, 0);
    assert.equal(store.getSystems(GALACTIC_SPACE_ID).length, 1);
    assert.throws(() => store.removeSystem(parent.id), /internal coordinate space/);
    assert.throws(() => store.updateSystem(parent.id, { position: { x: Infinity, y: 0, z: 0 } }), /finite/);
    assert.equal(store.getSystem(parent.id).position.x, 0);
});

test("changing editing origin moves the plane and stems, never the stored world positions", () => {
    const store = createWorldStore();
    const context = createEditingContext(store.getSpace(GALACTIC_SPACE_ID));
    const scene = new THREE.Scene();
    const layer = createSystemLayer(scene, store, context);
    const record = store.addSystem("Anchor", { x: 100, y: 20, z: 50 });
    const visual = scene.children.find(child => child.userData.systemId === record.id);
    context.setOrigin(record.position);
    assert.deepEqual(context.toWorld({ x: 3, y: 2, z: -2 }).toArray(), [103, 22, 48]);
    assert.deepEqual(context.toLocal({ x: 103, y: 22, z: 48 }).toArray(), [3, 2, -2]);
    assert.equal(context.getPlane().distanceToPoint(new THREE.Vector3(100, 20, 50)), 0);
    assert.deepEqual(store.getSystem(record.id).position, record.position);
    scene.updateMatrixWorld(true);
    assert.deepEqual(visual.children[0].getWorldPosition(new THREE.Vector3()).toArray(), [100, 20, 50]);
    store.updateSystem(record.id, { position: { x: 110, y: -3, z: 60 } });
    scene.updateMatrixWorld(true);
    assert.deepEqual(visual.children[0].getWorldPosition(new THREE.Vector3()).toArray(), [110, -3, 60]);
    store.removeSystem(record.id);
    assert.equal(scene.children.length, 0);
    layer.dispose();
    store.addSystem("No visual after teardown", { x: 0, y: 0, z: 0 });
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
    assert.ok(Math.abs(committed[0].y - 21) < 1e-9);
    assert.ok(Math.abs(committed[0].z - 50) < 1e-9);
    assert.equal(tool.isActive(), false);
    assert.equal(views[0].controls.enabled, true);
    assert.equal(views[1].controls.enabled, false); // Restore, do not blindly enable everything.
    up();
    assert.equal(committed.length, 1);
    assert.equal(send(canvas, "wheel", { deltaY: 100 }).defaultPrevented, false);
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
