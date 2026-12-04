// @ts-check
import * as THREE from "three";
import { axesForPlane } from './planes.js';

/** Raycast near the editing origin, using lens coefficients rather than unprojecting
 * a point on the near plane. Mouse precision must not depend on render clipping distances.
 */
export function createFloorPointer() {
    const ray = new THREE.Ray();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const rotation = new THREE.Quaternion();
    const offset = new THREE.Vector3();

    /** @param {import('./spatial.js').MapCamera} camera
     * @param {THREE.Vector2} pointer
     * @param {THREE.Vector3} origin
     * @param {THREE.Vector3} result
     * @param {import('./planes.js').ViewPlane} [plane]
     * @returns {THREE.Vector3 | null}
     */
    function intersect(camera, pointer, origin, result, plane = 'xz') {
        const normal=new THREE.Vector3();normal[axesForPlane(plane).normal]=1;
        return intersectNormal(camera,pointer,origin,normal,result);
    }
    /** @param {import('./spatial.js').MapCamera} camera @param {THREE.Vector2} pointer
     * @param {THREE.Vector3} origin @param {THREE.Vector3} normal @param {THREE.Vector3} result */
    function intersectNormal(camera,pointer,origin,normal,result) {
        if(![normal.x,normal.y,normal.z].every(Number.isFinite)||normal.lengthSq()===0)return null;
        floor.normal.copy(normal).normalize();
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
        if (camera instanceof THREE.OrthographicCamera) {
            // The visible orthographic column extends in both directions from
            // the eye; a forward-only ray drops the rear half of a zoomed-out grid.
            const denominator = floor.normal.dot(ray.direction);
            const distance = floor.distanceToPoint(ray.origin);
            if (denominator === 0) return distance === 0 ? result.copy(ray.origin).add(origin) : null;
            return result.copy(ray.direction).multiplyScalar(-distance / denominator).add(ray.origin).add(origin);
        }
        const hit = ray.intersectPlane(floor, result);
        return hit ? hit.add(origin) : null;
    }
    return { intersect,intersectNormal };
}
