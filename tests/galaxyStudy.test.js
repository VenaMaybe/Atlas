import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultStructure, densityAt, buildDensity, paintDensity } from '../test/galaxy-atlas/density.js';
import { createStudy } from '../test/galaxy-atlas/study.js';

test('galaxy density is reproducible, finite, genuinely 3D and seed-dependent', () => {
    const a = buildDensity(defaultStructure), b = buildDensity(defaultStructure);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, buildDensity({ ...defaultStructure, seed: 100 }));
    assert.ok(densityAt(0.1, 0, 0.1, defaultStructure) > densityAt(0.1, 0.22, 0.1, defaultStructure));
    for (const shape of ['spiral', 'elliptical', 'ring']) {
        for (const [x, y, z] of [[0, 0, 0], [0.4, 0.05, -0.2], [1.2, 0, 0]]) {
            const value = densityAt(x, y, z, { ...defaultStructure, shape });
            assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
        }
    }
});
test('painting is bounded and local, and carving removes density', () => {
    const data = buildDensity(defaultStructure), original = data.slice();
    const brush = { x: 0.5, y: 0, z: -0.5, radius: 0.1, amount: 0.5 };
    paintDensity(data, brush); assert.notDeepEqual(data, original);
    let affected = 0;
    for (let i = 0; i < data.length; i++) { assert.ok(data[i] >= original[i]); if (data[i] !== original[i]) affected++; }
    assert.ok(affected > 0 && affected < data.length * 0.02);
    const painted = data.slice(); paintDensity(data, { ...brush, amount: -0.5 });
    for (let i = 0; i < data.length; i++) assert.ok(data[i] <= painted[i]);
});
test('study round-trip preserves field and appearance; invalid imports leave scene intact', () => {
    const a = createStudy(), b = createStudy();
    try {
        a.shape({ arms: 4, seed: 9 }); a.style({ cut: true, style: 'contour', tilt: 32 });
        const original = a.volume.texture.image.data.slice();
        a.beginStroke(); a.paint({ x: 0.5, y: 0, z: 0.5, radius: 0.12, amount: 0.4 });
        const json = JSON.parse(JSON.stringify(a.snapshot())); b.load(json);
        assert.deepEqual(b.snapshot(), a.snapshot()); assert.deepEqual(b.volume.texture.image.data, a.volume.texture.image.data);
        const before = b.snapshot(); json.structure.thickness = 0;
        assert.throws(() => b.load(json)); assert.deepEqual(b.snapshot(), before);
        a.undoStroke(); assert.deepEqual(a.volume.texture.image.data, original);
        const field = a.volume.texture.image.data; a.style({ pigment: 0.9 });
        assert.equal(a.volume.texture.image.data, field, 'style edits retain density');
    } finally { a.dispose(); b.dispose(); }
});
