import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeRun, distribution } from '../test/atlas-baseline/metrics.mjs';
import { integrate, projectionExperiment, placeLabels } from '../test/atlas-baseline/experiments.mjs';
test('atlas latency joins require a matching camera and report unmatched inputs', () => {
    const summary = summarizeRun({ preparation: [],
        inputs: [{ kind: 'scripted-camera', area: 'map', time: 10, key: 'new' }, { kind: 'scripted-camera', area: 'map', time: 40, key: 'missing' }],
        render: [{ area: 'map', time: 12, key: 'old', copied: true, ms: 1 }, { area: 'map', time: 20, key: 'new', copied: true, ms: 1 }],
        trace: [{ area: 'map', cameraKey: 'new', submittedAt: 15, submissionMs: 2, completionMs: 8, gpuMs: null }] }, 100);
    assert.equal(summary.scriptedInput.canvasCopyMs.median, 10);
    assert.equal(summary.scriptedInput.freshVolumeCopyMs.median, 10);
    assert.equal(summary.scriptedInput.gpuFenceCompletionProxyMs.median, 13);
    assert.equal(summary.scriptedInput.unmatchedFreshVolume, 1);
    assert.equal(summary.volumeGpuMs.count, 0);
    assert.equal(distribution([]).median, null);
});
test('atlas camera matching tolerates projection roundoff while keeping distinct poses separate', () => {
    const make = (position, projection) => JSON.stringify([[position, 0, 1], [projection]]);
    const summary = summarizeRun({ preparation: [],
        inputs: [{ kind: 'scripted-camera', area: 'map', time: 10, key: make(1, 1.3032253728412055) }],
        render: [{ area: 'map', time: 12, key: make(2, 1.3032253728412058), copied: true, ms: 1 },
            { area: 'map', time: 20, key: make(1, 1.3032253728412058), copied: true, ms: 1 }], trace: [] }, 100);
    assert.equal(summary.scriptedInput.canvasCopyMs.median, 10);
});
test('transport oracle preserves subdivision and distinguishes front from back dust', () => {
    const a = integrate([{ length: 2, extinction: 0.4, emission: 1 }]);
    const b = integrate(Array.from({ length: 20 }, () => ({ length: 0.1, extinction: 0.4, emission: 1 })));
    assert.ok(Math.abs(a.radiance - b.radiance) < 1e-12);
    const dust = { length: 1, extinction: 2, emission: 0 }, star = { length: 1, extinction: 0, emission: 1 };
    assert.ok(integrate([dust, star]).radiance < integrate([star, dust]).radiance);
    assert.equal(integrate([{ length: 2, extinction: 0, emission: 3 }]).radiance, 6);
});
test('MapLibre adapter matches independent collision reference including retained anchors', () => {
    const frame = { width: 500, height: 300, labels: Array.from({ length: 60 }, (_, i) => ({ id: String(i), x: 20 + i % 10 * 45, y: 20 + Math.floor(i / 10) * 45, width: 30, height: 18, priority: i % 3 })) };
    const flat = placeLabels(frame, { retain: true });
    const grid = placeLabels(frame, { retain: true, grid: true });
    assert.deepEqual(grid, flat);
    assert.deepEqual(placeLabels(frame, { retain: true, grid: true }, grid), placeLabels(frame, { retain: true }, flat));
});
test('projection probes include poles and seams without direction round-trip loss', () => {
    assert.ok(projectionExperiment().directRoundTripErrorDegrees.max < 1e-10);
});
