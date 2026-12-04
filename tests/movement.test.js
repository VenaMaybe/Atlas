import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEntityMovePlan } from '../scripts/entityMovement.js';
import { createCoordinateResolver } from '../scripts/celestialScene.js';
import { createWorldStore } from '../scripts/worldStore.js';
import { createHistory } from '../scripts/history.js';
import { createSelectionState } from '../scripts/selectionState.js';
import { createEditingContext } from '../scripts/editingContext.js';
import { createEditorCommands } from '../scripts/editorCommands.js';
import { createMoveTool } from '../scripts/moveTool.js';
import { createCelestialLayer } from '../scripts/celestialLayer.js';
import { convertDistance } from '../scripts/units.js';
import { createCursorController } from '../scripts/cursor.js';
import { createRenderSettings } from '../scripts/renderSettings.js';

test('moving a group carries root-space members and anchored dependents exactly once', () => {
    const store = createWorldStore();
    const group = store.addCelestialGroup('System', { x: 10, y: 2, z: 3 });
    const au = store.addSpace('Local AU', 'au', group.id);
    const child = store.addCelestialObject('Planet', 'planet', { x: 1, y: 0, z: 0 }, au.id, group.id);
    const external = store.addCelestialObject('Anchored neighbor', 'moon', { x: 2, y: 0, z: 0 }, au.id);
    const rootMember = store.addCelestialObject('Root member', 'star', { x: 12, y: 3, z: 4 }, 'galaxy', group.id);
    const unplaced = store.addCelestialObject('Unplaced', 'planet', { x: 0, y: 0, z: 0 }, 'galaxy', group.id);
    store.updateEntity(unplaced.id, { placed: false });
    const before = store.getSnapshot(), delta = { x: 4, y: -2, z: 7 };
    const plan = createEntityMovePlan(before, [group.id, child.id]);
    const next = plan.translate(delta), resolver = createCoordinateResolver(next);
    assert.deepEqual(next.celestialObjects.find(e => e.id === child.id).position, child.position);
    assert.deepEqual(next.celestialObjects.find(e => e.id === external.id).position, external.position);
    assert.deepEqual(resolver.positionOf(group.id), { x: 14, y: 0, z: 10 });
    assert.deepEqual(resolver.positionOf(rootMember.id), { x: 16, y: 1, z: 11 });
    for (const id of [child.id, external.id]) {
        assert.deepEqual(plan.positions(delta).get(id), resolver.positionOf(id));
    }
    assert.deepEqual(next.celestialObjects.find(e => e.id === unplaced.id), before.celestialObjects.find(e => e.id === unplaced.id));
    assert.deepEqual(store.getSnapshot(), before, 'planning and preview never mutate the store');
});

test('multi-selection deltas convert into each space while retaining tiny local offsets', () => {
    const store = createWorldStore();
    const au = store.addSpace('AU', 'au'), km = store.addSpace('Kilometers', 'km');
    const a = store.addCelestialObject('A', 'planet', { x: 1, y: 0, z: 0 }, au.id);
    const b = store.addCelestialObject('B', 'moon', { x: 0.001, y: 0, z: 0 }, km.id);
    const next = createEntityMovePlan(store.getSnapshot(), [a.id, b.id]).translate({ x: convertDistance(2, 'km', 'ly'), y: 0, z: 0 });
    assert.ok(Math.abs(next.celestialObjects.find(e => e.id === a.id).position.x - (1 + convertDistance(2, 'km', 'au'))) < 1e-15);
    assert.ok(Math.abs(next.celestialObjects.find(e => e.id === b.id).position.x - 2.001) < 1e-12);
});

test('unplaced and Main objects cannot be moved independently', () => {
    const store = createWorldStore();
    const main = store.addCelestialObject('Main', 'star', { x: 0, y: 0, z: 0 });
    store.updateEntity(main.id, { tags: ['Star', 'Main'] });
    assert.throws(() => createEntityMovePlan(store.getSnapshot(), [main.id]), /inherits/);
    store.updateEntity(main.id, { tags: ['Star'], placed: false });
    assert.throws(() => createEntityMovePlan(store.getSnapshot(), [main.id]), /Place/);
});

