// @ts-check
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** @type {WeakMap<HTMLCanvasElement, AbortController>} */
const inputEvents = new WeakMap();

/** @typedef {THREE.PerspectiveCamera | THREE.OrthographicCamera} MapCamera */
/**
 * One fully initialized viewport, shared by tools through type-only imports.
 * @typedef {object} View
 * @property {HTMLElement} element
 * @property {MapCamera} camera
 * @property {THREE.WebGLRenderer} renderer
 * @property {OrbitControls} controls
 */

/** @param {string} selector @param {MapCamera} camera @returns {View} */
export function createMapView(selector, camera) {
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing view container: ${selector}`);
    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const events = new AbortController();
    inputEvents.set(renderer.domElement, events);
    // Browser autoscroll starts on middle mousedown. Cancel its default action while
    // leaving pointer events available to OrbitControls for camera panning.
    renderer.domElement.addEventListener("mousedown", event => {
        if (event.button === 1) event.preventDefault();
    }, { signal: events.signal });
    const controls = new OrbitControls(camera, renderer.domElement);
    // OrbitControls zooms multiplicatively: each wheel step changes a percentage
    // of the current distance (or orthographic zoom), at every editing scale.
    controls.zoomSpeed = 2;
    controls.enableRotate = camera instanceof THREE.PerspectiveCamera;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN };
    controls.update();
    controls.saveState();
    return { element, camera, renderer, controls };
}

/** @param {View[]} views @param {number} [orthographicHeight] */
export function resizeMapViews(views, orthographicHeight = 20) {
    for (const { element, renderer, camera } of views) {
        const width = element.clientWidth;
        const height = element.clientHeight;
        if (width === 0 || height === 0) continue;
        renderer.setSize(width, height, false);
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
    for (const { renderer, controls } of views) {
        inputEvents.get(renderer.domElement)?.abort();
        inputEvents.delete(renderer.domElement);
        renderer.setAnimationLoop(null);
        controls.dispose();
        renderer.dispose();
        renderer.domElement.remove();
    }
}
