// @ts-check
import { Matrix4, Quaternion, Vector3 } from 'three';
/** @typedef {'xz' | 'xy' | 'yz'} ViewPlane */
/** The grid's local X/Z axes map to two world axes. */
export const planeAxes = {
    xz: { u: 'x', v: 'z', normal: 'y' },
    xy: { u: 'x', v: 'y', normal: 'z' },
    yz: { u: 'z', v: 'y', normal: 'x' }
};
/** @param {ViewPlane} [plane] */
export function axesForPlane(plane = 'xz') {
    return /** @type {{u: 'x'|'y'|'z', v: 'x'|'y'|'z', normal: 'x'|'y'|'z'}} */ (planeAxes[plane]);
}
/** Rotate the grid's local coordinates into its world editing plane.
 * @param {import('three').Vector3} point @param {ViewPlane} [plane]
 */
export function orientToPlane(point, plane = 'xz') {
    const { x, y, z } = point;
    if (plane === 'xy') point.set(x, z, -y);
    else if (plane === 'yz') point.set(y, z, x);
    return point;
}

/** @param {ViewPlane} [plane] */
export function planeRotation(plane) {
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
        orientToPlane(new Vector3(1, 0, 0), plane), orientToPlane(new Vector3(0, 1, 0), plane),
        orientToPlane(new Vector3(0, 0, 1), plane)));
}

/** The scene's ground is always X/Z. Hide flat helpers when viewed edge-on.
 * This is independent of the invisible plane used to place/select objects.
 * @param {import('three').Camera} camera
 */
export function isGroundVisible(camera) {
    return Math.abs(camera.getWorldDirection(new Vector3()).y) > 1e-4;
}