class Canvas extends EventTarget {
    clientWidth = 500; clientHeight = 500; captured = new Set();
    getBoundingClientRect() { return { left: 0, top: 0, width: 500, height: 500 }; }
    focus() {}
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) { this.captured.delete(id); send(this, 'lostpointercapture', { pointerId: id }); }
}
function send(target, type, values = {}) {
    const event = new Event(type, { cancelable: true }); Object.assign(event, values);
    target.dispatchEvent(event); return event;
}
function setup(t, plane = 'xz') {
    const previousWindow = globalThis.window; globalThis.window = new EventTarget();
    const store = createWorldStore(), selection = createSelectionState();
    const history = createHistory(store, selection), context = createEditingContext(store.getSpace('galaxy'));
    const scene = new THREE.Scene(), layer = createCelestialLayer(scene, store, context, selection);
    const body = store.addCelestialObject('Body', 'star', { x: 1, y: 2, z: 3 });
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, .1, 200);
    camera.position.set(plane === 'yz' ? 50 : 0, plane === 'xz' ? 50 : 0, plane === 'xy' ? 50 : 0);
    if (plane === 'xz') camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const canvas = new Canvas(), view = { camera, renderer: { domElement: canvas }, controls: {
        enabled: true, target: new THREE.Vector3(), update() {}, dispatchEvent() {}
    }, plane };
    const cursor = createCursorController(scene, [view], context);
    const commands = createEditorCommands({ store, selection, history, context, navigation: {}, cancelTools() {}, isBusy: () => move.isActive() });
    const move = createMoveTool({ views: [view], store, context, selection, targets: layer, cursor, commands,
        isEnabled: () => true, isBlocked: () => false, onStart() {}, report: message => { messages.push(message); } });
    const messages = [];
    function pointer(type, position, extra = {}) {
        const projected = new THREE.Vector3(position.x, position.y, position.z).project(camera);
        return send(canvas, type, { button: 0, pointerId: 1, clientX: (projected.x + 1) * 250,
            clientY: (1 - projected.y) * 250, ...extra });
    }
    t.after(() => { move.dispose(); cursor.dispose(); layer.dispose(); globalThis.window = previousWindow; });
    return { store, selection, context, history, commands, body, move, view, pointer, messages, layer, scene, canvas, cursor };
}

test('distant expanded contents move as a group through a Main footprint, with one undo', t => {
    const {store, selection, layer, body, pointer, commands, view} = setup(t);
    store.removeEntities([body.id]);
    const system = store.addCelestialGroup('System', {x:1,y:0,z:3});
    const space = store.addSpace('AU', 'au', system.id);
    const main = store.addCelestialObject('Sun', 'star', {x:0,y:0,z:0}, space.id, system.id);
    store.updateEntity(main.id, {tags:['Star','Main']});
    const planet = store.addCelestialObject('Planet', 'planet', {x:1,y:0,z:0}, space.id, system.id);
    const original = store.getSnapshot();
    assert.deepEqual(layer.getMoveTargets(view).map(target=>target.id), [system.id,system.id]);
    assert.deepEqual(layer.getFootprints(view).map(target=>target.id), [system.id,system.id]);
    pointer('pointerdown',system.position);
    const end = {...system.position,x:3,z:4};
    pointer('pointermove',end); pointer('pointerup',end);
    assert.deepEqual(selection.getIds(),[system.id]);
    const moved = store.getEntity(system.id).position;
    assert.ok(Math.abs(moved.x-end.x)<1e-10 && Math.abs(moved.z-end.z)<1e-10);
    assert.equal(moved.y,0);
    assert.deepEqual(store.getEntity(planet.id).position,planet.position);
    assert.deepEqual(store.getEntity(main.id).position,main.position);
    commands.undo(); assert.deepEqual(store.getSnapshot(),original);
});

