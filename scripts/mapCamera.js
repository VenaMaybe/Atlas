// @ts-check
import * as THREE from 'three';

/** @typedef {'top' | 'front' | 'right' | 'free'} MapDirection */
/** @typedef {{direction: MapDirection, projection: 'orthographic' | 'perspective', reverse: boolean}} CameraSettings */
/** @param {MapDirection} direction @returns {import('./viewPlane.js').ViewPlane} */
export function directionPlane(direction) { return direction === 'front' ? 'xy' : direction === 'right' ? 'yz' : 'xz'; }

/** Vertical world span at the orbit target, independent of the lens type.
 * @param {import('./views.js').MapCamera} camera @param {THREE.Vector3} target
 */
export function cameraSpan(camera, target) {
    return camera instanceof THREE.OrthographicCamera ? (camera.top - camera.bottom) / camera.zoom :
        2 * camera.position.distanceTo(target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
}

/** Switch direction or projection while retaining the target and apparent scale.
 * @param {CameraSettings} settings @param {THREE.Vector3} target
 * @param {import('./views.js').MapCamera} [previous] @param {number} [initialSpan]
 * @returns {import('./views.js').MapCamera}
 */
export function cameraForSettings(settings, target, previous, initialSpan = 20 / 0.9) {
    const span = previous ? cameraSpan(previous, target) : initialSpan;
    const camera = settings.projection === 'perspective' ? new THREE.PerspectiveCamera(75, 1, 0.1, 1000) :
        new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.1, 1000);
    const direction = new THREE.Vector3();
    if (settings.direction === 'free') {
        if (previous) direction.copy(previous.position).sub(target).normalize();
        else direction.set(4, 3, 6).normalize();
    } else direction[settings.direction === 'top' ? 'y' : settings.direction === 'front' ? 'z' : 'x'] = settings.reverse ? -1 : 1;
    const distance = camera instanceof THREE.PerspectiveCamera ? span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) :
        previous ? previous.position.distanceTo(target) : initialSpan * 2.25;
    camera.position.copy(target).addScaledVector(direction, Math.max(distance, Number.MIN_VALUE));
    // Z is screen-up only for a locked overhead map. Orbiting cameras always use
    // world Y as vertical, so the X/Z floor remains the ground after a view change.
    if (settings.direction === 'top' && settings.projection === 'orthographic') camera.up.set(0, 0, settings.reverse ? 1 : -1);
    camera.userData.viewHeight = span;
    camera.userData.freeOrbit = settings.direction === 'free';
    camera.userData.mapDirection = settings.direction;
    camera.userData.reverse = settings.reverse;
    camera.lookAt(target); camera.updateProjectionMatrix();
    return camera;
}
