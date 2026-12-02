// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import { Vector3, Quaternion } from "three";

/** Project relative to the camera first, retaining small offsets far from the origin.
 * @param {{x: number, y: number, z: number}} position
 * @param {import('./views.js').View} view
 */
export function projectToView(position, view) {
    const canvas = getViewCanvas(view);
    if (!canvas.clientWidth || !canvas.clientHeight) return null;
    view.camera.updateMatrixWorld();
    const local = new Vector3(position.x, position.y, position.z)
        .sub(view.camera.getWorldPosition(new Vector3()))
        .applyQuaternion(view.camera.getWorldQuaternion(new Quaternion()).invert());
    const depth = -local.z;
    if (depth <= 0) return null;
    local.applyMatrix4(view.camera.projectionMatrix);
    return { x: (local.x + 1) * canvas.clientWidth / 2,
        y: (1 - local.y) * canvas.clientHeight / 2, depth };
}
