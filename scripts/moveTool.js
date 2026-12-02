// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from 'three';
import { createFloorPointer } from './floorPointer.js';
import { axesForPlane, isGroundVisible } from './viewPlane.js';
import { projectToView } from './screenProjection.js';
import { worldUnitsPerPixel } from './screenSize.js';
import { createEntityMovePlan } from './entityMovement.js';

/** Direct manipulation previews positions across all views; only release writes history.
 * @param {object} options
 * @param {import('./views.js').View[]} options.views
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./celestialLayer.js').CelestialLayer} options.targets
 * @param {import('./cursor.js').CursorController} options.cursor
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {() => boolean} options.isEnabled
 * @param {() => boolean} options.isBlocked
 * @param {() => void} options.onStart
 * @param {(message: string) => void} options.report
 */
export function createMoveTool({ views, store, context, selection, targets, cursor, commands, isEnabled, isBlocked, onStart, report }) {
    const events = new AbortController();
    /** @type {Map<import('./views.js').View, AbortController>} */
    const bindings = new Map();
    const floorPointer = createFloorPointer();
    /** @type {Map<import('./views.js').View, boolean>} */
    const controls = new Map();
    /** @type {{view: import('./views.js').View, pointerId: number, x: number, y: number,
     * planeOrigin: THREE.Vector3, start: THREE.Vector3, position: THREE.Vector3,
     * delta: THREE.Vector3, height: number, verticalUnits: number | null, body: boolean, moved: boolean, ids: string[],
     * plan: ReturnType<typeof createEntityMovePlan>} | null} */
    let drag = null;
    /** @type {{view: import('./views.js').View, pointerId: number, x: number, y: number,
     * camera: import('./views.js').MapCamera, position: THREE.Vector3, target: THREE.Vector3,
     * origin: THREE.Vector3, start: THREE.Vector3 | null, units: number,
     * right: THREE.Vector3, forward: THREE.Vector3, enabled: boolean} | null} */
    let pan = null;

    /** @param {import('./views.js').View} view @param {{clientX: number, clientY: number}} event @param {THREE.Vector3} origin
     * @param {import('./viewPlane.js').ViewPlane} [plane] @param {import('./views.js').MapCamera} [camera] */
    function hit(view, event, origin, plane = view.plane, camera = view.camera) {
        const rect = getViewCanvas(view).getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const pointer = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
            1 - (event.clientY - rect.top) / rect.height * 2);
        return floorPointer.intersect(camera, pointer, origin, new THREE.Vector3(), plane);
    }
    /** @param {boolean} [restore] */
    function finishPan(restore = false) {
        const previous = pan; pan = null;
        if (!previous) return;
        const { view } = previous, canvas = getViewCanvas(view);
        if (restore) { view.camera.position.copy(previous.position); view.controls.target.copy(previous.target); view.controls.update(); }
        view.controls.enabled = previous.enabled;
        if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
        view.controls.dispatchEvent({ type: 'end' });
    }
    /** @param {{clientX: number, clientY: number}} event */
    function updatePan(event) {
        if (!pan) return;
        const delta = new THREE.Vector3();
        if (pan.start) {
            const point = hit(pan.view, event, pan.origin, 'xz', pan.camera);
            if (!point) return;
            delta.copy(pan.start).sub(point); delta.y = 0;
        } else {
            // At an edge-on ground view there is no floor hit. Screen drags still
            // translate across the ground, with vertical drags moving forward/back.
            delta.copy(pan.right).multiplyScalar((pan.x - event.clientX) * pan.units)
                .addScaledVector(pan.forward, (event.clientY - pan.y) * pan.units);
        }
        if (![delta.x, delta.z].every(Number.isFinite)) return;
        pan.view.camera.position.copy(pan.position).add(delta);
        pan.view.controls.target.copy(pan.target).add(delta);
        pan.view.controls.update();
        cursor.readPosition(pan.view, event);
    }
    /** Pick either a body marker or its visible ground footprint.
     * @param {import('./views.js').View} view @param {{clientX: number, clientY: number}} event */
    function pick(view, event) {
        const rect = getViewCanvas(view).getBoundingClientRect();
        const x = event.clientX - rect.left, y = event.clientY - rect.top;
        let distance = 16 ** 2;
        /** @type {{id: string, position: THREE.Vector3, origin: THREE.Vector3, body: boolean} | null} */
        let nearest = null;
        for (const target of targets.getMoveTargets()) {
            const position = new THREE.Vector3(target.position.x, target.position.y, target.position.z);
            const candidates = [position];
            if (isGroundVisible(view.camera)) candidates.push(new THREE.Vector3(position.x, context.getOrigin().y, position.z));
            for (const origin of candidates) {
                const point = projectToView(origin, view);
                if (!point) continue;
                const d = (point.x - x) ** 2 + (point.y - y) ** 2;
                if (d < distance) { distance = d; nearest = { id: target.id, position, origin, body: origin === position }; }
            }
        }
        return nearest;
    }
    function finish() {
        const previous = drag; drag = null;
        targets.setMovePreview(null); cursor.setFollowingPointer(true);
        for (const [view, enabled] of controls) view.controls.enabled = enabled;
        controls.clear();
        if (previous) {
            const canvas = getViewCanvas(previous.view);
            if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
        }
    }
    function cancel() { if (drag) finish(); finishPan(true); }
    /** @param {{clientX: number, clientY: number}} event */
    function update(event) {
        if (!drag) return;
        if ((event.clientX - drag.x) ** 2 + (event.clientY - drag.y) ** 2 > 16) drag.moved = true;
        if (!drag.moved) return;
        if (drag.verticalUnits !== null) {
            // Body drags in Free orbit raise/lower the selection without shifting its footprint.
            drag.delta.set(0, (drag.y - event.clientY) * drag.verticalUnits + drag.height, 0);
        } else {
            const point = hit(drag.view, event, drag.planeOrigin);
            if (!point) return;
            drag.delta.copy(point).sub(drag.start);
            drag.delta[axesForPlane(drag.view.plane).normal] = drag.height;
        }
        targets.setMovePreview(drag.plan.positions(drag.delta));
        const cursorPosition = drag.position.clone().add(drag.delta);
        // Footprint drags keep the dot at the ground center, even when scrolling changes height.
        if (!drag.body) cursorPosition.y = context.getOrigin().y;
        cursor.setPosition(cursorPosition);
    }
    /** @param {import('./views.js').View} view */
    function addView(view) {
        if (bindings.has(view)) return;
        if (drag) { controls.set(view, view.controls.enabled); view.controls.enabled = false; }
        const controller = new AbortController(); bindings.set(view, controller);
        const signal = controller.signal, canvas = getViewCanvas(view);
        canvas.addEventListener('pointerdown', event => {
            if (pan) { event.preventDefault(); event.stopImmediatePropagation(); return; }
            if (drag) {
                if (event.button === 2) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
                return;
            }
            if (!isEnabled() || isBlocked()) return;
            if (event.button === 2) {
                event.preventDefault(); event.stopImmediatePropagation();
                const units = worldUnitsPerPixel(view.camera, canvas, view.controls.target);
                if (units === null || !view.controls.enabled) return;
                const origin = context.getOrigin(), camera = view.camera.clone();
                const orientation = camera.getWorldQuaternion(new THREE.Quaternion());
                const right = new THREE.Vector3(1,0,0).applyQuaternion(orientation); right.y = 0; right.normalize();
                const forward = camera.getWorldDirection(new THREE.Vector3()); forward.y = 0; forward.normalize();
                const start = isGroundVisible(camera) ? hit(view,event,origin,'xz',camera) : null;
                pan = { view, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
                    camera, origin, start, units, right, forward,
                    position: camera.position.clone(), target: view.controls.target.clone(), enabled: view.controls.enabled };
                view.controls.enabled = false; canvas.focus(); canvas.setPointerCapture(event.pointerId);
                return;
            }
            if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
            const target = pick(view, event);
            if (!target) return; // Empty-space drags remain ordinary camera navigation.
            event.preventDefault(); event.stopImmediatePropagation();
            try {
                commands.requireIdle();
                const selected = new Set(selection.getIds());
                let owner = store.getEntity(target.id);
                while (owner && !selected.has(owner.id)) owner = owner.parentGroupId ? store.getEntity(owner.parentGroupId) : null;
                // Expanded children are highlighted when their container is selected.
                // Grabbing one of them must keep that container in the move selection.
                if (!owner) selection.setIds([target.id]);
                const ids = selection.getIds();
                const plan = createEntityMovePlan(store.getSnapshot(), ids);
                const verticalUnits = target.body && view.camera.userData.mapDirection === 'free' ?
                    worldUnitsPerPixel(view.camera, canvas, target.position) : null;
                const start = verticalUnits !== null ? target.origin.clone() : hit(view, event, target.origin);
                if (!start) return;
                onStart(); canvas.focus();
                drag = { view, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
                    planeOrigin: target.origin, start, position: target.position, delta: new THREE.Vector3(),
                    height: 0, verticalUnits, body: target.body, moved: false, ids, plan };
                for (const current of views) { controls.set(current, current.controls.enabled); current.controls.enabled = false; }
                cursor.readPosition(view, event);
                cursor.setFollowingPointer(false);
                cursor.setPosition(target.origin);
                canvas.setPointerCapture(event.pointerId);
            } catch (error) { cancel(); report(error instanceof Error ? error.message : String(error)); }
        }, { capture: true, signal });
        canvas.addEventListener('pointermove', event => {
            if (pan?.view === view && event.pointerId === pan.pointerId) {
                event.preventDefault(); event.stopImmediatePropagation(); updatePan(event); return;
            }
            if (drag?.view !== view || event.pointerId !== drag.pointerId) return;
            // A second mouse button produces pointermove rather than pointerdown
            // while the first button is held (Pointer Events button chording).
            if (event.buttons & 2) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); return; }
            event.preventDefault(); event.stopImmediatePropagation(); update(event);
        }, { capture: true, signal });
        canvas.addEventListener('wheel', event => {
            if (pan?.view === view) { event.preventDefault(); event.stopImmediatePropagation(); return; }
            if (drag?.view !== view) return;
            event.preventDefault(); event.stopImmediatePropagation();
            const units = worldUnitsPerPixel(view.camera, canvas, drag.position.clone().add(drag.delta));
            if (units === null) return;
            const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
            drag.height -= event.deltaY * factor * (event.shiftKey ? 0.05 : 0.5) * units;
            drag.moved = true; update(event);
        }, { capture: true, passive: false, signal });
        canvas.addEventListener('pointerup', event => {
            if (event.button === 2 && pan?.view === view && pan.pointerId === event.pointerId) {
                event.preventDefault(); event.stopImmediatePropagation(); updatePan(event); finishPan(); return;
            }
            if (event.button !== 0 || drag?.view !== view || drag.pointerId !== event.pointerId) return;
            event.preventDefault(); event.stopImmediatePropagation(); update(event);
            cursor.readPosition(view, event);
            const previous = drag; finish();
            if (previous.moved) {
                try { commands.moveEntities(previous.ids, previous.delta); report('Objects moved.'); }
                catch (error) { report(error instanceof Error ? error.message : String(error)); }
            }
        }, { capture: true, signal });
        for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
            const pointerId = /** @type {PointerEvent} */ (event).pointerId;
            if ((drag?.view === view && drag.pointerId === pointerId) || (pan?.view === view && pan.pointerId === pointerId)) cancel();
        }, { signal });
        canvas.addEventListener('dblclick', event => {
            if (!isEnabled() || drag || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
            const target = pick(view, event);
            if (target) {
                event.preventDefault(); event.stopImmediatePropagation();
                try { commands.focusEntity(target.id); } catch (error) { report(String(error)); }
            }
        }, { capture: true, signal });
    }
    /** @param {import('./views.js').View} view */
    function removeView(view) {
        if (drag?.view === view || pan?.view === view) cancel();
        const enabled = controls.get(view);
        if (enabled !== undefined) view.controls.enabled = enabled;
        bindings.get(view)?.abort(); bindings.delete(view); controls.delete(view);
    }
    window.addEventListener('keydown', event => {
        if (event.key === 'Escape' && (drag || pan)) { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
    }, { signal: events.signal });
    window.addEventListener('blur', cancel, { signal: events.signal });
    const unsubscribers = [store.subscribe(cancel), context.subscribe(cancel), selection.subscribe(cancel)];
    for (const view of views) addView(view);
    return { addView, removeView, cancel, isActive: () => drag !== null || pan !== null, dispose() {
        cancel(); events.abort(); for (const view of bindings.keys()) removeView(view);
        for (const unsubscribe of unsubscribers) unsubscribe();
    } };
}
