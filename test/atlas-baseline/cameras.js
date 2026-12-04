// @ts-check
/** @typedef {[number, number, number]} Vector */
/** @typedef {{position:Vector,target:Vector}} Pose */
/** @type {Record<string, Pose>} All distances in the fixture's root ly space. */
export const cameraPoses = {
    exterior: { position: [65000, 42000, 65000], target: [0, 0, 0] },
    edge: { position: [55000, 1500, 0], target: [0, 0, 0] },
    interior: { position: [8000, 100, 0], target: [-5000, 100, 0] },
    'inside-cross': { position: [8000, 100, 0], target: [8000, 100, -14000] },
    outward: { position: [8000, 100, 0], target: [22000, 100, 0] },
    dense: { position: [8000, 3400, 3400], target: [8000, 0, 0] },
    sparse: { position: [-7000, 24000, 24000], target: [-7000, 0, 0] }
};
/** @type {Record<string, {durationSeconds:number, poses:string[]}>} */
export const cameraPaths = {
    approach: { durationSeconds: 12, poses: ['exterior', 'edge', 'interior'] },
    'inside-turn': { durationSeconds: 8, poses: ['interior', 'inside-cross', 'outward'] },
    'label-density': { durationSeconds: 10, poses: ['sparse', 'dense'] }
};
/** Piecewise linear, normalized time, reproducible regardless of frame scheduling.
 * @param {string} name @param {number} t @returns {Pose} */
export function sampleCameraPath(name, t) {
    if (!Object.hasOwn(cameraPaths, name)) throw Error(`Unknown camera path: ${name}`);
    const path = cameraPaths[name];
    if (!Number.isFinite(t) || t < 0 || t > 1) throw Error('Camera time must be between 0 and 1.');
    const scaled = t * (path.poses.length - 1), index = Math.min(Math.floor(scaled), path.poses.length - 2);
    const a = cameraPoses[path.poses[index]], b = cameraPoses[path.poses[index + 1]], mix = scaled - index;
    /** @param {Vector} start @param {Vector} end @returns {Vector} */
    const lerp = (start, end) => /** @type {Vector} */ (start.map((v, i) => v + (end[i] - v) * mix));
    return { position: lerp(a.position, b.position), target: lerp(a.target, b.target) };
}
/** Fresh standard four-map layout. Staging a pose reloads editors, not an animation benchmark.
 * @param {Pose} [pose] @returns {import('../../libraries/blender-workspace/layout.js').Layout} */
export function createFixtureLayout(pose = cameraPoses.exterior) {
    return { version: 1, maximized: null, floating: [], areas: [
        { id: 'top', editor: 'map', x: 0, y: 0, width: 0.5, height: 0.5,
            states: { map: { direction: 'top', projection: 'orthographic', position: [0, 120000, 0], target: [0, 0, 0], viewHeight: 110000, zoom: 1 } } },
        { id: 'front', editor: 'map', x: 0, y: 0.5, width: 0.5, height: 0.5,
            states: { map: { direction: 'front', projection: 'orthographic', position: [0, 0, 120000], target: [0, 0, 0], viewHeight: 110000, zoom: 1 } } },
        { id: 'right', editor: 'map', x: 0.5, y: 0, width: 0.5, height: 0.5,
            states: { map: { direction: 'right', projection: 'orthographic', position: [120000, 0, 0], target: [0, 0, 0], viewHeight: 110000, zoom: 1 } } },
        { id: 'map', editor: 'map', x: 0.5, y: 0.5, width: 0.5, height: 0.5,
            states: { map: { direction: 'free', projection: 'perspective', position: [...pose.position], target: [...pose.target], zoom: 1 } } }
    ] };
}
