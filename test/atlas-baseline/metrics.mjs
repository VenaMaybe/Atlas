export function distribution(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return { count: 0, median: null, p95: null, max: null };
    const at = p => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
    return { count: sorted.length, median: at(0.5), p95: at(0.95), max: sorted.at(-1) };
}
export function summarizeRun(run, durationMs) {
    // Projection coefficients can differ by floating-point roundoff after clipping
    // updates. Preserve the backend's 1e-8 normalized world-matrix precision;
    // normalize the smaller numerical noise in projection coefficients.
    const normalize = key => {
        try { return JSON.stringify(JSON.parse(key).map(part => part.map(n => Math.round(n * 1e10) / 1e10))); }
        catch { return key; } // Small named keys used by metric unit tests.
    };
    run = { ...run, inputs: run.inputs.map(row => ({ ...row, key: normalize(row.key) })),
        render: run.render.map(row => ({ ...row, key: normalize(row.key) })),
        trace: run.trace.map(row => ({ ...row, cameraKey: normalize(row.cameraKey) })) };
    const copied = run.render.filter(row => row.copied);
    const latency = kind => {
        const inputs = run.inputs.filter(input => input.kind === kind);
        const canvas = [], freshVolume = [], completion = [];
        for (const input of inputs) {
            const image = copied.find(row => row.area === input.area && row.key === input.key && row.time >= input.time);
            if (image) canvas.push(image.time - input.time);
            const volume = run.trace.find(row => row.area === input.area && row.cameraKey === input.key && row.submittedAt >= input.time);
            if (!volume) continue;
            const presentation = copied.find(row => row.area === input.area && row.key === input.key && row.time >= volume.submittedAt + volume.submissionMs);
            if (presentation) freshVolume.push(presentation.time - input.time);
            if (Number.isFinite(volume.completionMs)) completion.push(volume.submittedAt - input.time + volume.completionMs);
        }
        return { requested: inputs.length, unmatchedCanvas: inputs.length - canvas.length, unmatchedFreshVolume: inputs.length - freshVolume.length,
            canvasCopyMs: distribution(canvas), freshVolumeCopyMs: distribution(freshVolume), gpuFenceCompletionProxyMs: distribution(completion) };
    };
    const active = run.trace.filter(row => row.area === 'map');
    const distinct = new Set(active.map(row => row.cameraKey)).size;
    const intervals = active.slice(1).map((row, i) => row.submittedAt - active[i].submittedAt);
    return { durationMs, preparationMsPerView: distribution(run.preparation.map(row => row.ms)),
        renderCallCpuMs: distribution(run.render.map(row => row.ms)), volumeSubmissionCpuMs: distribution(run.trace.map(row => row.submissionMs)),
        volumeGpuMs: distribution(run.trace.map(row => row.gpuMs)),
        activeView: { volumeSubmissions: active.length, distinctCameraImages: distinct, distinctCameraImagesPerSecond: distinct / (durationMs / 1000),
            submissionIntervalsMs: distribution(intervals), canvasCopies: copied.filter(row => row.area === 'map').length },
        scriptedInput: latency('scripted-camera'), controllerInput: latency('trusted-pointer') };
}
