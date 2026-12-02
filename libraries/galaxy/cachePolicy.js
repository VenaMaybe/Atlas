// @ts-check
/** @typedef {{min:number[],max:number[]}} Bounds */
/** Cache identity includes the evaluator's filtering contract, not just texture size.
 * @param {number} revision @param {Bounds} bounds @param {number[]} size */
export function cacheKey(revision, bounds, size) {
    return JSON.stringify([revision, bounds.min, bounds.max, size, 'voxel-center-max-spacing-v1', 'R8']);
}
/** Stable power-of-two neighborhoods. A retained neighborhood has a generous inner
 * region, so small pans and zooms do not continuously regenerate a local volume.
 * @param {number[]} focus @param {number} span @param {Bounds|null} previous */
export function localBounds(focus, span, previous = null) {
    const width = 2 ** Math.ceil(Math.log2(Math.max(0.0005, span / 50 * 2)));
    if (previous) {
        const oldWidth = previous.max[0] - previous.min[0];
        if (width >= oldWidth / 2 && width <= oldWidth && focus.every((n,i) => n > previous.min[i] + oldWidth * 0.2 && n < previous.max[i] - oldWidth * 0.2)) return previous;
    }
    const center = focus.map(n => Math.round(n / (width / 4)) * (width / 4));
    return { min: center.map(n => n - width / 2), max: center.map(n => n + width / 2) };
}
/** Per-view hysteresis; section inspection always benefits from its cheap direct shader.
 * @param {number} span @param {boolean} wasLocal @param {boolean} section */
export function wantsLocal(span, wasLocal, section) { return !section && span < (wasLocal ? 22 : 16); }
