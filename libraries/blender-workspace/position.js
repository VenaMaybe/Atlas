// @ts-check
import { floatingBounds } from './floating.js';
/** @typedef {'center'|'top'|'bottom'|'left'|'right'|'top-left'|'top-right'|'bottom-left'|'bottom-right'} Anchor */
/** @typedef {{bounds?: import('./layout.js').Rect, size?: {width:number,height:number}, position?: Anchor|{x:number,y:number}|{anchor:Anchor,offsetX?:number,offsetY?:number}}} FloatingPlacement */
/** Resolve CSS pixel placement to persisted normalized bounds. Edge offsets point inward.
 * @param {{width:number,height:number}} viewport @param {FloatingPlacement} [options] @param {number} [cascade] */
export function resolveFloatingBounds(viewport, options = {}, cascade = 32) {
    const vw = Math.max(1, viewport.width), vh = Math.max(1, viewport.height);
    const requestedWidth = options.size?.width ?? options.bounds?.width ?? 440;
    const requestedHeight = options.size?.height ?? options.bounds?.height ?? 320;
    if (![requestedWidth,requestedHeight].every(Number.isFinite)) throw new Error('Floating size must be finite.');
    const width = Math.min(vw, requestedWidth), height = Math.min(vh, requestedHeight);
    let x = options.bounds?.x ?? cascade, y = options.bounds?.y ?? cascade;
    const position = options.position;
    if (position && typeof position === 'object' && 'x' in position) { x = position.x; y = position.y; }
    else if (position) {
        const anchor = typeof position === 'string' ? position : position.anchor;
        if (!['center','top','bottom','left','right','top-left','top-right','bottom-left','bottom-right'].includes(anchor)) throw new Error('Unknown floating anchor.');
        const ox = typeof position === 'string' ? 0 : position.offsetX ?? 0;
        const oy = typeof position === 'string' ? 0 : position.offsetY ?? 0;
        x = anchor.includes('left') ? ox : anchor.includes('right') ? vw - width - ox : (vw - width) / 2 + ox;
        y = anchor.includes('top') ? oy : anchor.includes('bottom') ? vh - height - oy : (vh - height) / 2 + oy;
    }
    return floatingBounds({ x: x/vw, y: y/vh, width: width/vw, height: height/vh });
}
