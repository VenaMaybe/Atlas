// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import {unitsPerPixel} from '../libraries/interaction/spatial.js';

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
export function worldUnitsPerPixel(camera,canvas,worldPosition){return unitsPerPixel(camera,canvas.clientHeight,worldPosition);}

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
