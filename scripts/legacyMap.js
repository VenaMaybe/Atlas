// @ts-check
import { createMapRendering } from "./mapRendering.js";
import { createGalaxyLayer } from './galaxyLayer.js';
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createMapView, resizeMapViews, disposeMapViews } from "./views.js";
import { createWorldStore, GALACTIC_SPACE_ID } from "./worldStore.js";
import { createEditingContext } from "./editingContext.js";
import { createCelestialLayer } from "./celestialLayer.js";
import { createRenderSettings } from "./renderSettings.js";
import { scaleMeshToPixels } from "./screenSize.js";
import { updateCameraClipping } from "./cameraClipping.js";
import { createCursorController } from "./cursor.js";
import { createPositionPlacementTool } from "./positionPlacement.js";
import { createSelectionState } from "./selectionState.js";
import { createSelectionTool } from "./selectionTool.js";
import { createHistory } from "./history.js";
import { createEditorUI } from "./editorUI.js";
import { createEditorCommands } from "./editorCommands.js";
import { createMapNavigation } from "./mapNavigation.js";
import { createGridController } from "./gridController.js";
import { createMapGrid, createDemoCube, sceneBackground, originSizePixels } from "./visualAssets.js";

// Composition root: connect data, editing context, visuals, and interaction tools here.
const scene = new THREE.Scene();
scene.background = new THREE.Color(sceneBackground);
const store = createWorldStore();
const space = store.getSpace(GALACTIC_SPACE_ID);
if (!space) throw new Error("Missing galactic coordinate space.");
const context = createEditingContext(space);
const unsubscribeSpace = store.subscribe(change => {
    if (change.type === "project-replaced" || change.type === "project-updated") {
        const next = store.getSpace(GALACTIC_SPACE_ID);
        if (next) {
            context.setRootUnit(next.unit);
            const current = store.getSpace(context.spaceId);
            if (current) context.setSpace(current);
            else navigation.enterSpace(next, { x: 0, y: 0, z: 0 });
        }
    }
});

// The grid belongs to the editing frame. Saved system positions do not.
const grid = createMapGrid();
context.frame.add(grid);
const gridController = createGridController(grid, context);
scene.add(context.frame);
const selectionState = createSelectionState();
const history = createHistory(store, selectionState);
const renderSettings = createRenderSettings();
const celestialScene = createCelestialLayer(scene, store, context, selectionState, renderSettings);

const perspectiveCamera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
perspectiveCamera.position.set(4, 3, 6);
const topDownCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
topDownCamera.position.set(0, 50, 0);
topDownCamera.up.set(0, 0, -1);
topDownCamera.lookAt(0, 0, 0);
topDownCamera.zoom = 0.9;
topDownCamera.updateProjectionMatrix();
const rendering = createMapRendering();
const galaxyScene = createGalaxyLayer(rendering,store);
const views = [
    createMapView("#placer-container", topDownCamera, rendering),
    createMapView("#map-container", perspectiveCamera, rendering)
];
const resize = () => resizeMapViews(views);
resize();
const resizeObserver = new ResizeObserver(resize);
for (const view of views) resizeObserver.observe(view.element);

// Retain the demonstration cube while the editor is being developed.
const cube = createDemoCube();
scene.add(cube);
const cursor = createCursorController(scene, views, context);
const navigation = createMapNavigation(views, context);
// These callbacks run after both tools have been created. Commands own the shared actions.
const commands = createEditorCommands({
    store, selection: selectionState, history, context, navigation,
    cancelTools() {
        placement.cancel();
        selectionTool.clear();
    },
    isBusy: () => placement.isActive() || selectionTool.isActive()
});
const placement = createPositionPlacementTool({
    scene, views, cursor, context,
    onConfirm(position) {
        try { commands.placeEntity(position); }
        catch (error) {
            const status = document.getElementById("editor-status");
            if (status) status.textContent = error instanceof Error ? error.message : String(error);
        }
    }
});
const selectionTool = createSelectionTool({
    scene, views, context, targets: celestialScene, selection: selectionState,
    onFocus: commands.focusEntity,
    isBlocked: () => placement.isActive()
});
const editorUI = createEditorUI({
    store, selection: selectionState, history, commands, context, renderSettings
});

/**
 * Public integration hook: focus around a system without moving its saved position.
 * @param {string} id
 */
export function focusOnEntity(id) {
    commands.focusEntity(id);
}

// Module-level integration points for future selection/inspector/persistence UI.
export { store as worldStore, context as editingContext, selectionState, history, commands, renderSettings, celestialScene };

/** Update shared state once; apply screen-size compensation before rendering each camera.
 * @param {number} time Animation timestamp in milliseconds.
 */
function animate(time) {
    cube.rotation.x = time / 2000;
    cube.rotation.y = time / 1000;
    for (const view of views) view.controls.update();
    cursor.update();
    placement.update();
    galaxyScene.prepare(views.length);
    for (const view of views) {
        rendering.resize(getViewCanvas(view), view.element.clientWidth, view.element.clientHeight);
        celestialScene.prepareForView(view);
        gridController.prepareForView(view);
        cursor.scaleForView(view);
        placement.scaleForView(view);
        cube.visible = scaleMeshToPixels(cube, view, originSizePixels, 1);
        updateCameraClipping(scene, view.camera, view.controls.target);
        rendering.render(view, scene, true);
    }
}
views[0].renderer.setAnimationLoop(animate);

/** Clean up listeners and per-instance GPU resources when the page is left.
 * Shared visualAssets materials/geometries last for the lifetime of this page.
 */
function dispose() {
    resizeObserver.disconnect();
    editorUI.dispose();
    unsubscribeSpace();
    selectionTool.dispose();
    placement.dispose();
    cursor.dispose();
    celestialScene.dispose();
    gridController.dispose();
    galaxyScene.dispose();
    disposeMapViews(views); rendering.dispose();
}
window.addEventListener("pagehide", event => {
    // A cached page is paused by the browser and must still work when navigating back.
    if (!event.persisted) dispose();
});
