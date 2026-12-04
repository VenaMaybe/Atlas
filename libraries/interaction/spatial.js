// @ts-check
import * as THREE from 'three';
import {Vector3,Quaternion} from 'three';
/** @typedef {THREE.PerspectiveCamera|THREE.OrthographicCamera} MapCamera */
/** Camera-relative projection retains small offsets at large astronomical positions.
 * @param {{x:number,y:number,z:number}} position @param {MapCamera} camera @param {{width:number,height:number}} size */
export function projectPoint(position, camera, size) {
    if (!size.width || !size.height) return null;
    camera.updateMatrixWorld();
    const local = new Vector3(position.x, position.y, position.z)
        .sub(camera.getWorldPosition(new Vector3()))
        .applyQuaternion(camera.getWorldQuaternion(new Quaternion()).invert());
    const depth = -local.z;
    // Orthographic columns have no vanishing eye plane and may use a signed near.
    if (depth <= 0 && !(camera instanceof THREE.OrthographicCamera)) return null;
    local.applyMatrix4(camera.projectionMatrix);
    return { x: (local.x + 1) * size.width / 2,
        y: (1 - local.y) * size.height / 2, depth };
}

/** @param {MapCamera} camera @param {number} height @param {THREE.Vector3} worldPosition */
export function unitsPerPixel(camera, height, worldPosition) {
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

    if (height === 0) return null;

    return visibleWorldHeight/height;
};

/** Pixel-distance picking is independent of shape and marker renderer.
 * @template T @param {T[]} candidates @param {{x:number,y:number}} pointer
 * @param {(candidate:T)=>{x:number,y:number}|null} project @param {number} [radius] */
export function pickScreenPoint(candidates,pointer,project,radius=16) {
    let distance=radius*radius;
    /** @type {T|null} */let nearest=null;
    for(const candidate of candidates){const p=project(candidate);if(!p)continue;const d=(p.x-pointer.x)**2+(p.y-pointer.y)**2;if(d<distance){distance=d;nearest=candidate;}}
    return nearest;
}
