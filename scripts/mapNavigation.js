// @ts-check
import { axesForPlane } from './viewPlane.js';
import * as THREE from 'three';
/** Camera navigation changes the editing context, never the stored world.
 * @param {import('./views.js').View[]} views
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createMapNavigation(views, context) {
    /** Keep the viewing angle and zoom when moving to another editing origin.
     * @param {import('./worldStore.js').Position} position @param {number} [scaleRatio]
     */
    function focusAt(position, scaleRatio = 1) {
        context.setOrigin(position);
        for (const { camera, controls, plane } of views) {
            const offset = camera.position.clone().sub(controls.target).multiplyScalar(scaleRatio);
            if ("top" in camera && !camera.userData.freeOrbit) offset[axesForPlane(plane).normal] = (camera.userData.reverse ? -1 : 1) * 50 * context.gridScale;
            controls.target.set(position.x, position.y, position.z);
            camera.position.copy(controls.target).add(offset);
            if ("top" in camera) {
                camera.top *= scaleRatio;
                camera.bottom *= scaleRatio;
                camera.left *= scaleRatio;
                camera.right *= scaleRatio;
                camera.userData.viewHeight = 20 * context.gridScale;
                camera.updateProjectionMatrix();
            }
            controls.update();
            controls.saveState();
        }
    }

    /** @param {import('./worldStore.js').CoordinateSpace} space
     * @param {import('./worldStore.js').Position} position
     * @param {number} [gridSpacing]
     * @param {{preserveView?: boolean}} [options]
     */
    function enterSpace(space, position, gridSpacing = 1, { preserveView = false } = {}) {
        const previousScale = context.gridScale;
        context.setSpace(space);
        if (preserveView) {
            // Placement changes the editing floor and units, not the user's chosen view.
            context.setGridSpacing(previousScale / context.unitScale);
            context.setOrigin(position);
            return;
        }
        context.setGridSpacing(gridSpacing);
        focusAt(position, context.gridScale / previousScale);
    }

    function reset() {
        // Editors may replace/rebind their cameras while resetting. Iterate a snapshot.
        for (const view of [...views]) {
            if (view.reset) view.reset();
            else view.controls.reset();
        }
    }

    /** Fit an explicit physical support without changing existing focus/reset semantics.
     * @param {number[]} min @param {number[]} max */
    function frameBounds(min,max) {
        const center = new THREE.Vector3(...min.map((n,i) => (n+max[i])/2));
        const radius = Math.hypot(...min.map((n,i) => max[i]-n))/2;
        // Framing is camera navigation only. Each editor remembers the fitted span
        // for Space; Home still uses the unchanged editing frame and grid scale.
        for (const {camera,controls,element,framed} of views) {
            if (radius===0) {
                camera.position.add(center.clone().sub(controls.target));
                controls.target.copy(center);
                framed?.();
                controls.update();controls.dispatchEvent({type:'end'});
                continue;
            }
            const direction = camera.position.clone().sub(controls.target).normalize();
            if (!direction.lengthSq()) direction.set(0,1,0);
            controls.target.copy(center);
            const aspect = Math.max(0.01,element.clientWidth/Math.max(1,element.clientHeight));
            if (camera instanceof THREE.OrthographicCamera) {
                const height = radius*2.4/Math.min(1,aspect);
                camera.zoom=1; camera.top=height/2;camera.bottom=-height/2;
                camera.left=-height*aspect/2;camera.right=-camera.left;camera.userData.viewHeight=height;
                camera.position.copy(center).addScaledVector(direction,radius*3);
            } else {
                const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/camera.zoom);
                const angle=Math.min(halfFov,Math.atan(Math.tan(halfFov)*aspect));
                camera.position.copy(center).addScaledVector(direction,radius*1.2/Math.sin(angle));
            }
            camera.updateProjectionMatrix();controls.update();framed?.();controls.dispatchEvent({type:'end'});
        }
    }

    return { focusAt, enterSpace, reset, frameBounds };
}