test('group picking resolves independently per view, honors entered scopes and primary display', t => {
    const {store,selection,context,layer,body,view} = setup(t);
    store.removeEntities([body.id]);
    const group = store.addCelestialGroup('System',{x:0,y:0,z:0});
    const local = store.addSpace('AU','au',group.id);
    const planet = store.addCelestialObject('Planet','planet',{x:1,y:0,z:0},local.id,group.id);
    const moons = store.addSpace('km','km',planet.id);
    const moon = store.addCelestialObject('Moon','moon',{x:1000,y:0,z:0},moons.id,planet.id);
    const closeCamera = view.camera.clone(); closeCamera.zoom=1e12; closeCamera.updateProjectionMatrix();
    const closeView = {...view,camera:closeCamera};
    assert.deepEqual(layer.getMoveTargets(view).map(t=>t.id),[group.id,group.id]);
    assert.deepEqual(layer.getMoveTargets(closeView).map(t=>t.id),[planet.id,moon.id]);
    context.setSpace(local);context.setOrigin({x:0,y:0,z:0});
    assert.deepEqual(layer.getMoveTargets(view).map(t=>t.id),[planet.id,planet.id], 'nested planet remains a group until entered or resolved');
    context.setSpace(moons);context.setOrigin(new THREE.Vector3());
    assert.deepEqual(layer.getMoveTargets(view).map(t=>t.id),[planet.id,moon.id], 'entering exposes direct members even while overlapping');
    const settings=createRenderSettings();settings.update({groupMode:'primary'});
    store.updateEntity(group.id,{primaryObjectIds:[planet.id]});
    const primary=createCelestialLayer(new THREE.Scene(),store,context,selection,settings);t.after(()=>primary.dispose());
    context.setSpace(store.getSpace('galaxy'));context.setOrigin(new THREE.Vector3());
    assert.deepEqual(primary.getMoveTargets(view).map(t=>t.id),[group.id]);
});

test('a coincident Free-orbit body does not steal its footprint for a height drag', t => {
    const {store,body,pointer,view} = setup(t);
    store.updateEntity(body.id,{position:{...body.position,y:0}});
    view.camera.position.set(20,15,30);view.camera.up.set(0,1,0);view.camera.lookAt(0,0,0);view.camera.updateMatrixWorld();
    view.camera.userData.mapDirection='free';
    const start={...body.position,y:0},end={...start,x:3,z:4};
    pointer('pointerdown',start);pointer('pointermove',end);pointer('pointerup',end);
    const moved=store.getEntity(body.id).position;
    assert.equal(moved.y,0);assert.ok(Math.abs(moved.x-end.x)<1e-10);assert.ok(Math.abs(moved.z-end.z)<1e-10);
});

test('an entered system keeps its Main star selectable for entry while moving its parent', t => {
    const {store,context,layer,body,view} = setup(t);
    store.removeEntities([body.id]);
    const group=store.addCelestialGroup('System',{x:0,y:0,z:0});
    const local=store.addSpace('AU','au',group.id);
    const main=store.addCelestialObject('Sun','star',{x:0,y:0,z:0},local.id,group.id);
    store.updateEntity(main.id,{tags:['Star','Main']});
    store.addCelestialObject('Planet','planet',{x:1,y:0,z:0},local.id,main.id);
    const starSpace=store.addSpace('Star AU','au',main.id);
    context.setSpace(local);context.setOrigin(new THREE.Vector3());
    assert.equal(layer.getFootprints(view)[0].id,main.id,'selection preserves Main identity so C can enter its children');
    assert.equal(layer.getMoveTargets(view)[0].id,group.id,'movement resolves inherited position to its parent');
    context.setSpace(starSpace);context.setOrigin(new THREE.Vector3());
    assert.equal(layer.getFootprints(view)[0].id,main.id);
});

test('Free orbit body drags change only height, while footprint drags preserve height', t => {
    const { store, commands, body, pointer, view } = setup(t);
    view.camera.position.set(20, 15, 30); view.camera.up.set(0, 1, 0);
    view.camera.lookAt(0, 0, 0); view.camera.updateMatrixWorld();
    view.camera.userData.mapDirection = 'free';
    const down = pointer('pointerdown', body.position);
    const end = { clientX: down.clientX + 30, clientY: down.clientY - 50 };
    pointer('pointermove', body.position, end); pointer('pointerup', body.position, end);
    const raised = store.getEntity(body.id).position;
    assert.equal(raised.x, body.position.x); assert.equal(raised.z, body.position.z);
    assert.ok(Math.abs(raised.y - body.position.y - 2) < 1e-10);
    commands.undo(); assert.deepEqual(store.getEntity(body.id).position, body.position);
    const floor = { ...body.position, y: 0 }, next = { ...floor, x: floor.x + 2, z: floor.z + 1 };
    pointer('pointerdown', floor); pointer('pointermove', next); pointer('pointerup', next);
    const shifted = store.getEntity(body.id).position;
    assert.equal(shifted.y, body.position.y);
    assert.ok(Math.abs(shifted.x - body.position.x - 2) < 1e-10);
    assert.ok(Math.abs(shifted.z - body.position.z - 1) < 1e-10);
});

