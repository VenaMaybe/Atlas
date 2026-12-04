// @ts-check
import * as THREE from "three";
import {createCameraControls,bindCameraSurface} from "../libraries/interaction/cameraControls.js";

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
 * @property {import('three/addons/controls/OrbitControls.js').OrbitControls} controls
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
    const controls = createCameraControls(camera, canvas);
    const view = { element, camera, renderer, canvas, rendering, controls };
    bindCameraSurface(canvas,()=>view,events.signal);
    return view;
}

/** Change lenses without replacing the editor's canvas or GPU context.
 * @param {View} view @param {MapCamera} camera @param {THREE.Vector3} target
 */
export function replaceMapCamera(view, camera, target) {
    view.controls.dispose();
    view.camera = camera;
    view.controls = createCameraControls(camera, getViewCanvas(view));
    view.controls.target.copy(target);
    view.controls.update(); view.controls.saveState();
    resizeMapViews([view]);
}

/** @param {View[]} views @param {number} [orthographicHeight] */
export function resizeMapViews(views, orthographicHeight = 20) {
    for (const view of views) {
        const { element, renderer, camera, rendering } = view;
        if (element.clientWidth === 0 || element.clientHeight === 0) continue;
        if (rendering) rendering.resize(getViewCanvas(view), element.clientWidth, element.clientHeight);
        const width=rendering?getViewCanvas(view).clientWidth:element.clientWidth;
        const height=rendering?getViewCanvas(view).clientHeight:element.clientHeight;
        if(!width||!height)continue;
        if(!rendering)renderer.setSize(width,height,false);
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
