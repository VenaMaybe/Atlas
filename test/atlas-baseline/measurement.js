// @ts-check
import { sampleCameraPath } from './cameras.js';
import { projectToView } from '../../scripts/screenProjection.js';
/** Development-only instrumentation. Restore all wrappers when finished.
 * @param {Awaited<typeof import('./browser.js').ready>} fixture */
export function instrumentFixture(fixture) {
    const { app } = fixture;
    /** @type {Map<string, import('../../scripts/views.js').View>} */ const views = new Map();
    /** @type {{area:string,time:number,ms:number}[]} */ const preparation = [];
    /** @type {{area:string,time:number,ms:number,key:string,copied:boolean}[]} */ const render = [];
    /** @type {{area:string,time:number,key:string,kind:string}[]} */ const inputs = [];
    /** @type {ReturnType<typeof projectLabels>[]} */ const labelFrames = [];
    const originalPrepare = app.celestialScene.prepareForView, originalRender = app.mapRendering.render;
    let recording = false;
    /** @param {import('../../scripts/views.js').View} view */
    const area = view => view.element.closest('[data-area]')?.getAttribute('data-area') ?? '';
    /** Same documented key as current backend: fixture root units are ly. @param {import('../../scripts/views.js').View} view */
    function cameraKey(view) {
        view.camera.updateMatrixWorld(); const p = view.camera.projectionMatrix.elements;
        return JSON.stringify([view.camera.matrixWorld.elements.map((n, i) => Math.round(n / (i >= 12 && i <= 14 ? 50000 : 1) * 1e8) / 1e8), [p[0], p[5], p[8], p[9], p[12], p[13]]]);
    }
    app.celestialScene.prepareForView = view => {
        views.set(area(view), view); const start = performance.now(); originalPrepare(view);
        if (recording) preparation.push({ area: area(view), time: start, ms: performance.now() - start });
    };
    app.mapRendering.render = (view, scene, animated) => {
        const start = performance.now(), copied = originalRender(view, scene, animated);
        const end = performance.now();
        if (recording) render.push({ area: area(view), time: end, ms: end - start, copied, key: cameraKey(view) });
        return copied;
    };
    const text = (() => {
        const context = document.createElement('canvas').getContext('2d');
        if (!context) throw Error('No text metrics context');
        return context;
    })();
    text.font = '12px sans-serif';
    function projectLabels() {
        const view = views.get('map'); if (!view) throw Error('Perspective view not captured yet');
        return { width: view.element.clientWidth, height: view.element.clientHeight,
            labels: [...fixture.fixture.project.celestialObjects, ...fixture.fixture.project.celestialGroups].flatMap(entity => {
                const point = projectToView(entity.position, view);
                return point ? [{ id: entity.id, x: point.x, y: point.y, width: Math.min(230, text.measureText(entity.name).width + 14), height: 18,
                    priority: fixture.fixture.metadata.labels[entity.id].importance }] : [];
            }) };
    }
    function snapshot() {
        const memory = /** @type {Performance & {memory?:{usedJSHeapSize:number,totalJSHeapSize:number,jsHeapSizeLimit:number}}} */ (performance).memory;
        return { rendering: app.mapRendering.stats(), galaxy: app.galaxyScene.stats(),
            heap: memory ? { usedJSHeapSize: memory.usedJSHeapSize, totalJSHeapSize: memory.totalJSHeapSize, jsHeapSizeLimit: memory.jsHeapSizeLimit } : null };
    }
    const events = new AbortController();
    document.addEventListener('pointermove', event => {
        if (!recording || !event.isTrusted || event.buttons !== 4 || !(event.target instanceof Element) ||
            event.target.closest('[data-area]')?.getAttribute('data-area') !== 'map') return;
        const time = performance.now();
        // A task runs after all event listeners. A microtask can run between capture
        // and OrbitControls' listener and would incorrectly record the previous pose.
        setTimeout(() => { const view = views.get('map'); if (view && recording) inputs.push({ area: 'map', time, key: cameraKey(view), kind: 'trusted-pointer' }); }, 0);
    }, { capture: true, signal: events.signal });
    return {
        ready: () => views.has('map'), snapshot,
        start() { preparation.length = 0; render.length = 0; inputs.length = 0; labelFrames.length = 0; recording = true; app.galaxyScene.startTrace(); },
        /** Set existing live camera/control objects; no editor reload and no replacement controller.
         * @param {string} path @param {number} t @param {boolean} [collectLabels] */
        move(path, t, collectLabels = true) {
            const view = views.get('map'); if (!view) throw Error('Missing live camera');
            const pose = sampleCameraPath(path, t);
            view.camera.position.fromArray(pose.position); view.controls.target.fromArray(pose.target); view.controls.update();
            app.mapRendering.invalidate();
            if (recording) { inputs.push({ area: 'map', time: performance.now(), key: cameraKey(view), kind: 'scripted-camera' }); if (collectLabels) labelFrames.push(projectLabels()); }
        },
        stop() { recording = false; return { preparation: [...preparation], render: [...render], inputs: [...inputs], labelFrames: [...labelFrames], trace: app.galaxyScene.stopTrace().frames, snapshot: snapshot() }; },
        dispose() { recording = false; events.abort(); app.celestialScene.prepareForView = originalPrepare; app.mapRendering.render = originalRender; app.galaxyScene.stopTrace(); views.clear(); }
    };
}
