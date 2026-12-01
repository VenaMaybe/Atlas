// @ts-check
import { buildDensity, paintDensity, defaultStructure } from './density.js';
import { defaultAppearance, createVolume } from './volume.js';

/** Shared experiment state. Windows contain cameras, never separate galaxies. */
export function createStudy() {
    let structure = { ...defaultStructure }, appearance = { ...defaultAppearance };
    /** @type {import('./density.js').Brush[]} */
    let brushes = [];
    /** @type {number[]} */
    const strokes = [];
    const volume = createVolume(buildDensity(structure));
    /** @type {Set<() => void>} */
    const listeners = new Set();
    const notify = () => { for (const listener of listeners) listener(); };
    function rebuild() {
        const data = buildDensity(structure);
        for (const brush of brushes) paintDensity(data, brush);
        volume.texture.image.data = data; volume.texture.needsUpdate = true; notify();
    }
    return {
        volume, get structure() { return structure; }, get appearance() { return appearance; },
        /** @param {() => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        /** @param {Partial<import('./density.js').Structure>} patch */
        shape(patch) { structure = { ...structure, ...patch }; rebuild(); },
        /** @param {Partial<typeof defaultAppearance>} patch */
        style(patch) { appearance = { ...appearance, ...patch }; notify(); },
        beginStroke() { strokes.push(brushes.length); },
        /** @param {import('./density.js').Brush} brush */
        paint(brush) {
            if (brushes.length >= 5000) return;
            brushes.push(brush); paintDensity(/** @type {Uint8Array} */ (volume.texture.image.data), brush);
            volume.texture.needsUpdate = true; notify();
        },
        undoStroke() { const length = strokes.pop(); if (length !== undefined) { brushes.length = length; rebuild(); } },
        clearPaint() { brushes = []; strokes.length = 0; rebuild(); },
        snapshot() { return { version: 1, kind: 'galaxy-material-study', structure: { ...structure }, appearance: { ...appearance }, brushes: brushes.map(b => ({ ...b })) }; },
        /** Deliberately small, versioned experiment format, independent of project JSON.
         * @param {unknown} value */
        load(value) {
            if (!value || typeof value !== 'object') throw Error('Choose a galaxy study JSON file.');
            const doc = /** @type {Record<string, any>} */ (value);
            if (doc.version !== 1 || doc.kind !== 'galaxy-material-study') throw Error('This is not a version 1 galaxy study.');
            const s = doc.structure, a = doc.appearance;
            if (!s || !a || !Array.isArray(doc.brushes) || doc.brushes.length > 5000) throw Error('Incomplete study or too many brush marks.');
            /** @param {unknown} n @param {number} lo @param {number} hi */
            const inRange = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
            for (const [key, lo, hi] of /** @type {[string, number, number][]} */ ([['seed', 0, 999999], ['arms', 1, 6], ['winding', 0.3, 3], ['width', 0.025, 0.22], ['thickness', 0.015, 0.14], ['bulge', 0.07, 0.4], ['irregularity', 0, 1]])) {
                if (!inRange(s[key], lo, hi)) throw Error('Invalid structure setting: ' + key);
            }
            if (!Number.isInteger(s.arms) || !Number.isInteger(s.seed) || !['spiral', 'ring', 'elliptical'].includes(s.shape)) throw Error('Invalid galaxy shape.');
            for (const key of ['pigment', 'contours', 'grain']) if (!inRange(a[key], 0, 1)) throw Error('Invalid pigment setting: ' + key);
            if (!inRange(a.section, -12, 12) || !inRange(a.tilt, -80, 80) || ![64, 112, 176].includes(a.quality) || !['wash', 'contour', 'bands'].includes(a.style)) throw Error('Invalid rendering settings.');
            for (const key of ['color', 'paper']) if (typeof a[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(a[key])) throw Error('Invalid color.');
            for (const key of ['semantic', 'grid', 'systems', 'cut']) if (typeof a[key] !== 'boolean') throw Error('Invalid layer setting.');
            for (const b of doc.brushes) if (!b || !['x', 'z'].every(key => inRange(b[key], -1, 1)) || !inRange(b.y, -0.24, 0.24) || !inRange(b.radius, 0.01, 0.4) || !inRange(b.amount, -1, 1)) throw Error('Invalid brush mark.');
            // Validation completes before changing the live scene.
            structure = { shape: s.shape, seed: s.seed, arms: s.arms, winding: s.winding, width: s.width, thickness: s.thickness, bulge: s.bulge, irregularity: s.irregularity };
            appearance = { ...defaultAppearance, ...a }; brushes = doc.brushes.map((/** @type {import('./density.js').Brush} */ b) => ({ x: b.x, y: b.y, z: b.z, radius: b.radius, amount: b.amount }));
            strokes.length = 0; rebuild();
        },
        dispose() { listeners.clear(); volume.dispose(); }
    };
}
