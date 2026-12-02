// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createSelectionBox } from "./visualAssets.js";
import { createFloorPointer } from "./floorPointer.js";
import { axesForPlane, orientToPlane, planeRotation } from './viewPlane.js';

/** @typedef {ReturnType<import('./celestialLayer.js').CelestialLayer['getFootprints']>[number]} Footprint */
/** @typedef {{minX: number, maxX: number, minZ: number, maxZ: number}} GroundBounds */

/** Select any footprint overlapping the rectangle, including partially covered rings.
 * @param {Footprint} footprint @param {GroundBounds} bounds
 */
export function footprintOverlapsBounds(footprint, bounds) {
    const x = Math.max(bounds.minX, Math.min(footprint.x, bounds.maxX));
    const z = Math.max(bounds.minZ, Math.min(footprint.z, bounds.maxZ));
    return (x - footprint.x) ** 2 + (z - footprint.z) ** 2 <= footprint.radius ** 2;
}

/**
 * Select projected footprints with a click or a Shift-left-drag on the editing floor.
 * The rectangle is world-aligned geometry, not a screen-space HTML overlay.
 * @param {object} options
 * @param {THREE.Scene} options.scene
 * @param {import('./views.js').View[]} options.views
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {import('./celestialLayer.js').CelestialLayer} options.targets
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {(id: string) => void} options.onFocus
 * @param {() => boolean} [options.isBlocked] True while another tool owns input.
 */
