// @ts-check
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { cameraForSettings, cameraSpan } from '../../scripts/mapCamera.js';
import { createMapViewControls } from '../../scripts/mapViewControls.js';
import { zoomOrthographicAtPointer } from '../../scripts/orthographicZoom.js';
import { createDropdown } from '../../libraries/blender-workspace/dropdown.js';
import { createVolume } from './volume.js';
import { wantsLocal } from './cachePolicy.js';
import { createPerformance } from './performance.js';
import {createConstruction} from './construction.js';
import {createCurveOverlay} from './curveOverlay.js';

/** A shared GPU renderer avoids exhausting WebGL contexts when splitting windows.
 * @param {ReturnType<import('./study.js').createStudy>} study
 * @param {{landmarks?:{name:string,position:number[]}[]}} [options] */
export function createViewports(study,options={}) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(1); renderer.autoClear = false;
    const performanceTrace=createPerformance(renderer);
    const construction=createConstruction(study);
    const volume = createVolume(study.field, () => {performanceTrace.record('cache',volume.cache.stats());for(const refresh of invalidate)refresh();},performanceTrace.budget,performanceTrace);
    let revision = study.revision;
    const modelRevisions=new WeakMap([[study.field,study.revision]]);
    let editingUntil=0, editTimer=0;
    /** @type {HTMLCanvasElement|null} */ let activeCanvas=null;
    const scene = new THREE.Scene();
    const grid = new THREE.GridHelper(120, 24, '#9caeaf', '#bcc8c6');
    const gridMaterial = /** @type {THREE.LineBasicMaterial} */ (grid.material);
    gridMaterial.transparent = true; gridMaterial.opacity = 0.42;
    scene.add(grid);
    const marks = options.landmarks?.map(mark=>({name:mark.name,position:new THREE.Vector3(...mark.position)}))??[
        { name: 'Erevan', position: new THREE.Vector3(17, 1.2, 13) }, { name: 'Vesper', position: new THREE.Vector3(24, -1, 5) },
        { name: 'Lys', position: new THREE.Vector3(6, 2, 23) }, { name: 'Astra', position: new THREE.Vector3(-14, 0.5, 19) },
        { name: 'Kyr', position: new THREE.Vector3(-24, -1.5, -8) }, { name: 'Noor', position: new THREE.Vector3(12, 0.8, -25) }
    ];
    /** @type {Set<() => void>} */
    const invalidate = new Set();
    /** @type {Set<()=>void>} */const resetBackends=new Set();
    /** @type {Set<(target:number[],span:number)=>void>} */const framers=new Set();
    const unsubscribe = study.subscribe(() => {
        if (revision !== study.revision) {
            modelRevisions.set(study.field,study.revision);
            performanceTrace.input('density');volume.queueUpdate(study.field); revision = study.revision;editingUntil=performance.now()+180;
            clearTimeout(editTimer);editTimer=window.setTimeout(()=>{for(const refresh of invalidate)refresh();},190);
        }
        for (const refresh of invalidate) refresh();
    });

    /** @type {import('../../libraries/blender-workspace/workspace.js').EditorDefinition} */
    const editor = { label: 'Galaxy view', icon: '', symbol: 'view_in_ar', create(host, saved, context) {
        host.classList.add('map-view', 'galaxy-view');
        const state = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
        /** @type {import('../../scripts/mapCamera.js').CameraSettings} */
        let settings = { direction: ['top', 'front', 'right', 'free'].includes(String(state.direction)) ? /** @type {import('../../scripts/mapCamera.js').MapDirection} */ (state.direction) : 'free', projection: state.projection === 'orthographic' ? 'orthographic' : 'perspective', reverse: state.reverse === true };
        const canvas = document.createElement('canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Galaxy study viewport'); host.append(canvas);
        const image = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')); if (!image) throw Error('Canvas 2D unavailable.');
        const events = new AbortController();
        host.addEventListener('pointerdown',event=>{activeCanvas=canvas;performanceTrace.input('pointer');
            if(event.button===1&&event.target!==canvas){event.preventDefault();event.stopImmediatePropagation();canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:event.pointerId,pointerType:event.pointerType,button:1,buttons:4,clientX:event.clientX,clientY:event.clientY,shiftKey:event.shiftKey}));}
        },{capture:true,signal:events.signal});
        host.addEventListener('wheel',event=>{if(event.target===canvas)return;event.preventDefault();event.stopImmediatePropagation();canvas.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:event.clientX,clientY:event.clientY,deltaX:event.deltaX,deltaY:event.deltaY,deltaMode:event.deltaMode,ctrlKey:event.ctrlKey,shiftKey:event.shiftKey}));},{capture:true,passive:false,signal:events.signal});
        const overlay=createCurveOverlay(host,canvas,study,construction,()=>({camera,settings,rotation:volume.rotation,controls}));
        let camera = cameraForSettings(settings, new THREE.Vector3(), undefined, 120);
        /** @param {import('../../libraries/blender-workspace/types').Json | undefined} value @returns {value is number[]} */
        const vector = value => Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v));
        const target = vector(state.target) ? new THREE.Vector3(...state.target) : new THREE.Vector3();
        if (vector(state.position)) camera.position.fromArray(state.position);
        if (typeof state.zoom === 'number' && state.zoom > 0) camera.zoom = state.zoom;
        if (typeof state.span === 'number' && state.span > 0) camera.userData.viewHeight = state.span;
        let controls = makeControls();
        /** @param {number[]} destination @param {number} span */
        function frameStudy(destination,span){
            const direction=camera.position.clone().sub(controls.target).normalize();
            controls.target.fromArray(destination);target.copy(controls.target);camera.zoom=1;camera.userData.viewHeight=span;
            camera.position.copy(controls.target).addScaledVector(direction,camera instanceof THREE.PerspectiveCamera?span/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))):150);
            controls.update();resize();context.changed();
        }
        framers.add(frameStudy);
        const ui = createMapViewControls(context.header, host, patch => {
            const next = { ...settings, ...patch };
            const replacement = cameraForSettings(next, controls.target, camera);
            target.copy(controls.target); controls.dispose(); camera = replacement; settings = next;
            controls = makeControls(); resize(); ui.update(settings, camera); context.changed();
        });
        const backend = document.createElement('select'); backend.setAttribute('aria-label', 'Window density backend');
        for (const [value, text] of [['study','Study backend'],['auto','Auto / Hybrid'],['procedural','Direct field'],['sampled','GPU cache'],['reference','CPU reference (blocks)']]) backend.add(new Option(text, value));
        backend.value = ['auto','procedural','sampled','reference'].includes(String(state.backend)) ? String(state.backend) : 'study';
        context.header.append(backend); const backendDropdown = createDropdown(backend);
        const resetBackend=()=>{backend.value='study';backendDropdown.refresh();request();context.changed();};resetBackends.add(resetBackend);
        backend.addEventListener('change', () => { request(); context.changed(); }, { signal: events.signal });
        const readout = document.createElement('div'); readout.className = 'view-readout'; host.append(readout);
        const scale = document.createElement('div'); scale.className = 'view-scale'; host.append(scale);
        const annotation = document.createElement('div'); annotation.className = 'landmark-labels'; host.append(annotation);
        const labels = marks.map(mark => {
            const label = document.createElement('button'), name = document.createElement('span');
            name.textContent = mark.name; label.append(name); label.title = 'Double-click to explore ' + mark.name;
            label.setAttribute('aria-label', 'Focus ' + mark.name); annotation.append(label);
            const focus = () => {
                const world = mark.position.clone().applyMatrix4(volume.rotation);
                const direction = camera.position.clone().sub(controls.target).normalize();
                controls.target.copy(world); camera.zoom = 1; camera.userData.viewHeight = 6;
                camera.position.copy(world).addScaledVector(direction, camera instanceof THREE.PerspectiveCamera ? 6 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) : 150);
                controls.update(); resize(); context.changed();
            };
            label.addEventListener('dblclick', focus, { signal: events.signal });
            label.addEventListener('click', event => { if (event.detail === 0) focus(); }, { signal: events.signal });
            return label;
        });
        const brushRing = document.createElement('div'); brushRing.className = 'brush-ring'; brushRing.hidden = true; host.append(brushRing);
        let shown = false, dirty = true, frame = 0, disposed = false, painting = false;
        let moving = false, settleTimer = 0, deferredTimer=0, lastDraw=0, useLocal=false;
        if(!activeCanvas)activeCanvas=canvas;
        /** @type {THREE.Vector3 | null} */
        let lastPaint = null;
        const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
        function request() { dirty = true; if (shown && !frame && !disposed) frame = requestAnimationFrame(draw); }
        function interaction() {
            moving = true; clearTimeout(settleTimer);
            settleTimer = window.setTimeout(() => { moving = false; request(); }, 180);
        }
        function makeControls() {
            const orbit = settings.projection === 'perspective' || settings.direction === 'free';
            if (orbit) camera.up.set(0, 1, 0);
            const control = new OrbitControls(camera, canvas);
            control.target.copy(target); control.enableRotate = orbit; control.zoomSpeed = 2;
            control.minDistance = 0.03; control.maxDistance = 1000; control.minZoom = 0.1; control.maxZoom = 10000;
            control.mouseButtons = { LEFT: orbit ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN };
            control.update(); control.addEventListener('change', () => {
                if (settings.projection === 'perspective' && settings.direction !== 'free') {
                    const expected = new THREE.Vector3();
                    expected[settings.direction === 'top' ? 'y' : settings.direction === 'front' ? 'z' : 'x'] = settings.reverse ? 1 : -1;
                    if (camera.getWorldDirection(new THREE.Vector3()).distanceTo(expected) > 1e-5) settings = { ...settings, direction: 'free', reverse: false };
                }
                overlay.refresh();interaction(); request();
            }); control.addEventListener('end', context.changed);
            return control;
        }
        function resize() {
            const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
            const ratio = Math.min(devicePixelRatio, 1.25);
            canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
            if (camera instanceof THREE.PerspectiveCamera) camera.aspect = w / h;
            else { camera.top = camera.userData.viewHeight / 2; camera.bottom = -camera.top; camera.right = camera.top * w / h; camera.left = -camera.right; }
            camera.updateProjectionMatrix();overlay.refresh();request();
        }
        function draw() {
            frame = 0; if (!shown || !dirty || disposed) return;
            if(!activeCanvas)activeCanvas=canvas;
            const editing=performance.now()<editingUntil,active=activeCanvas===canvas;
            if(editing&&!active){
                if(!readout.textContent?.includes('stale preview'))readout.textContent+=' · stale preview';
                clearTimeout(deferredTimer);deferredTimer=window.setTimeout(request,200);return;
            }
            if(performanceTrace.inFlight>0){
                clearTimeout(deferredTimer);deferredTimer=window.setTimeout(request,16);return;
            }
            dirty = false;lastDraw=performance.now();
            const appearance = { ...study.appearance, backend: backend.value === 'study' ? study.appearance.backend : /** @type {import('./appearance.js').Backend} */ (backend.value) };
            const span = cameraSpan(camera, controls.target);
            useLocal=wantsLocal(span,useLocal,appearance.sectionOnly);
            const local = THREE.MathUtils.smoothstep(span, 0.4, 18);
            const fade = appearance.semantic && !appearance.sectionOnly ? local : 1;
            ui.update(settings, camera);
            grid.visible = appearance.grid;
            const measurement=performanceTrace.start({view:host.closest('[data-area]')?.getAttribute('data-area'),moving:moving||editing,span,requested:appearance.backend,revision:study.revision});
            renderer.setSize(canvas.width, canvas.height, false); renderer.setClearColor(appearance.paper, 1); renderer.clear();
            renderer.render(scene, camera);
            volume.prepare(camera, appearance, fade, controls.target, span, moving||editing, active, useLocal,editing); volume.render(renderer, camera, appearance, moving||editing);
            const copyStart=performance.now();image.clearRect(0, 0, canvas.width, canvas.height); image.drawImage(renderer.domElement, 0, 0);
            const copyMs=performance.now()-copyStart, diagnostics=volume.diagnostics();
            const displayedModelRevision=diagnostics.backend.includes('overview')?modelRevisions.get(volume.cache.front()?.field??study.field):study.revision;
            performanceTrace.finish(measurement,{backend:diagnostics.backend,reason:diagnostics.reason,state:diagnostics.state,octaves:diagnostics.octaves,curveStride:diagnostics.curveStride,displayedModelRevision,displayedCacheRevision:diagnostics.densityRevision,samples:diagnostics.samples,resolution:diagnostics.resolution,copyMs});
            // Only these six named objects are points. The volume has no decorative stars.
            camera.updateMatrixWorld();
            /** @type {{x:number, y:number, width:number}[]} */
            const placed = [];
            for (let i = 0; i < marks.length; i++) {
                const world = marks[i].position.clone().applyMatrix4(volume.rotation);
                const p = world.clone().project(camera), label = labels[i];
                const visible = appearance.systems && p.z > -1 && p.z < 1 && Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.96;
                label.hidden = !visible;
                if (visible) {
                    label.style.left = `${(p.x + 1) * 50}%`; label.style.top = `${(1 - p.y) * 50}%`;
                    const x = (p.x + 1) * 0.5 * host.clientWidth + 8, y = (1 - p.y) * 0.5 * host.clientHeight, width = marks[i].name.length * 6;
                    const crowded = placed.some(r => x < r.x + r.width + 5 && x + width + 5 > r.x && Math.abs(y - r.y) < 14);
                    label.classList.toggle('crowded', crowded);
                    if (!crowded) placed.push({ x, y, width });
                }
            }
            const stage = span > 65 ? 'Galactic' : span > 18 ? 'Sector' : span > 0.4 ? 'Regional' : 'Local';
            readout.textContent = `${stage} scale · ${diagnostics.backend}${diagnostics.stale?' (stale preview)':''} · ${appearance.semantic ? Math.round(fade * 100) + '% wash' : 'fixed wash'}${appearance.cut ? ' · cutaway' : ''}${appearance.sectionOnly ? ' · section density' : ''}`;
            if(appearance.diagnostics){
                readout.textContent+=`\n${diagnostics.state} · ${diagnostics.reason} · model ${study.revision}, displayed ${displayedModelRevision} · ${diagnostics.octaves} frequency budget · budget cost EMA ${performanceTrace.budget.milliseconds.toFixed(1)} ms`;
                readout.textContent+=`\n${Math.round(diagnostics.resolution*100)}% pigment · ${diagnostics.samples} focus samples · CPU submit ${diagnostics.cpuSubmissionMs.toFixed(1)} ms · copy ${copyMs.toFixed(1)} ms\nr${diagnostics.revision} · `+diagnostics.cache.slots.map(s=>`${s.name}: ${s.state}${s.stale?' stale':''} r${s.revision??'—'} ${s.size?.join('×')??''}${s.gpuMilliseconds===null?'':` GPU bake ${s.gpuMilliseconds.toFixed(1)} ms`}${s.error?' '+s.error:''}`).join('\n')+`\nCache textures ${(diagnostics.cache.allocatedBytes/1048576).toFixed(2)} MiB (estimate)`;
            }
            const perPixel = span / host.clientHeight;
            const desired = perPixel * 90, order = 10 ** Math.floor(Math.log10(desired));
            const distance = [1, 2, 5, 10].map(n => n * order).find(n => n >= desired) || order * 10;
            scale.style.width = `${distance / perPixel}px`;
            scale.textContent = distance >= 1 ? `${Number(distance.toPrecision(2))} kly` : `${Math.round(distance * 1000)} ly`;
            host.dataset.rendered = diagnostics.state==='preparing'?'false':'true'; host.dataset.scale = stage.toLowerCase();
            host.dataset.backend = appearance.backend;
            host.dataset.actualBackend=diagnostics.backend;host.dataset.revision=String(diagnostics.revision);host.dataset.densityRevision=String(diagnostics.densityRevision);host.dataset.copyMs=String(copyMs);
        }
        canvas.addEventListener('wheel', event => {
            performanceTrace.input('wheel');
            activeCanvas=canvas;
            if (!(camera instanceof THREE.OrthographicCamera) || painting) return;
            event.preventDefault(); event.stopImmediatePropagation();
            const rect = canvas.getBoundingClientRect(); pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
            zoomOrthographicAtPointer(camera, controls.target, pointer, THREE.MathUtils.clamp(camera.zoom * Math.exp(-delta * 0.002), 0.1, 10000));
            controls.update(); interaction(); request(); context.changed();
        }, { capture: true, passive: false, signal: events.signal });
        canvas.addEventListener('mousedown', event => { if (event.button === 1) event.preventDefault(); }, { signal: events.signal });
        /** @param {PointerEvent} event */
        function paint(event) {
            const rect = canvas.getBoundingClientRect(), radius = tool.radius;
            brushRing.style.left = `${event.clientX - rect.left}px`; brushRing.style.top = `${event.clientY - rect.top}px`;
            const pixels = radius / (cameraSpan(camera, controls.target) / host.clientHeight);
            brushRing.style.width = brushRing.style.height = `${pixels * 2}px`;
            if (!painting) return;
            pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
            camera.updateMatrixWorld(); raycaster.setFromCamera(pointer, camera);
            const inverse = volume.rotation.clone().invert();
            const ray = raycaster.ray.clone().applyMatrix4(inverse);
            const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -study.appearance.section), new THREE.Vector3());
            if (!hit || Math.abs(hit.x) > 500 || Math.abs(hit.y) > 500 || Math.abs(hit.z) > 500) return;
            if (lastPaint && lastPaint.distanceTo(hit) < radius * 0.25) return;
            lastPaint = hit.clone(); study.paint({ x: hit.x / 50, y: hit.y / 50, z: hit.z / 50, radius: radius / 50, amount: tool.mode === 'add' ? 0.22 : -0.45 });
        }
        canvas.addEventListener('pointerdown', event => {
            activeCanvas=canvas;
            canvas.focus();
            if (!['add','carve'].includes(tool.mode) || event.button !== 0 || settings.direction !== 'top' || settings.projection !== 'orthographic') return;
            event.stopImmediatePropagation(); event.preventDefault(); controls.enabled = false;
            painting = true; lastPaint = null; study.beginStroke(); canvas.setPointerCapture(event.pointerId); paint(event);
        }, { capture: true, signal: events.signal });
        canvas.addEventListener('pointermove', event => { brushRing.hidden = !['add','carve'].includes(tool.mode) || settings.direction !== 'top' || settings.projection !== 'orthographic'; paint(event); }, { signal: events.signal });
        const finish = () => {if(painting)study.endStroke();painting = false; controls.enabled = true; lastPaint = null; };
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish, { signal: events.signal });
        canvas.addEventListener('pointerleave', () => { brushRing.hidden = true; }, { signal: events.signal });
        canvas.addEventListener('keydown', event => {
            if (event.code !== 'Space' || event.ctrlKey || event.metaKey) return;
            event.preventDefault(); target.set(0, 0, 0); controls.dispose(); camera = cameraForSettings(settings, target, undefined, 120); controls = makeControls(); resize(); context.changed();
        }, { signal: events.signal });
        invalidate.add(request); ui.update(settings, camera);
        return {
            resize, visibility(visible) { shown = visible; if (shown){overlay.refresh();request();} },
            save: () => ({ ...settings, backend: backend.value, position: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom, span: /** @type {number} */ (camera.userData.viewHeight) }),
            dispose() { disposed = true;overlay.dispose();framers.delete(frameStudy);resetBackends.delete(resetBackend); clearTimeout(settleTimer);clearTimeout(deferredTimer); cancelAnimationFrame(frame);if(activeCanvas===canvas)activeCanvas=null;invalidate.delete(request); events.abort(); controls.dispose(); backendDropdown.dispose(); ui.dispose(); host.replaceChildren(); }
        };
    } };
    const tool = {get mode(){return construction.mode;},set mode(value){construction.mode=value;}, radius: 4,useAuto(){study.style({backend:'auto',interactive:true});for(const reset of resetBackends)reset();},
        /** @param {number[]} target @param {number} span */frameStudy(target,span){for(const frame of framers)frame(target,span);} };
    return { editor, tool,construction, volume, renderer, performance:performanceTrace, dispose() {construction.dispose();performanceTrace.dispose();clearTimeout(editTimer); unsubscribe(); invalidate.clear(); grid.geometry.dispose(); gridMaterial.dispose(); volume.dispose(); renderer.dispose(); } };
}
