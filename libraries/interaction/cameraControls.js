// @ts-check
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {zoomOrthographicAtPointer} from './orthographicZoom.js';

/** @param {import('./spatial.js').MapCamera} camera @param {HTMLCanvasElement} canvas */
export function createCameraControls(camera, canvas) {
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

/** Attach once per surface; read current controls after lens/mode replacements.
 * Camera gestures keep their existing modifier mappings; Shift never changes speed.
 * @param {HTMLCanvasElement} canvas
 * @param {()=>{camera:import('./spatial.js').MapCamera,controls:OrbitControls}} read
 * @param {AbortSignal} [signal] */
export function bindCameraSurface(canvas,read,signal){
    const events=new AbortController();signal?.addEventListener('abort',()=>events.abort(),{once:true});
    if(signal?.aborted)events.abort();
    // Browser autoscroll starts on middle mousedown. Cancel its default action while
    // leaving pointer events available to OrbitControls for camera panning.
    canvas.addEventListener("mousedown", event => {
        if (event.button === 1) event.preventDefault();
    }, { signal: events.signal });
    // Orthographic pointer zoom uses lens offsets instead of near/far unprojection.
    const pointer = new THREE.Vector2();
    canvas.addEventListener("wheel", event => {
        const { camera, controls } = read();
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
    return {dispose:()=>events.abort()};
}
