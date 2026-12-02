// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createSpatialMarker } from "./spatialMarker.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { footprintRadius, footprintSizePixels } from "./visualAssets.js";
import { axesForPlane, isGroundVisible } from './viewPlane.js';

/**
 * Reusable position tool: hold right mouse, scroll to set height, release to confirm.
 * The callback decides what gets created. This module never writes to the world store.
 * @param {object} options
 * @param {THREE.Scene} options.scene
 * @param {import('./views.js').View[]} options.views
 * @param {import('./cursor.js').CursorController} options.cursor
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {(position: import('./worldStore.js').Position) => void} options.onConfirm
 * @param {() => boolean} [options.isEnabled]
 */
export function createPositionPlacementTool({ scene, views, cursor, context, onConfirm, isEnabled = () => true }) {
    const events = new AbortController();
    /** @type {Map<import('./views.js').View, AbortController>} */
    const bindings = new Map();
    const basePosition = new THREE.Vector3();
    const position = new THREE.Vector3();
    // The shared cursor provides the raised dot; preview provides just stem + footprint.
    const preview = createSpatialMarker({ showMarker: false });
    preview.group.visible = false;
    scene.add(preview.group);
    let height = 0;
    /** @type {{view: import('./views.js').View, pointerId: number} | null} */
    let activeDrag = null;
    /** @type {Map<import('./views.js').View, boolean>} */
    const previousControlStates = new Map();

    function update() {
        if (!activeDrag) return;
        position.copy(basePosition);
        position[axesForPlane(activeDrag.view.plane).normal] += height;
        preview.setPosition(position, context.getOrigin().y);
        cursor.setPosition(position);
    }

    /** Shared cleanup for confirmation, Escape, lost capture, context changes, and disposal. */
    function finish() {
        const drag = activeDrag;
        activeDrag = null;
        preview.group.visible = false;
        cursor.setFollowingPointer(true);
        for (const [view, enabled] of previousControlStates) view.controls.enabled = enabled;
        previousControlStates.clear();
        if (drag) {
            const canvas = getViewCanvas(drag.view);
            if (canvas.hasPointerCapture(drag.pointerId)) canvas.releasePointerCapture(drag.pointerId);
        }
    }

    function cancel() { if (activeDrag) finish(); }

    /** @param {import('./views.js').View} view */
    function addView(view) {
        if (bindings.has(view)) return;
        const events = new AbortController();
        bindings.set(view, events);
        const canvas = getViewCanvas(view);
        canvas.addEventListener("contextmenu", event => event.preventDefault(), { signal: events.signal });

        canvas.addEventListener("pointerdown", event => {
            if (event.button !== 2 || activeDrag || !isEnabled()) return;
            const hit = cursor.readPosition(view, event);
            if (!hit) return;
            basePosition.copy(hit);
            height = 0;
            activeDrag = { view, pointerId: event.pointerId };
            cursor.setFollowingPointer(false);
            for (const current of views) {
                previousControlStates.set(current, current.controls.enabled);
                current.controls.enabled = false;
            }
            preview.group.visible = true;
            update();
            try { canvas.setPointerCapture(event.pointerId); }
            catch (error) { finish(); throw error; }
        }, { signal: events.signal });

        canvas.addEventListener("wheel", event => {
            if (activeDrag?.view !== view) return;
            event.preventDefault();
            // Capture phase keeps OrbitControls from consuming placement wheel events.
            event.stopImmediatePropagation();
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
            // Use the cursor's depth and camera zoom, rather than the grid's unit size.
            // One wheel pixel moves half a screen pixel's worth of world distance;
            // Shift gives ten times finer control. Line/page wheels are normalized above.
            const unitsPerPixel = worldUnitsPerPixel(view.camera, canvas, position);
            if (unitsPerPixel === null) return;
            height -= event.deltaY * unit * (event.shiftKey ? 0.05 : 0.5) * unitsPerPixel;
            update();
        }, { capture: true, passive: false, signal: events.signal });

        canvas.addEventListener("pointerup", event => {
            if (event.button !== 2 || activeDrag?.view !== view || activeDrag.pointerId !== event.pointerId) return;
            update();
            try {
                onConfirm({ x: position.x, y: position.y, z: position.z });
            } finally {
                finish();
            }
        }, { signal: events.signal });

        /** @param {PointerEvent} event */
        function cancelPointer(event) {
            if (activeDrag?.view === view && activeDrag.pointerId === event.pointerId) cancel();
        }
        canvas.addEventListener("pointercancel", cancelPointer, { signal: events.signal });
        canvas.addEventListener("lostpointercapture", cancelPointer, { signal: events.signal });
    }
    for (const view of views) addView(view);

    /** @param {import('./views.js').View} view */
    function removeView(view) {
        if (activeDrag?.view === view) cancel();
        bindings.get(view)?.abort(); bindings.delete(view);
        previousControlStates.delete(view);
    }

    window.addEventListener("keydown", event => {
        if (event.key === "Escape" && activeDrag) {
            event.preventDefault();
            cancel();
        }
    }, { signal: events.signal });
    window.addEventListener("blur", cancel, { signal: events.signal });
    const unsubscribeContext = context.subscribe(cancel);

    function dispose() {
        events.abort();
        cancel();
        for (const view of bindings.keys()) removeView(view);
        unsubscribeContext();
        preview.dispose();
    }

    /** @param {import('./views.js').View} view */
    function scaleForView(view) {
        if (!activeDrag) return;
        const floor = new THREE.Vector3(position.x, context.getOrigin().y, position.z);
        const units = worldUnitsPerPixel(view.camera, getViewCanvas(view), floor);
        preview.stem.visible = true;
        preview.footprint.visible = units !== null && isGroundVisible(view.camera);
        if (units === null) return;
        preview.footprint.scale.setScalar(footprintSizePixels * units / (2 * footprintRadius));
        preview.footprint.rotation.set(-Math.PI / 2, 0, 0);
        preview.footprint.position.set(0, units * 0.5, 0);
    }
    return { update, cancel, scaleForView, addView, removeView, isActive: () => activeDrag !== null, dispose };
}