export function createSelectionTool({ scene, views, context, targets, selection, onFocus, isBlocked = () => false }) {
    const events = new AbortController();
    /** @type {Map<import('./views.js').View, AbortController>} */
    const bindings = new Map();
    const box = createSelectionBox();
    scene.add(box);
    const floorPointer = createFloorPointer();
    const pointer = new THREE.Vector2();
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    /** @type {Map<import('./views.js').View, boolean>} */
    const previousControlStates = new Map();
    /** @type {{view: import('./views.js').View, pointerId: number, x: number, y: number, distance: number} | null} */
    let drag = null;
    /** @type {{view: import('./views.js').View, pointerId: number, x: number, y: number, distance: number} | null} */
    let click = null;

    /** @param {import('./views.js').View} view @param {{clientX: number, clientY: number}} event */
    function groundHit(view, event) {
        const rect = getViewCanvas(view).getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
            -(event.clientY - rect.top) / rect.height * 2 + 1);
        const point = floorPointer.intersect(view.camera, pointer, context.getOrigin(), new THREE.Vector3(), view.plane);
        // Selection bounds use two coordinates; map side-view Y into the second slot.
        if (point) { const axes = axesForPlane(view.plane); point.set(point[axes.u], context.getOrigin().y, point[axes.v]); }
        return point;
    }

    /** Release input ownership without removing a completed selection rectangle. */
    function finishDrag() {
        const previous = drag;
        drag = null;
        for (const [view, enabled] of previousControlStates) view.controls.enabled = enabled;
        previousControlStates.clear();
        if (previous) {
            const canvas = getViewCanvas(previous.view);
            if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
        }
    }

    function clear() {
        click = null;
        finishDrag();
        box.visible = false;
        selection.clear();
    }

    /** @param {THREE.Vector3 | null} point @param {import('./views.js').View} view @param {boolean} [additive] */
    function selectSingle(point, view, additive = false) {
        box.visible = false;
        if (!point) { if (!additive) selection.clear(); return null; }
        let nearestDistance = Infinity;
        /** @type {string | null} */
        let nearest = null;
        for (const footprint of targets.getFootprints(view)) {
            const distance = (point.x - footprint.x) ** 2 + (point.z - footprint.z) ** 2;
            if (distance <= footprint.pickRadius ** 2 && distance < nearestDistance) {
                nearestDistance = distance;
                nearest = footprint.id;
            }
        }
        if (additive) {
            if (nearest) {
                const ids = new Set(selection.getIds());
                if (ids.has(nearest)) ids.delete(nearest); else ids.add(nearest);
                selection.setIds(ids);
            }
        } else selection.setIds(nearest ? [nearest] : []);
        return nearest;
    }

    /** @param {THREE.Vector3} point @param {import('./views.js').View} view */
    function updateBox(point, view) {
        end.copy(point);
        const bounds = {
            minX: Math.min(start.x, end.x), maxX: Math.max(start.x, end.x),
            minZ: Math.min(start.z, end.z), maxZ: Math.max(start.z, end.z)
        };
        const width = bounds.maxX - bounds.minX;
        const depth = bounds.maxZ - bounds.minZ;
        const origin = context.getOrigin(), axes = axesForPlane(view.plane);
        box.position.copy(orientToPlane(new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2), view.plane));
        box.position[axes.normal] = origin[axes.normal];
        box.quaternion.copy(planeRotation(view.plane));
        box.visible = width > 0 && depth > 0;
        box.scale.set(Math.max(width, Number.MIN_VALUE), context.gridScale, Math.max(depth, Number.MIN_VALUE));
        selection.setIds(targets.getFootprints(view).filter(footprint =>
            footprintOverlapsBounds(footprint, bounds)).map(footprint => footprint.id));
    }

    /** @param {import('./views.js').View} view */
    function addView(view) {
        if (bindings.has(view)) return;
        const events = new AbortController();
        bindings.set(view, events);
        const canvas = getViewCanvas(view);
        // Capture phase runs before OrbitControls, which otherwise pans on Shift-left-drag.
        canvas.addEventListener("pointerdown", event => {
            if (isBlocked()) return;
            if (drag && event.button === 0) return;
            // Camera gestures preserve selection. A plain left click is resolved on release.
            if (event.button === 2) { clear(); return; }
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.shiftKey) {
                const point = groundHit(view, event);
                if (!point) return;
                click = null;
                finishDrag();
                box.visible = false;
                event.preventDefault();
                event.stopImmediatePropagation();
                start.copy(point);
                end.copy(point);
                drag = { view, pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
                for (const current of views) {
                    previousControlStates.set(current, current.controls.enabled);
                    current.controls.enabled = false;
                }
                try { canvas.setPointerCapture(event.pointerId); }
                catch (error) { clear(); throw error; }
            } else {
                // Observe ordinary clicks; leave actual left-drag orbiting to OrbitControls.
                click = { view, pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
            }
        }, { capture: true, signal: events.signal });

        canvas.addEventListener("pointermove", event => {
            const current = drag ?? click;
            if (!current || current.view !== view || current.pointerId !== event.pointerId) return;
            current.distance = Math.max(current.distance,
                (event.clientX - current.x) ** 2 + (event.clientY - current.y) ** 2);
            if (drag) {
                event.preventDefault();
                event.stopImmediatePropagation();
                const point = groundHit(view, event);
                if (point && drag.distance > 16) updateBox(point, view);
            }
        }, { capture: true, signal: events.signal });

        canvas.addEventListener("pointerup", event => {
            if (event.button !== 0) return;
            if (drag?.view === view && drag.pointerId === event.pointerId) {
                event.preventDefault();
                event.stopImmediatePropagation();
                const point = groundHit(view, event);
                const distance = Math.max(drag.distance,
                    (event.clientX - drag.x) ** 2 + (event.clientY - drag.y) ** 2);
                if (distance <= 16) selectSingle(point, view, true);
                else if (point) updateBox(point, view);
                finishDrag();
            } else if (click?.view === view && click.pointerId === event.pointerId) {
                const previous = click;
                click = null;
                const distance = Math.max(previous.distance,
                    (event.clientX - previous.x) ** 2 + (event.clientY - previous.y) ** 2);
                if (!isBlocked() && distance <= 16) selectSingle(groundHit(view, event), view);
            }
        }, { capture: true, signal: events.signal });

        canvas.addEventListener("dblclick", event => {
            if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey ||
                event.altKey || drag || isBlocked()) return;
            const id = selectSingle(groundHit(view, event), view);
            if (id !== null) {
                event.preventDefault();
                onFocus(id);
            }
        }, { signal: events.signal });

        /** @param {PointerEvent} event */
        function cancelPointer(event) {
            if (drag?.view === view && drag.pointerId === event.pointerId) clear();
            if (click?.view === view && click.pointerId === event.pointerId) click = null;
        }
        canvas.addEventListener("pointercancel", cancelPointer, { signal: events.signal });
        canvas.addEventListener("lostpointercapture", cancelPointer, { signal: events.signal });
    }
    for (const view of views) addView(view);

    /** @param {import('./views.js').View} view */
    function removeView(view) {
        if (drag?.view === view) { finishDrag(); box.visible = false; }
        if (click?.view === view) click = null;
        bindings.get(view)?.abort(); bindings.delete(view);
        previousControlStates.delete(view);
    }

    window.addEventListener("pointerdown", event => {
        // Inspectors and project controls must be usable without deselecting their target.
        if (typeof Element !== "undefined" && event.target instanceof Element &&
            event.target.closest("[data-editor-ui], .area-header, .area-edge, .area-corner, .area-menu")) return;
        if (!views.some(view => getViewCanvas(view) === event.target)) clear();
    }, { capture: true, signal: events.signal });
    window.addEventListener("keydown", event => {
        if (event.defaultPrevented) return;
        if (typeof HTMLElement !== "undefined" && event.target instanceof HTMLElement &&
            event.target.closest("input, textarea, select, [contenteditable], [data-editor-ui], .area-menu, .workspace-dropdown-menu, .area-header, .blender-workspace.modal")) return;
        if (event.key === "Escape") clear();
        else if (event.key === "Enter" && !event.repeat && !drag && !isBlocked()) {
            const ids = selection.getIds();
            if (ids.length === 1) { event.preventDefault(); onFocus(ids[0]); }
        }
    }, { signal: events.signal });
    window.addEventListener("blur", () => {
        click = null;
        finishDrag();
    }, { signal: events.signal });
    const unsubscribeContext = context.subscribe(() => {
        click = null;
        finishDrag();
        // The old rectangle belongs to the previous floor, but selected IDs remain valid.
        box.visible = false;
    });

    function dispose() {
        events.abort();
        click = null; finishDrag();
        for (const view of bindings.keys()) removeView(view);
        unsubscribeContext();
        box.removeFromParent();
    }

    return { clear, hideBox() { box.visible = false; click = null; }, addView, removeView, isActive: () => drag !== null, dispose };
}
