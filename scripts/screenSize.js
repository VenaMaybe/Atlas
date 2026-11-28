// @ts-check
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
        const objLookedAtPosition = worldPosition.clone();
        objLookedAtPosition.applyMatrix4(camera.matrixWorldInverse);

        const depth = -objLookedAtPosition.z;

        if (depth <= 0) return null;

        const viewSize = new THREE.Vector2();
        camera.getViewSize(depth, viewSize);

        visibleWorldHeight = viewSize.y;
    } else {
        return null;
    }

    if (canvas.clientHeight === 0) return null;

    return visibleWorldHeight/canvas.clientHeight;
};

/** How big should the obj be in worldspace to occupy desiredPixels
 * @param {THREE.Mesh} mesh
 * @param {import("./map.js").View} view
 * @param {number} desiredPixels
 * @param {number} originalWorldSize
 * @returns {void}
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
        view.renderer.domElement,
        worldPosition
    );

    if (unitsPerPixel === null) return;

    const desiredWolrdSize = desiredPixels * unitsPerPixel;
    const scale = desiredWolrdSize / originalWorldSize;

    mesh.scale.setScalar(scale);
}
