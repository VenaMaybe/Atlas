// @ts-check
import * as THREE from 'three';

/** Keep the point under an orthographic pointer fixed without unprojecting a depth.
 * Using only the lens's X/Y coefficients avoids precision loss from enormous clipping ranges.
 * @param {THREE.OrthographicCamera} camera
 * @param {THREE.Vector3} target OrbitControls target, translated with the camera.
 * @param {THREE.Vector2} pointer Normalized canvas coordinates.
 * @param {number} zoom
 */
export function zoomOrthographicAtPointer(camera, target, pointer, zoom) {
    if (!Number.isFinite(zoom) || zoom <= 0 || zoom === camera.zoom) return;
    const lens = camera.projectionMatrix.elements;
    const beforeX = (pointer.x - lens[12]) / lens[0];
    const beforeY = (pointer.y - lens[13]) / lens[5];
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    const after = camera.projectionMatrix.elements;
    const shift = new THREE.Vector3(beforeX - (pointer.x - after[12]) / after[0],
        beforeY - (pointer.y - after[13]) / after[5], 0);
    shift.applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    camera.position.add(shift);
    target.add(shift);
    camera.updateMatrixWorld();
}
