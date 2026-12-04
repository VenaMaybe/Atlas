// Offline, bounded prototypes. Nothing here replaces a production renderer or label engine.
import { GridIndex } from './vendor/maplibre/grid_index.js';
import * as THREE from '../../node_modules/three/build/three.module.js';
import { distribution } from './metrics.mjs';

const overlap = (a, b) => a[0] <= b[2] + 1e-6 && a[1] <= b[3] + 1e-6 && a[2] >= b[0] - 1e-6 && a[3] >= b[1] - 1e-6;
/** Same candidate policy over interchangeable collision backends; MapLibre only supplies its grid. */
export function placeLabels(frame, { grid = false, retain = false, single = false } = {}, previous = new Map()) {
    const index = grid ? new GridIndex(frame.width, frame.height, 25) : null, occupied = [];
    const insert = box => { if (index) index.insert({ overlapMode: 'never' }, ...box); else occupied.push(box); };
    const blocked = box => index ? index.hitTest(...box, 'never') : occupied.some(other => overlap(box, other));
    for (const l of frame.labels) insert([l.x - 12, l.y - 12, l.x + 12, l.y + 12]);
    const placements = new Map();
    const sorted = [...frame.labels].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    for (const l of sorted) {
        const w = l.width + 4, h = l.height + 4, x = l.x, y = l.y;
        const candidates = [[x + 14, y - h / 2], [x - w - 14, y - h / 2], [x - w / 2, y - h - 14], [x - w / 2, y + 14],
            [x + 14, y - h - 14], [x - w - 14, y - h - 14], [x + 14, y + 14], [x - w - 14, y + 14]];
        let order = single ? [0] : [0, 1, 2, 3, 4, 5, 6, 7];
        const prior = previous.get(l.id)?.anchor;
        if (retain && prior !== undefined) order = [prior, ...order.filter(i => i !== prior)];
        for (const anchor of order) {
            const [left, top] = candidates[anchor], box = [left, top, left + w, top + h];
            if (left < 0 || top < 0 || box[2] > frame.width || box[3] > frame.height || blocked(box)) continue;
            placements.set(l.id, { anchor, box, priority: l.priority }); insert(box); break;
        }
    }
    return placements;
}
export function compareLabels(frames) {
    const methods = { singleRight: { single: true }, eightAnchors: {}, retainedFlat: { retain: true }, maplibreGrid: { retain: true, grid: true } };
    const results = {}, flatPlacements = [];
    for (const [name, options] of Object.entries(methods)) {
        let previous = new Map(), switches = 0, churn = 0, common = 0, placed = 0, weight = 0, overlaps = 0;
        const times = [];
        for (const [i, frame] of frames.entries()) {
            const start = performance.now(), current = placeLabels(frame, options, previous);
            times.push(performance.now() - start); placed += current.size;
            for (const [id, item] of current) {
                weight += item.priority;
                if (previous.has(id)) { common++; if (previous.get(id).anchor !== item.anchor) switches++; }
                else churn++;
            }
            for (const id of previous.keys()) if (!current.has(id)) churn++;
            const values = [...current.values()];
            for (let a = 0; a < values.length; a++) for (let b = a + 1; b < values.length; b++) if (overlap(values[a].box, values[b].box)) overlaps++;
            if (name === 'retainedFlat') flatPlacements.push(JSON.stringify([...current]));
            if (name === 'maplibreGrid' && JSON.stringify([...current]) !== flatPlacements[i]) throw Error(`Grid adapter differs from flat reference on frame ${i}`);
            previous = current;
        }
        results[name] = { frames: frames.length, meanPlaced: placed / frames.length, meanImportance: weight / frames.length,
            anchorSwitches: switches, commonVisibleTransitions: common, visibilityTransitions: churn, labelOverlaps: overlaps,
            cpuMsPerFrame: distribution(times) };
    }
    return results;
}
/** Piecewise-constant scalar emission/absorption oracle; coefficients per physical length. */
export function integrate(segments) {
    let transmittance = 1, radiance = 0;
    for (const { length, emission, extinction } of segments) {
        const alpha = -Math.expm1(-extinction * length);
        radiance += transmittance * emission * (extinction === 0 ? length : alpha / extinction);
        transmittance *= Math.exp(-extinction * length);
    }
    return { transmittance, radiance };
}
export function transportExperiment() {
    const homogeneous = integrate([{ length: 10, emission: 0.7, extinction: 0.3 }]);
    const subdivisions = [1, 7, 128].map(count => {
        const value = integrate(Array.from({ length: count }, () => ({ length: 10 / count, emission: 0.7, extinction: 0.3 })));
        return { count, value, error: Math.abs(value.radiance - homogeneous.radiance) };
    });
    const cloud = { length: 1, emission: 0, extinction: 2 }, emitter = { length: 1, emission: 1, extinction: 0 };
    const foregroundDust = integrate([cloud, emitter]), backgroundDust = integrate([emitter, cloud]);
    const physicalUnits = [1, 1000, 50000].map(unitLy => ({ unitLy, value: integrate([{ length: 10 / unitLy, emission: 0.7 * unitLy, extinction: 0.3 * unitLy }]) }));
    const vacuumEmission = integrate([{ length: 10, emission: 0.7, extinction: 0 }]);
    const pages = [128, 512].map(slots => {
        const paddedVoxels = (Math.ceil(Math.cbrt(slots)) * 18) ** 3;
        return { slots, rgba32fBytes: paddedVoxels * 4 * 4, twoRgba16fBytes: paddedVoxels * 8 * 2,
            twoRgba32fBytes: paddedVoxels * 8 * 4, note: 'Texture payload only; node table, CPU copies, images and allocation overhead excluded.' };
    });
    const halfFloat = [0, 1e-8, 1e-5, 0.1, 1, 100, 10000, 1000000].map(value => {
        const quantized = Math.f16round(value), finite = Number.isFinite(quantized);
        return { value, quantized: finite ? quantized : null, overflow: !finite,
            relativeError: finite && value !== 0 ? Math.abs(quantized - value) / value : null };
    });
    return { homogeneous, subdivisions, foregroundDust, backgroundDust, physicalUnits, vacuumEmission, pages, halfFloat,
        implication: 'Equal total dust/emission columns can have different radiance. Integral-only RGBA cannot recover their order.' };
}
/** Ideal direction transform versus nearest cubemap texel center; no GPU or picking implementation. */
export function projectionExperiment() {
    const directions = [[1, 0, 0], [-1, 0, 1e-9], [-1, 0, -1e-9], [0, 1, 0], [0, -1, 0], [1, 1, 1], [0.2, 0.3, -0.7]]
        .map(p => new THREE.Vector3(...p).normalize());
    const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
    const angle = (a, b) => Math.atan2(new THREE.Vector3().crossVectors(a, b).length(), a.dot(b)) * 180 / Math.PI;
    const direct = directions.map(p => {
        const lon = Math.atan2(p.z, p.x), lat = Math.asin(p.y);
        return angle(p, new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)));
    });
    const cubemap = [256, 512].map(size => {
        const errors = directions.map(p => {
            const components = [p.x, p.y, p.z], axis = components.map(Math.abs).indexOf(Math.max(...components.map(Math.abs)));
            const sign = Math.sign(components[axis]), others = [0, 1, 2].filter(i => i !== axis), major = Math.abs(components[axis]);
            const decoded = axes[axis].clone().multiplyScalar(sign);
            for (const i of others) {
                const coord = components[i] / major;
                const pixel = Math.min(size - 1, Math.max(0, Math.floor((coord + 1) * size / 2)));
                decoded.addScaledVector(axes[i], (pixel + 0.5) * 2 / size - 1);
            }
            return angle(p, decoded.normalize());
        });
        return { faceSize: size, errorDegrees: distribution(errors), rgba16fColorBytes: 6 * size * size * 8,
            rgba32fColorBytes: 6 * size * size * 16 };
    });
    return { directionCount: directions.length, directRoundTripErrorDegrees: distribution(direct), cubemap,
        limitations: 'Seven axis/seam/pole/corner probes, nearest-texel error only; not a scene render, filtering/seam solution, editing adapter or GPU cost comparison.' };
}
