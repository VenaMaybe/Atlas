// @ts-check
import * as THREE from 'three';
import { withRenderState } from '../libraries/galaxy/renderState.js';
import { withCameraRelativeCulling } from './cameraVisibility.js';
/** @typedef {{enabled:()=>boolean,draw:(view:import('./views.js').View)=>void}} BackgroundPass */

/** One GPU owner for the map session. Windows keep their own display/input canvas;
 * a complete frame is copied before the shared drawing buffer is reused. No explicit
 * readback or GPU synchronization is needed in ordinary rendering.
 * @param {()=>void} [onRestore] */
export function createMapRendering(onRestore = () => {}) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    /** @type {Map<HTMLCanvasElement, {image: CanvasRenderingContext2D, frames: number, revision: number, events: AbortController, fpsLabel:HTMLDivElement|null, frameTimes:number[], fpsUpdated:number}>} */
    const surfaces = new Map();
    const size = new THREE.Vector2();
    let disposed = false, lost = false, frames = 0, restorations = 0, revision = 0, redrawUntil = 0, showFps = false;
    /** @type {BackgroundPass|null} */
    let backgroundPass = null;

    /** @param {HTMLCanvasElement} canvas @param {number} now */
    function updateFps(canvas,now){const surface=surfaces.get(canvas);if(!surface||!showFps||!canvas.clientWidth||!canvas.clientHeight)return;
        if(!surface.fpsLabel){const label=document.createElement('div');label.className='map-galaxy-status map-fps-status';label.dataset.mapFps='';label.dataset.editorUi='';label.title='Map View frames copied in the last second. Idle views may show 0; this is not a GPU timer or galaxy-only update rate.';label.setAttribute('aria-live','off');surface.fpsLabel=label;canvas.parentElement?.append(label);}
        if(now-surface.fpsUpdated<250)return;
        const cutoff=now-1000;while(surface.frameTimes.length&&surface.frameTimes[0]<cutoff)surface.frameTimes.shift();surface.fpsLabel.textContent=`${surface.frameTimes.length} FPS`;surface.fpsUpdated=now;
    }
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
        // Workspace borders/splits can land between physical pixels. A correct
        // glyph texture still blurs if CSS stretches or half-shifts the canvas.
        // Inset the surface to whole device pixels; keep the workspace unchanged.
        const rect=canvas.parentElement?.getBoundingClientRect();
        const x=rect?Math.ceil(rect.left*ratio-1e-6):0,y=rect?Math.ceil(rect.top*ratio-1e-6):0;
        const w = Math.max(1,rect?Math.floor(rect.right*ratio+1e-6)-x:Math.floor(width*ratio));
        const h = Math.max(1,rect?Math.floor(rect.bottom*ratio+1e-6)-y:Math.floor(height*ratio));
        if(rect){canvas.style.left=(x/ratio-rect.left)+'px';canvas.style.top=(y/ratio-rect.top)+'px';}
        canvas.style.width=(w/ratio)+'px';canvas.style.height=(h/ratio)+'px';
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
            canvas.style.position='absolute';
            // Glyph/geometry AA is already baked into this frame. Preserve those
            // samples when Chrome composites fractional-DPI canvas layers.
            canvas.style.imageRendering='pixelated';
            canvas.tabIndex = 0; canvas.dataset.mapSurface = 'shared-webgl';
            const image = canvas.getContext('2d', { alpha: false });
            if (!image) throw Error('Canvas 2D is unavailable.');
            const inputEvents = new AbortController();
            for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave', 'wheel', 'keydown', 'keyup']) {
                canvas.addEventListener(type, () => invalidate(), { capture: true, passive: true, signal: inputEvents.signal });
            }
            host.append(canvas);
            surfaces.set(canvas, { image, frames: 0, revision: -1, events: inputEvents, fpsLabel:null,frameTimes:[],fpsUpdated:-Infinity });
            resize(canvas, host.clientWidth, host.clientHeight);
            return canvas;
        },
        /** @param {import('./views.js').View} view @param {THREE.Scene} scene @param {boolean} [animated] */
        render(view, scene, animated = false) {
            if (disposed || lost) return false;
            const canvas = /** @type {HTMLCanvasElement} */ (view.canvas), surface = surfaces.get(canvas);
            if (!surface) throw Error('Map surface does not belong to this renderer.');
            if(showFps)updateFps(canvas,performance.now());
            if (!view.element.clientWidth || !view.element.clientHeight) return false;
            resize(canvas, view.element.clientWidth, view.element.clientHeight);
            const ratio=renderer.getPixelRatio(),width=canvas.width/ratio,height=canvas.height/ratio;
            if(scene.background instanceof THREE.Color)view.element.style.backgroundColor=scene.background.getStyle();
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
                        withCameraRelativeCulling(scene,view.camera,()=>renderer.render(scene,view.camera));
                    });
                } finally {scene.background=background;}
            } else withCameraRelativeCulling(scene,view.camera,()=>renderer.render(scene,view.camera));
            // Copy exact drawing-buffer pixels; CSS size and device pixel ratio are
            // identical to the previous per-window WebGL output.
            surface.image.drawImage(renderer.domElement, 0, 0);
            surface.revision = revision; surface.frames++; frames++;
            if(showFps)surface.frameTimes.push(performance.now());
            return true;
        },
        /** Closing a window releases its surface, never the shared GPU context.
         * @param {HTMLCanvasElement} canvas */
        removeSurface(canvas) {
            surfaces.get(canvas)?.events.abort();surfaces.get(canvas)?.fpsLabel?.remove(); surfaces.delete(canvas);
            canvas.remove(); canvas.width = canvas.height = 1;
        },
        /** @param {boolean} visible */
        setFpsVisible(visible){if(typeof visible!=='boolean')throw Error('FPS visibility must be a boolean.');if(showFps===visible)return;showFps=visible;for(const [canvas,surface] of surfaces){surface.frameTimes.length=0;surface.fpsUpdated=-Infinity;if(!visible){surface.fpsLabel?.remove();surface.fpsLabel=null;}else updateFps(canvas,performance.now());}},
        isFpsVisible:()=>showFps,
        stats: () => ({
            showFps,contexts: disposed ? 0 : 1, surfaces: surfaces.size, frames, lost, restorations,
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
                surface.events.abort();surface.fpsLabel?.remove(); canvas.remove(); canvas.width = canvas.height = 1;
            }
            surfaces.clear();
            renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss();
        }
    };
}
