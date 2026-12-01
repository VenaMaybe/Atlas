// @ts-check
import * as THREE from "three";
import { zoomOrthographicAtPointer } from "./orthographicZoom.js";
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
 * @property {'xz' | 'xy'} [plane] Editing plane; side views use X/Y.
 */

/** @param {string | HTMLElement} container @param {MapCamera} camera @returns {View} */
export function createMapView(container, camera) {
    const element = typeof container === 'string' ? document.querySelector(container) : container;
    if (!(element instanceof HTMLElement)) throw new Error(`Missing view container: ${container}`);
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
    // Orthographic pointer zoom uses lens offsets instead of near/far unprojection.
    if (camera instanceof THREE.OrthographicCamera) {
        const pointer = new THREE.Vector2();
        renderer.domElement.addEventListener("wheel", event => {
            // Placement and box selection disable controls and keep their own wheel behavior.
            if (!controls.enabled || !controls.enableZoom || event.buttons !== 0) return;
            const rect = renderer.domElement.getBoundingClientRect();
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
    }
    controls.enableRotate = camera instanceof THREE.PerspectiveCamera;
    controls.mouseButtons = {
        LEFT: camera instanceof THREE.OrthographicCamera ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN
    };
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
