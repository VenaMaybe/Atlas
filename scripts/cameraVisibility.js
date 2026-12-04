// @ts-check
import * as THREE from 'three';

/** Test bounds in camera space. Extracting planes from projection * world-view
 * loses the tiny far plane when kilometer scenes sit at light-year coordinates.
 * @param {import('./views.js').MapCamera} camera */
export function createCameraVisibility(camera) {
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
    const origin = camera.getWorldPosition(new THREE.Vector3());
    const rotation = camera.getWorldQuaternion(new THREE.Quaternion()).invert();
    const sphere = new THREE.Sphere();
    return {
        /** @param {THREE.Object3D} object */
        intersectsObject(object) {
            if (object instanceof THREE.Sprite) {
                sphere.center.set(0, 0, 0);
                sphere.radius = Math.SQRT1_2 + object.center.distanceTo(new THREE.Vector2(0.5, 0.5));
            } else {
                const bounded = /** @type {THREE.Mesh & {boundingSphere?: THREE.Sphere | null, computeBoundingSphere?: () => void}} */ (object);
                if (bounded.boundingSphere !== undefined) {
                    if (bounded.boundingSphere === null) bounded.computeBoundingSphere?.();
                    if (!bounded.boundingSphere) return true;
                    sphere.copy(bounded.boundingSphere);
                } else {
                    if (!bounded.geometry) return true;
                    if (!bounded.geometry.boundingSphere) bounded.geometry.computeBoundingSphere();
                    if (!bounded.geometry.boundingSphere) return true;
                    sphere.copy(bounded.geometry.boundingSphere);
                }
            }
            sphere.applyMatrix4(object.matrixWorld);
            sphere.center.sub(origin).applyQuaternion(rotation);
            return frustum.intersectsSphere(sphere);
        }
    };
}

/** Supply stable visibility to Three's renderer without changing authored flags,
 * shared materials, camera transforms, or the visibility of an object's children.
 * @param {THREE.Scene} scene @param {import('./views.js').MapCamera} camera
 * @param {() => void} draw */
export function withCameraRelativeCulling(scene, camera, draw) {
    scene.updateMatrixWorld(true);
    const visibility = createCameraVisibility(camera);
    /** @type {{object:THREE.Object3D, mask:number}[]} */
    const changed = [];
    try {
        scene.traverseVisible(object => {
            if (!object.frustumCulled || !(object instanceof THREE.Mesh || object instanceof THREE.Line ||
                object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
            changed.push({object, mask:object.layers.mask});
            object.frustumCulled = false;
            if (!visibility.intersectsObject(object)) object.layers.mask = 0;
        });
        draw();
    } finally {
        for (const {object, mask} of changed) { object.frustumCulled = true; object.layers.mask = mask; }
    }
}
