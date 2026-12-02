// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";

/** Purpose:
 *      Utility functions to make any mesh screensize consistent (independent of camera distance).
 *      This is done by scaling the objects in a perframe animation.
*/

// Functions
/** how much world space fits into one screen pixel (zoom for orth, depth for per)
 * @param {THREE.PerspectiveCamera | THREE.OrthographicCamera} camera
 * @param {HTMLCanvasElement} canvas
 * @param {THREE.Vector3} worldPosition
 */
export function worldUnitsPerPixel(camera, canvas, worldPosition) {
    camera.updateMatrixWorld();

    let visibleWorldHeight;

    // messing with instanceof for type definitions but so stupid instead of camera.isOrth...
    if (camera instanceof THREE.OrthographicCamera) {
        visibleWorldHeight = (camera.top - camera.bottom) / camera.zoom;
    } else if (camera instanceof THREE.PerspectiveCamera) {
        // Subtract nearby positions before rotating. Multiplying a large absolute
        // position by the inverse matrix loses precision at planetary scales.
        const objLookedAtPosition = worldPosition.clone().sub(camera.getWorldPosition(new THREE.Vector3()));
        objLookedAtPosition.applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()).invert());

        const depth = -objLookedAtPosition.z;

        if (depth <= 0) return null;

        // Vertical lens scale includes FOV/zoom/view offsets without using the
        // inverse projection matrix, which becomes unstable with extreme clip ratios.
        visibleWorldHeight = 2 * depth / Math.abs(camera.projectionMatrix.elements[5]);
    } else {
        return null;
    }

    if (canvas.clientHeight === 0) return null;

    return visibleWorldHeight/canvas.clientHeight;
};

/** How big should the obj be in worldspace to occupy desiredPixels
 * @param {THREE.Mesh} mesh
 * @param {import("./views.js").View} view
 * @param {number} desiredPixels
 * @param {number} originalWorldSize
 * @returns {boolean} Whether this view can display the mesh at a valid size.
 */
export function scaleMeshToPixels(
    mesh,
    view,
    desiredPixels,
    originalWorldSize
) {
    const worldPosition = new THREE.Vector3();
    mesh.getWorldPosition(worldPosition);

    const unitsPerPixel = worldUnitsPerPixel(
        view.camera,
        getViewCanvas(view),
        worldPosition
    );

    if (unitsPerPixel === null) return false;

    const desiredWorldSize = desiredPixels * unitsPerPixel;
    const scale = desiredWorldSize / originalWorldSize;

    mesh.scale.setScalar(scale);
    return true;
}
