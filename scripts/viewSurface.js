// @ts-check

/** Standalone scene helpers can still use a renderer's own canvas. Workspace views
 * always supply an independent surface for input, CSS measurements and projection.
 * @param {Pick<import('./views.js').View,'canvas'|'renderer'>} view */
export function getViewCanvas(view) { return view.canvas ?? view.renderer.domElement; }
