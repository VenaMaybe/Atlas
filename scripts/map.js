// @ts-check
import * as THREE from "three";
import { createMapView, resizeMapViews, disposeMapViews } from "./views.js";
import { createWorldStore, GALACTIC_SPACE_ID } from "./worldStore.js";
import { createEditingContext } from "./editingContext.js";
import { createSystemLayer } from "./systemLayer.js";
import { createCursorController } from "./cursor.js";
import { createPositionPlacementTool } from "./positionPlacement.js";
import { createSelectionState } from "./selectionState.js";
import { createSelectionTool } from "./selectionTool.js";
import { createMapGrid, createDemoCube, sceneBackground } from "./visualAssets.js";

// Composition root: connect data, editing context, visuals, and interaction tools here.
const scene = new THREE.Scene();
scene.background = new THREE.Color(sceneBackground);
const store = createWorldStore();
const space = store.getSpace(GALACTIC_SPACE_ID);
if (!space) throw new Error("Missing galactic coordinate space.");
const context = createEditingContext(space);

// The grid belongs to the editing frame. Saved system positions do not.
const grid = createMapGrid();
context.frame.add(grid);
scene.add(context.frame);
const selectionState = createSelectionState();
const systems = createSystemLayer(scene, store, context, selectionState);

const perspectiveCamera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
perspectiveCamera.position.set(4, 3, 6);
const topDownCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
topDownCamera.position.set(0, 50, 0);
topDownCamera.up.set(0, 0, -1);
topDownCamera.lookAt(0, 0, 0);
topDownCamera.zoom = 0.9;
topDownCamera.updateProjectionMatrix();
const views = [
    createMapView("#placer-container", topDownCamera),
    createMapView("#map-container", perspectiveCamera)
];
const events = new AbortController();
const resize = () => resizeMapViews(views);
resize();
const resizeObserver = new ResizeObserver(resize);
for (const view of views) resizeObserver.observe(view.element);

// Retain the demonstration cube while the editor is being developed.
const cube = createDemoCube();
scene.add(cube);
const cursor = createCursorController(scene, views, context);
const placement = createPositionPlacementTool({
    scene, views, cursor, context,
    onConfirm(position) {
        // The system layer reacts to the store event; no mesh creation in the tool.
        const system = store.addSystem("Unnamed system", position, context.spaceId);
        selectionState.setIds([system.id]);
    }
});
const selectionTool = createSelectionTool({
    scene, views, context, targets: systems, selection: selectionState,
    onFocus: focusOnSystem,
    isBlocked: () => placement.isActive()
});

/**
 * Integration hook for a future system-selection UI. Keep each camera's offset,
 * focus around this system, and make Space reset around the new editing origin.
 * Saved systems remain in the same shared coordinate space.
 * @param {string} systemId
 */
export function focusOnSystem(systemId) {
    const system = store.getSystem(systemId);
    if (!system || system.spaceId !== context.spaceId) throw new Error("System is not in the active space.");
    context.setOrigin(system.position);
    for (const view of views) {
        const offset = view.camera.position.clone().sub(view.controls.target);
        view.controls.target.set(system.position.x, system.position.y, system.position.z);
        view.camera.position.copy(view.controls.target).add(offset);
        view.controls.update();
        view.controls.saveState();
    }
}

// Module-level integration points for future selection/inspector/persistence UI.
export { store as worldStore, context as editingContext, selectionState };

window.addEventListener("keydown", event => {
    if (event.code !== "Space" || event.repeat || placement.isActive() || selectionTool.isActive()) return;
    if (event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    for (const view of views) view.controls.reset();
}, { signal: events.signal });

/** Update shared state once; apply screen-size compensation before rendering each camera.
 * @param {number} time Animation timestamp in milliseconds.
 */
function animate(time) {
    cube.rotation.x = time / 2000;
    cube.rotation.y = time / 1000;
    for (const view of views) view.controls.update();
    cursor.update();
    placement.update();
    for (const view of views) {
        cursor.scaleForView(view);
        view.renderer.render(scene, view.camera);
    }
}
views[0].renderer.setAnimationLoop(animate);

/** Clean up listeners and per-instance GPU resources when the page is left.
 * Shared visualAssets materials/geometries last for the lifetime of this page.
 */
function dispose() {
    events.abort();
    resizeObserver.disconnect();
    selectionTool.dispose();
    placement.dispose();
    cursor.dispose();
    systems.dispose();
    grid.geometry.dispose();
    const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const material of materials) material.dispose();
    disposeMapViews(views);
}
window.addEventListener("pagehide", event => {
    // A cached page is paused by the browser and must still work when navigating back.
    if (!event.persisted) dispose();
});
