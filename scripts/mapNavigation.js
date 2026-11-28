// @ts-check
/** Camera navigation changes the editing context, never the stored world.
 * @param {import('./views.js').View[]} views
 * @param {import('./editingContext.js').EditingContext} context
 */
export function createMapNavigation(views, context) {
    /** Keep the viewing angle and zoom when moving to another editing origin.
     * @param {import('./worldStore.js').Position} position
     */
    function focusAt(position) {
        context.setOrigin(position);
        for (const { camera, controls } of views) {
            const offset = camera.position.clone().sub(controls.target);
            controls.target.set(position.x, position.y, position.z);
            camera.position.copy(controls.target).add(offset);
            controls.update();
            controls.saveState();
        }
    }

    function home() {
        focusAt({ x: 0, y: 0, z: 0 });
    }

    function reset() {
        for (const view of views) view.controls.reset();
    }

    return { focusAt, home, reset };
}
