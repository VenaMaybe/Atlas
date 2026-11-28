// @ts-check
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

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
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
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
            camera.top = orthographicHeight / 2;
            camera.bottom = -orthographicHeight / 2;
            camera.left = -orthographicHeight * width / height / 2;
            camera.right = -camera.left;
        }
        camera.updateProjectionMatrix();
    }
}

/** @param {View[]} views */
export function disposeMapViews(views) {
    for (const { renderer, controls } of views) {
        renderer.setAnimationLoop(null);
        controls.dispose();
        renderer.dispose();
        renderer.domElement.remove();
    }
}