test('Ctrl body movement uses a camera-facing 3D plane and commits one undoable edit', t => {
    const {store,commands,body,pointer,view,canvas}=setup(t);
    view.camera.position.set(20,15,30);view.camera.up.set(0,1,0);view.camera.lookAt(0,0,0);view.camera.updateMatrixWorld();view.camera.userData.mapDirection='free';
    const cameraBefore=view.camera.position.clone(),targetBefore=view.controls.target.clone();
    const down=pointer('pointerdown',body.position,{ctrlKey:true}),end={clientX:down.clientX+30,clientY:down.clientY-40,ctrlKey:false};
    pointer('pointermove',body.position,end);
    pointer('pointerup',body.position,end);
    const moved=store.getEntity(body.id).position,projected=new THREE.Vector3(moved.x,moved.y,moved.z).project(view.camera);
    assert.ok(Math.abs((projected.x+1)*250-end.clientX)<1e-8);
    assert.ok(Math.abs((1-projected.y)*250-end.clientY)<1e-8);
    assert.notEqual(moved.x,body.position.x);assert.notEqual(moved.y,body.position.y);assert.notEqual(moved.z,body.position.z);
    assert.deepEqual(view.camera.position,cameraBefore);assert.deepEqual(view.controls.target,targetBefore);
    commands.undo();assert.deepEqual(store.getEntity(body.id).position,body.position);
});

test('the cursor returns to the release pointer position immediately after moving', t => {
    const { body, pointer, cursor } = setup(t,'xy');
    pointer('pointermove', body.position); pointer('pointerdown', body.position);
    const next = { ...body.position, x: body.position.x + 2, y: body.position.y + 1 };
    pointer('pointermove', next);
    assert.ok(cursor.locationClone().distanceTo(new THREE.Vector3(next.x, next.y, next.z)) < 1e-10);
    pointer('pointerup', next);
    assert.ok(cursor.locationClone().distanceTo(new THREE.Vector3(next.x, next.y, 0)) < 1e-10);
    cursor.update();
    assert.ok(cursor.locationClone().distanceTo(new THREE.Vector3(next.x, next.y, 0)) < 1e-10);
});

test('an off-center footprint grab centers the cursor throughout dragging and height scrolling', t => {
    const { store, body, pointer, view, cursor, canvas } = setup(t);
    view.camera.position.set(20,15,30); view.camera.up.set(0,1,0);
    view.camera.lookAt(0,0,0); view.camera.updateMatrixWorld();
    view.camera.userData.mapDirection = 'free';
    const floor = { ...body.position, y: 0 }, grab = { ...floor, x: floor.x + .2 };
    const next = { ...grab, x: grab.x + 2, z: grab.z + 1 };
    pointer('pointerdown',grab);
    assert.ok(cursor.locationClone().distanceTo(new THREE.Vector3(floor.x,0,floor.z))<1e-10);
    const event = pointer('pointermove',next); cursor.update();
    const expected = new THREE.Vector3(floor.x + 2,0,floor.z + 1);
    assert.ok(cursor.locationClone().distanceTo(expected)<1e-10);
    send(canvas,'wheel',{clientX:event.clientX,clientY:event.clientY,deltaY:-20,deltaMode:0});
    cursor.update(); assert.ok(cursor.locationClone().distanceTo(expected)<1e-10);
    pointer('pointerup',next);
    assert.ok(cursor.locationClone().distanceTo(new THREE.Vector3(next.x,0,next.z))<1e-10);
    assert.ok(Math.abs(store.getEntity(body.id).position.x-expected.x)<1e-10);
    assert.ok(Math.abs(store.getEntity(body.id).position.z-expected.z)<1e-10);
    assert.ok(store.getEntity(body.id).position.y>body.position.y);
});


