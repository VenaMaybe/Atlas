// @ts-check
import {createViewNavigation} from '../libraries/interaction/tools/viewNavigation.js';
/** Camera navigation changes the editing context, never the stored world.
 * @param {import('./views.js').View[]} views
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createMapNavigation(views, context) {
    const {focusAt,reset,frameBounds}=createViewNavigation(views,{getGridScale:()=>context.gridScale,setOrigin:position=>context.setOrigin(position)});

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

    return { focusAt, enterSpace, reset, frameBounds };
}
