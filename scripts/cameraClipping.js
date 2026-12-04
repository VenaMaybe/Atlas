// @ts-check
import * as THREE from "three";

/** Fit the depth range to everything being drawn, after per-view sizes are applied.
 * This includes the zoom-scaled grid, footprints, stems, labels and physical bodies.
 * It never changes the camera's position, field of view or zoom.
 * @param {THREE.Scene} scene
 * @param {import('./views.js').MapCamera} camera
 * @param {THREE.Vector3} target
 */
export function updateCameraClipping(scene, camera, target) {
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const sphere = new THREE.Sphere();
    const offset = new THREE.Vector3();
    const focusDistance = cameraPosition.distanceTo(target);
    let nearest = Infinity;
    let farthest = focusDistance;
    let backmost = 0;

    scene.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points)) return;
        const geometry = object.geometry;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        if (!geometry.boundingSphere || geometry.boundingSphere.isEmpty()) return;
        sphere.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld);
        const depth = offset.copy(sphere.center).sub(cameraPosition).dot(forward);
        const end = depth + sphere.radius;
        // Orthographic zoom changes the column width without moving the eye.
        // Its scene column, like the galaxy field, can extend behind that eye.
        if (end <= 0 && !(camera instanceof THREE.OrthographicCamera)) return;
        // A sphere straddling the camera (often the ground grid's broad bound)
        // does not locate a surface directly in front of the lens. Treating it
        // as zero collapses near to machine epsilon and degenerates projection.
        const start = depth - sphere.radius;
        if (camera instanceof THREE.OrthographicCamera) backmost = Math.min(backmost, start);
        if (start > 0) nearest = Math.min(nearest, start);
        farthest = Math.max(farthest, end);
    });

    // A bounding sphere crossing the camera requires a very small near plane.
    // Logarithmic depth is already enabled on the renderers for this wide range.
    // Use the focus-relative fallback for crossing bounds, while positive bounds
    // still protect genuinely close bodies independently of the scene's far extent.
    const minimum = Math.max(1e-30, focusDistance * Number.EPSILON);
    const forwardNear = Math.max(minimum, Math.min(focusDistance * 1e-6, nearest * 0.1));
    const near = backmost < 0 ? backmost - Math.max(minimum, (farthest - backmost) * 0.01) : forwardNear;
    const far = Math.max(farthest * 1.25, near * 1000);
    if (camera.near !== near || camera.far !== far) {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
    }
}
