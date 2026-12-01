// @ts-check
import { axesForPlane } from './viewPlane.js';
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

    return { focusAt, enterSpace, reset };
}
