// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { scaleMeshToPixels } from "./screenSize.js";
import { createFloorPointer } from "./floorPointer.js";
import { createCursorMarker, cursorDiameter, cursorSizePixels } from "./visualAssets.js";

/**
 * Draw a shared pointer on the editing plane; a tool can temporarily supply its position.
 * @param {THREE.Scene} scene
 * @param {import('./views.js').View[]} views
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createCursorController(scene, views, context) {
    const floorPointer = createFloorPointer();
    const mousePointer = new THREE.Vector2();
    const intersection = new THREE.Vector3();
    const marker = createCursorMarker();
    /** @type {Map<import('./views.js').View, AbortController>} */
    const bindings = new Map();
    let followingPointer = true;
    let valid = false;
    /** @type {import('./views.js').View | null} */
    let activeView = null;
    scene.add(marker);
    marker.visible = false;

    /** Return a fresh floor hit, or null when this view cannot see the editing plane. */
    function update() {
        if (!followingPointer || activeView === null) return;
        valid = floorPointer.intersect(activeView.camera, mousePointer, context.getOrigin(), intersection, activeView.plane) !== null;
        marker.visible = valid;
        if (valid) marker.position.copy(intersection);
    }

    /**
     * Read the actual event location instead of relying on the last animation frame.
     * @param {import('./views.js').View} view
     * @param {{clientX: number, clientY: number}} event
     * @returns {THREE.Vector3 | null}
     */
    function readPosition(view, event) {
        const rect = getViewCanvas(view).getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        activeView = view;
        mousePointer.set(
            (event.clientX - rect.left) / rect.width * 2 - 1,
            -(event.clientY - rect.top) / rect.height * 2 + 1
        );
        update();
        return locationClone();
    }

    /** @param {import('./views.js').View} view */
    function addView(view) {
        if (bindings.has(view)) return;
        const events = new AbortController();
        bindings.set(view, events);
        const canvas = getViewCanvas(view);
        // Observe movement before tools consume it to block camera controls during a drag.
        // The cursor controller is bound before the interaction tools.
        canvas.addEventListener("pointermove", event => {
            readPosition(view, event);
        }, { capture: true, signal: events.signal });
        canvas.addEventListener("pointerleave", () => {
            if (followingPointer && activeView === view) {
                activeView = null;
                marker.visible = valid = false;
            }
        }, { signal: events.signal });
    }
    for (const view of views) addView(view);

    /** @param {import('./views.js').View} view */
    function removeView(view) {
        bindings.get(view)?.abort(); bindings.delete(view);
        if (activeView === view) { activeView = null; marker.visible = valid = false; }
    }

    /** @param {import('./views.js').View} view */
    function scaleForView(view) {
        marker.visible = valid && scaleMeshToPixels(marker, view, cursorSizePixels, cursorDiameter);
    }

    /** Never report an old/default position as a valid new placement. @returns {THREE.Vector3 | null} */
    function locationClone() { return valid ? marker.position.clone() : null; }

    /** @param {boolean} enabled */
    function setFollowingPointer(enabled) { followingPointer = enabled; if (enabled) update(); }

    /** @param {import('./worldStore.js').Position} position */
    function setPosition(position) {
        marker.position.set(position.x, position.y, position.z);
        marker.visible = valid = true;
    }

    function dispose() {
        for (const view of bindings.keys()) removeView(view);
        marker.removeFromParent();
    }

    return { update, readPosition, scaleForView, locationClone, setFollowingPointer, setPosition, addView, removeView, dispose };
}

/** @typedef {ReturnType<typeof createCursorController>} CursorController */
