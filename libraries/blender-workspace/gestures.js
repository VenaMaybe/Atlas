// @ts-check
// Pointer geometry, separate from DOM events so targeting and snapping can be tested.
/** @typedef {import('./layout.js').Rect} Rect */
/** @typedef {import('./layout.js').Side} Side */
/** @typedef {{x: number, y: number}} Point */

/** Blender's split gesture gently catches the midpoint; Ctrl uses twelfths or a neighboring edge.
 * @param {number} factor @param {number[]} neighbors @param {boolean} ctrl
 */
export function splitFactor(factor, neighbors, ctrl) {
    if (!ctrl) return Math.abs(factor - 0.5) < 0.02 ? 0.5 : factor;
    return [Math.round(factor * 12) / 12, ...neighbors]
        .reduce((nearest, value) => Math.abs(value - factor) < Math.abs(nearest - factor) ? value : nearest);
}

/** Pick a destination before changing the layout. A small center zone swaps editors;
 * elsewhere the cursor determines both the docking edge and its share of the target.
 * Narrow editors only offer the direction in which they can actually be split.
 * @param {Rect} target @param {Point} point @param {Point} minimum
 * @param {{ctrl?: boolean, alt?: boolean}} [modifiers]
 * @returns {{side: Side | 'center', factor: number}}
 */
export function dockingTarget(target, point, minimum, modifiers = {}) {
    const x = (point.x - target.x) / target.width, y = (point.y - target.y) / target.height;
    const narrow = target.width < minimum.x * 3, short = target.height < minimum.y * 3;
    if ((narrow && short) || (narrow ? Math.abs(y - 0.5) < 0.1 : short ? Math.abs(x - 0.5) < 0.1 :
        Math.abs(x - 0.5) < 0.1 && Math.abs(y - 0.5) < 0.1)) return { side: 'center', factor: 0.5 };
    /** @type {{side: Side, factor: number}[]} */
    const edges = [];
    if (!narrow) edges.push({ side: 'left', factor: x }, { side: 'right', factor: 1 - x });
    if (!short) edges.push({ side: 'top', factor: y }, { side: 'bottom', factor: 1 - y });
    const nearest = edges.sort((a, b) => a.factor - b.factor)[0];
    let factor = nearest.factor;
    if (!modifiers.alt && Math.abs(factor - 0.5) <= 0.0625) factor = 0.5;
    else if (modifiers.ctrl) factor = Math.round(factor * 8) / 8;
    const axisMinimum = nearest.side === 'left' || nearest.side === 'right' ? minimum.x / target.width : minimum.y / target.height;
    return { side: nearest.side, factor: Math.max(axisMinimum, Math.min(1 - axisMinimum, factor)) };
}
