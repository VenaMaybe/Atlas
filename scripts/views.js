// @ts-check
import * as THREE from "three";
import { zoomOrthographicAtPointer } from "./orthographicZoom.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { getViewCanvas } from './viewSurface.js';
export { getViewCanvas } from './viewSurface.js';

/** @type {WeakMap<HTMLCanvasElement, AbortController>} */
const inputEvents = new WeakMap();

/** @typedef {THREE.PerspectiveCamera | THREE.OrthographicCamera} MapCamera */
/**
 * One fully initialized viewport, shared by tools through type-only imports.
 * @typedef {object} View
 * @property {HTMLElement} element
 * @property {MapCamera} camera
 * @property {THREE.WebGLRenderer} renderer
 * @property {HTMLCanvasElement} [canvas] Window-local display/input surface; independent of the GPU owner.
 * @property {ReturnType<import('./mapRendering.js').createMapRendering>} [rendering] Shared rendering owner for workspace Map Views.
 * @property {OrbitControls} controls
 * @property {import('./viewPlane.js').ViewPlane} [plane] Editing plane for placement and selection.
 * @property {(mode?:'view'|'home') => void} [reset] Restore the editor's default camera around the editing focus.
 * @property {() => void} [framed] Remember the fitted span as this editor's reset scale.
 */

/** @param {string | HTMLElement} container @param {MapCamera} camera
 * @param {ReturnType<import('./mapRendering.js').createMapRendering>} rendering @returns {View} */
export function createMapView(container, camera, rendering) {
    const element = typeof container === 'string' ? document.querySelector(container) : container;
    if (!(element instanceof HTMLElement)) throw new Error(`Missing view container: ${container}`);
    const renderer = rendering.renderer, canvas = rendering.createSurface(element);
    const events = new AbortController();
    inputEvents.set(canvas, events);
    // Browser autoscroll starts on middle mousedown. Cancel its default action while
    // leaving pointer events available to OrbitControls for camera panning.
    canvas.addEventListener("mousedown", event => {
        if (event.button === 1) event.preventDefault();
    }, { signal: events.signal });
    const controls = createMapControls(camera, canvas);
    const view = { element, camera, renderer, canvas, rendering, controls };
    // Orthographic pointer zoom uses lens offsets instead of near/far unprojection.
    const pointer = new THREE.Vector2();
    canvas.addEventListener("wheel", event => {
        const { camera, controls } = view;
        if (!(camera instanceof THREE.OrthographicCamera)) return;
        // Placement and box selection disable controls and keep their own wheel behavior.
        if (!controls.enabled || !controls.enableZoom || event.buttons !== 0) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
            1 - (event.clientY - rect.top) / rect.height * 2);
        const mode = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
        const delta = event.deltaY * mode * (event.ctrlKey ? 10 : 1);
        const zoom = camera.zoom * Math.pow(0.95, controls.zoomSpeed * delta * 0.01);
        zoomOrthographicAtPointer(camera, controls.target, pointer,
            Math.max(controls.minZoom, Math.min(controls.maxZoom, zoom)));
        controls.update();
    }, { capture: true, passive: false, signal: events.signal });
    return view;
}

/** @param {MapCamera} camera @param {HTMLCanvasElement} canvas */
function createMapControls(camera, canvas) {
    const orbit = camera instanceof THREE.PerspectiveCamera || camera.userData.freeOrbit === true;
    // OrbitControls derives its rotation basis at construction, so normalize up first.
    if (orbit) camera.up.set(0, 1, 0);
    const controls = new OrbitControls(camera, canvas);
    controls.zoomSpeed = 2;
    controls.enableRotate = orbit;
    controls.mouseButtons = {
        LEFT: orbit ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.PAN
    };
    controls.update();
    controls.saveState();
    return controls;
}

/** Change lenses without replacing the editor's canvas or GPU context.
 * @param {View} view @param {MapCamera} camera @param {THREE.Vector3} target
 */
export function replaceMapCamera(view, camera, target) {
    view.controls.dispose();
    view.camera = camera;
    view.controls = createMapControls(camera, getViewCanvas(view));
    view.controls.target.copy(target);
    view.controls.update(); view.controls.saveState();
    resizeMapViews([view]);
}

/** @param {View[]} views @param {number} [orthographicHeight] */
export function resizeMapViews(views, orthographicHeight = 20) {
    for (const view of views) {
        const { element, renderer, camera, rendering } = view;
        const width = element.clientWidth;
        const height = element.clientHeight;
        if (width === 0 || height === 0) continue;
        if (rendering) rendering.resize(getViewCanvas(view), width, height);
        else renderer.setSize(width, height, false);
        if (camera instanceof THREE.PerspectiveCamera) {
            camera.aspect = width / height;
        } else {
            const viewHeight = camera.userData.viewHeight ?? orthographicHeight;
            camera.top = viewHeight / 2;
            camera.bottom = -viewHeight / 2;
            camera.left = -viewHeight * width / height / 2;
            camera.right = -camera.left;
        }
        camera.updateProjectionMatrix();
    }
}

/** @param {View[]} views */
export function disposeMapViews(views) {
    for (const view of views) {
        const { renderer, controls, rendering } = view, canvas = getViewCanvas(view);
        inputEvents.get(canvas)?.abort();
        inputEvents.delete(canvas);
        controls.dispose();
        if (rendering) rendering.removeSurface(canvas);
        else { renderer.setAnimationLoop(null); renderer.dispose(); canvas.remove(); }
    }
}
