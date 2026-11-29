// @ts-check
import { markerStyles } from "./visualAssets.js";
/** Session view preferences. Physical measurements and positions never change with these settings. */
export function createRenderSettings() {
    let settings = {
        groupMode: /** @type {'expanded' | 'primary'} */ ("expanded"),
        compression: 1,
        markerPixels: markerStyles.body.sizePixels
    };
    /** @type {Set<() => void>} */
    const listeners = new Set();
    /** @param {Partial<typeof settings>} changes */
    function update(changes) {
        settings = { ...settings, ...changes };
        for (const listener of listeners) listener();
    }
    /** @param {() => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }
    return { get: () => ({ ...settings }), update, subscribe };
}
/** @typedef {ReturnType<typeof createRenderSettings>} RenderSettings */

/** A geometric blend preserves size ordering while moving toward uniform screen markers.
 * Null physical diameter means unknown, with a schematic marker instead of an invented radius.
 * @param {number | null} physicalDiameter @param {number} unitsPerPixel
 * @param {ReturnType<RenderSettings['get']>} settings
 */
export function markerDiameter(physicalDiameter, unitsPerPixel, settings) {
    const uniform = settings.markerPixels * unitsPerPixel;
    if (physicalDiameter === null || settings.compression === 1) return uniform;
    if (settings.compression === 0) return physicalDiameter;
    const blend = settings.compression;
    return Math.exp((1 - blend) * Math.log(physicalDiameter) + blend * Math.log(uniform));
}