for (const [plane, delta] of [['xz', { x: 2, y: 0, z: 1 }], ['xy', { x: 2, y: 1, z: 0 }], ['yz', { x: 0, y: 1, z: 2 }]]) {
    test(`dragging in ${plane} previews without edits, then commits one undoable translation`, t => {
        const { store, selection, history, commands, body, pointer, layer, view, scene } = setup(t, plane);
        const next = { x: body.position.x + delta.x, y: body.position.y + delta.y, z: body.position.z + delta.z };
        pointer('pointerdown', body.position); pointer('pointermove', next);
        assert.deepEqual(store.getEntity(body.id).position, body.position);
        assert.equal(history.getState().undo, null);
        layer.prepareForView(view);
        const visual = scene.children.find(child => child.userData.entityId === body.id);
        assert.ok(Math.abs(visual.position.x - next.x) < 1e-10);
        pointer('pointerup', next);
        const position = store.getEntity(body.id).position;
        for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(position[axis] - next[axis]) < 1e-10);
        assert.deepEqual(selection.getIds(), [body.id]);
        assert.equal(history.getState().undo, 'move celestial entities');
        commands.undo(); assert.deepEqual(store.getEntity(body.id).position, body.position);
        commands.redo(); assert.deepEqual(store.getEntity(body.id).position, position);
    });
}

test('Escape, right-click and lost capture cancel without changing history or selection', t => {
    const { store, selection, history, body, pointer, move, canvas, view } = setup(t);
    for (const cancel of [() => send(window, 'keydown', { key: 'Escape' }),
        () => pointer('pointerdown', body.position, { button: 2 }),
        () => pointer('pointermove', body.position, { buttons: 3 }),
        () => canvas.releasePointerCapture(1),
        () => send(canvas, 'pointercancel', { pointerId: 1 })]) {
        pointer('pointerdown', body.position); pointer('pointermove', { ...body.position, x: 4 });
        cancel(); assert.equal(move.isActive(), false); assert.equal(view.controls.enabled, true);
        assert.deepEqual(store.getEntity(body.id).position, body.position);
        assert.equal(history.getState().undo, null); assert.deepEqual(selection.getIds(), [body.id]);
    }
});

test('a hidden or newly opened view regains its controls when a drag ends', t => {
    const { move, body, pointer, view } = setup(t);
    const other = { ...view, renderer: { domElement: new Canvas() }, controls: { enabled: true } };
    pointer('pointerdown', body.position); pointer('pointermove', { ...body.position, x: 4 });
    move.addView(other); assert.equal(other.controls.enabled, false);
    move.removeView(other); assert.equal(other.controls.enabled, true);
    move.removeView(view); assert.equal(move.isActive(), false); assert.equal(view.controls.enabled, true);
});

test('empty-space drags leave navigation available and clicks do not create undo entries', t => {
    const { body, pointer, move, history, view } = setup(t);
    const event = pointer('pointerdown', { x: -8, y: 0, z: -8 });
    assert.equal(event.defaultPrevented, false); assert.equal(move.isActive(), false);
    assert.equal(view.controls.enabled, true);
    pointer('pointerdown', body.position); pointer('pointerup', body.position);
    assert.equal(history.getState().undo, null);
});

test('grabbing an expanded member keeps its selected container and carries the group', t => {
    const { store, selection, body, pointer } = setup(t);
    const group = store.groupEntities([body.id]);
    const before = store.getEntity(body.id).position;
    selection.setIds([group.id]);
    pointer('pointerdown', body.position);
    pointer('pointermove', { ...body.position, x: body.position.x + 2 });
    pointer('pointerup', { ...body.position, x: body.position.x + 2 });
    assert.deepEqual(selection.getIds(), [group.id]);
    assert.deepEqual(store.getEntity(body.id).position, before);
    assert.ok(Math.abs(createCoordinateResolver(store.getSnapshot()).positionOf(body.id).x - body.position.x - 2) < 1e-10);
});

test('scroll adjusts the perpendicular coordinate; Shift gives one-tenth the depth step', t => {
    const { store, commands, body, pointer, canvas, view } = setup(t);
    const wheel = fine => {
        pointer('pointerdown', body.position);
        const screen = new THREE.Vector3(...Object.values(body.position)).project(view.camera);
        send(canvas, 'wheel', { clientX: (screen.x + 1) * 250, clientY: (1 - screen.y) * 250,
            deltaY: -20, deltaMode: 0, shiftKey: fine });
        pointer('pointerup', body.position);
        const height = store.getEntity(body.id).position.y - body.position.y;
        commands.undo(); return height;
    };
    const normal = wheel(false), fine = wheel(true);
    assert.ok(normal > 0); assert.ok(Math.abs(fine / normal - .1) < 1e-10);
});

