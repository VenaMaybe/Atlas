// @ts-check
import * as THREE from 'three';
import { withRenderState } from '../libraries/galaxy/renderState.js';
/** @typedef {{enabled:()=>boolean,draw:(view:import('./views.js').View)=>void}} BackgroundPass */

/** One GPU owner for the map session. Windows keep their own display/input canvas;
 * a complete frame is copied before the shared drawing buffer is reused. No explicit
 * readback or GPU synchronization is needed in ordinary rendering.
 * @param {()=>void} [onRestore] */
export function createMapRendering(onRestore = () => {}) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    /** @type {Map<HTMLCanvasElement, {image: CanvasRenderingContext2D, frames: number, revision: number, events: AbortController}>} */
    const surfaces = new Map();
    const size = new THREE.Vector2();
    let disposed = false, lost = false, frames = 0, restorations = 0, revision = 0, redrawUntil = 0;
    /** @type {BackgroundPass|null} */
    let backgroundPass = null;

    /** Grid unit transitions can request a short sequence; other edits coalesce to
     * the newest scene state before the next map animation tick. @param {number} [milliseconds] */
    function invalidate(milliseconds = 0) {
        revision++;
        redrawUntil = Math.max(redrawUntil, performance.now() + milliseconds);
    }
    const events = new AbortController();
    renderer.domElement.addEventListener('webglcontextlost', event => {
        event.preventDefault(); lost = true;
    }, { signal: events.signal });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
        lost = false; restorations++; invalidate(); onRestore();
    }, { signal: events.signal });

    /** @param {HTMLCanvasElement} canvas @param {number} width @param {number} height */
    function resize(canvas, width, height) {
        const ratio = Math.min(window.devicePixelRatio, 2);
        if (renderer.getPixelRatio() !== ratio) { renderer.setPixelRatio(ratio); invalidate(); }
        const w = Math.max(1, Math.floor(width * ratio)), h = Math.max(1, Math.floor(height * ratio));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w; canvas.height = h;
            const surface = surfaces.get(canvas);
            if (surface) surface.revision = -1;
        }
    }

    return {
        renderer, invalidate, resize,
        /** Shared scene passes use this GPU owner; the workspace remains generic.
         * @param {BackgroundPass|null} pass */
        setBackgroundPass(pass) { backgroundPass=pass;invalidate(); },
        /** @param {HTMLElement} host */
        createSurface(host) {
            if (disposed) throw Error('Map rendering service is disposed.');
            const canvas = document.createElement('canvas');
            canvas.tabIndex = 0; canvas.dataset.mapSurface = 'shared-webgl';
            const image = canvas.getContext('2d', { alpha: false });
            if (!image) throw Error('Canvas 2D is unavailable.');
            const inputEvents = new AbortController();
            for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave', 'wheel', 'keydown', 'keyup']) {
                canvas.addEventListener(type, () => invalidate(), { capture: true, passive: true, signal: inputEvents.signal });
            }
            host.append(canvas);
            surfaces.set(canvas, { image, frames: 0, revision: -1, events: inputEvents });
            resize(canvas, host.clientWidth, host.clientHeight);
            return canvas;
        },
        /** @param {import('./views.js').View} view @param {THREE.Scene} scene @param {boolean} [animated] */
        render(view, scene, animated = false) {
            if (disposed || lost) return false;
            const canvas = /** @type {HTMLCanvasElement} */ (view.canvas), surface = surfaces.get(canvas);
            if (!surface) throw Error('Map surface does not belong to this renderer.');
            const width = view.element.clientWidth, height = view.element.clientHeight;
            if (!width || !height) return false;
            resize(canvas, width, height);
            if (!animated && surface.revision === revision && performance.now() >= redrawUntil) return false;
            renderer.getSize(size);
            if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);
            renderer.domElement.dataset.mapArea = view.element.closest('[data-area]')?.getAttribute('data-area') ?? '';
            renderer.setRenderTarget(null);
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, width, height);
            if(backgroundPass?.enabled()){
                const background=scene.background;
                try {
                    withRenderState(renderer,()=>{
                        renderer.autoClear=false;
                        if(background instanceof THREE.Color)renderer.setClearColor(background,1);
                        renderer.clear();
                        backgroundPass?.draw(view);
                        // Paper is owned by the map. Scene overlays retain their
                        // existing depth behavior above the combined pigment image.
                        scene.background=null;
                        renderer.render(scene,view.camera);
                    });
                } finally {scene.background=background;}
            } else renderer.render(scene, view.camera);
            // Copy exact drawing-buffer pixels; CSS size and device pixel ratio are
            // identical to the previous per-window WebGL output.
            surface.image.drawImage(renderer.domElement, 0, 0);
            surface.revision = revision; surface.frames++; frames++;
            return true;
        },
        /** Closing a window releases its surface, never the shared GPU context.
         * @param {HTMLCanvasElement} canvas */
        removeSurface(canvas) {
            surfaces.get(canvas)?.events.abort(); surfaces.delete(canvas);
            canvas.remove(); canvas.width = canvas.height = 1;
        },
        stats: () => ({
            contexts: disposed ? 0 : 1, surfaces: surfaces.size, frames, lost, restorations,
            pixelRatio: renderer.getPixelRatio(),
            windows: [...surfaces].map(([canvas, surface]) => ({
                area: canvas.closest('[data-area]')?.getAttribute('data-area') ?? '',
                width: canvas.width, height: canvas.height, frames: surface.frames
            }))
        }),
        dispose() {
            if (disposed) return;
            disposed = true; events.abort();
            for (const [canvas, surface] of surfaces) {
                surface.events.abort(); canvas.remove(); canvas.width = canvas.height = 1;
            }
            surfaces.clear();
            renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss();
        }
    };
}
