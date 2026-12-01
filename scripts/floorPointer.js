// @ts-check
import * as THREE from "three";
import { axesForPlane } from './viewPlane.js';

/** Raycast near the editing origin, using lens coefficients rather than unprojecting
 * a point on the near plane. Mouse precision must not depend on render clipping distances.
 */
export function createFloorPointer() {
    const ray = new THREE.Ray();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const rotation = new THREE.Quaternion();
    const offset = new THREE.Vector3();

    /** @param {import('./views.js').MapCamera} camera
     * @param {THREE.Vector2} pointer
     * @param {THREE.Vector3} origin
     * @param {THREE.Vector3} result
     * @param {import('./viewPlane.js').ViewPlane} [plane]
     * @returns {THREE.Vector3 | null}
     */
    function intersect(camera, pointer, origin, result, plane = 'xz') {
        floor.normal.set(0, 0, 0);
        floor.normal[axesForPlane(plane).normal] = 1;
        camera.updateMatrixWorld();
        const lens = camera.projectionMatrix.elements;
        camera.getWorldPosition(ray.origin).sub(origin);
        camera.getWorldQuaternion(rotation);
        if (camera instanceof THREE.PerspectiveCamera) {
            // These coefficients include FOV, aspect, zoom and off-center view offsets,
            // but do not use the near/far coefficients of the projection matrix.
            ray.direction.set((pointer.x + lens[8]) / lens[0], (pointer.y + lens[9]) / lens[5], -1)
                .normalize().applyQuaternion(rotation);
        } else {
            offset.set((pointer.x - lens[12]) / lens[0], (pointer.y - lens[13]) / lens[5], 0)
                .applyQuaternion(rotation);
            ray.origin.add(offset);
            ray.direction.set(0, 0, -1).applyQuaternion(rotation);
        }
        const hit = ray.intersectPlane(floor, result);
        return hit ? hit.add(origin) : null;
    }
    return { intersect };
}