for (const plane of ['xz','xy','yz']) {
    test(`right drag pans across X/Z at fixed height in ${plane} view without editing the world`, t => {
        const { store, selection, history, pointer, view, canvas, body } = setup(t, plane);
        selection.setIds([body.id]);
        const before = store.getSnapshot(), position = view.camera.position.clone();
        const target = view.controls.target.clone(), orientation = view.camera.quaternion.clone();
        const down = pointer('pointerdown', {x:-5,y:0,z:-5}, {button:2,buttons:2});
        assert.equal(view.controls.enabled,false);
        const event = {button:2,buttons:2,pointerId:1,clientX:down.clientX+40,clientY:down.clientY+25};
        send(canvas,'pointermove',event);send(canvas,'pointerup',{...event,buttons:0});
        const delta = view.camera.position.clone().sub(position);
        assert.equal(view.camera.position.y,position.y);
        assert.ok(delta.length()>.01);
        assert.ok(view.controls.target.clone().sub(target).distanceTo(delta)<1e-10);
        assert.ok(view.camera.quaternion.angleTo(orientation)<1e-10);
        assert.equal(view.controls.enabled,true);
        assert.deepEqual(store.getSnapshot(),before);assert.deepEqual(selection.getIds(),[body.id]);
        assert.equal(history.getState().undo,null);
    });
}

test('Escape during a camera pan restores its position, target and controls', t => {
    const { pointer, view, canvas, move } = setup(t);
    const position = view.camera.position.clone(), target = view.controls.target.clone();
    const down = pointer('pointerdown',{x:-5,y:0,z:-5},{button:2,buttons:2});
    send(canvas,'pointermove',{pointerId:1,button:2,buttons:2,clientX:down.clientX+40,clientY:down.clientY+20});
    assert.ok(view.camera.position.distanceTo(position)>.01);
    send(window,'keydown',{key:'Escape'});
    assert.deepEqual(view.camera.position,position);assert.deepEqual(view.controls.target,target);
    assert.equal(view.controls.enabled,true);assert.equal(move.isActive(),false);
});


test('controller displacement preserves a move smaller than the absolute world coordinate precision', t => {
    const {store,body,view,canvas,layer}=setup(t);
    const anchor=store.addCelestialGroup('Far anchor',{x:0,y:1e16,z:0});
    const space=store.addSpace('Local km','km',anchor.id),snapshot=store.getSnapshot();
    const record=snapshot.celestialObjects.find(e=>e.id===body.id);record.spaceId=space.id;record.parentGroupId=anchor.id;record.position={x:0,y:2,z:0};store.restoreSnapshot(snapshot);
    const position=new THREE.Vector3(0,1e16,0);
    layer.getMoveTargets=()=>[{id:body.id,position:{x:0,y:1e16,z:0}}];
    view.camera.position.copy(position).add(new THREE.Vector3(20,16,30));view.camera.up.set(0,1,0);view.camera.lookAt(position);view.camera.updateMatrixWorld();view.camera.userData.mapDirection='free';
    const projected=position.clone().sub(view.camera.position).applyQuaternion(view.camera.quaternion.clone().invert()).applyMatrix4(view.camera.projectionMatrix);
    const clientX=(projected.x+1)*250,clientY=(1-projected.y)*250;
    send(canvas,'pointerdown',{button:0,pointerId:1,clientX,clientY});
    send(canvas,'pointermove',{button:0,pointerId:1,clientX,clientY:clientY-10,buttons:1});
    send(canvas,'pointerup',{button:0,pointerId:1,clientX,clientY:clientY-10});
    assert.equal(store.getEntity(body.id).position.y,2+convertDistance(.4,'ly','km'));
});


test('Shift can begin a fine point move and changes speed mid-drag without a jump', t => {
    const {store,body,pointer}=setup(t);
    pointer('pointerdown',body.position,{shiftKey:true});
    pointer('pointermove',{...body.position,x:body.position.x+2},{shiftKey:true});
    pointer('pointerup',{...body.position,x:body.position.x+2},{shiftKey:true});
    assert.ok(Math.abs(store.getEntity(body.id).position.x-body.position.x-.2)<1e-10);
});
