// @ts-check
import * as THREE from 'three';
import { createVolume } from './volume.js';
import { defaultAppearance } from './appearance.js';
import { cameraForSettings } from '../../scripts/mapCamera.js';
import { sampleField } from './field.js';

/** @param {number[]} values */
function summarize(values) {
    const sorted = [...values].sort((a,b) => a-b);
    return { median: sorted[Math.floor(sorted.length / 2)], p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],worst:sorted.at(-1) };
}
/** Deterministic, reproducible microbenchmark. gl.finish includes synchronization and is
 * deliberately separated from CPU submission and optional GPU timer-query measurements.
 * @param {import('./field.js').Field} definition @param {(text:string) => void} [progress]
 * @param {{frames?:number,width?:number,height?:number,backends?:import('./appearance.js').Backend[],cases?:string[]}} [options] */
export async function benchmark(definition, progress = () => {}, options = {}) {
    const frames = options.frames || 7, width = options.width || 480, height = options.height || 320;
    const renderer = new THREE.WebGLRenderer({ antialias: false }); renderer.autoClear = false; renderer.setSize(width,height,false);
    const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext());
    const syncPixel = new Uint8Array(4);
    // A pixel readback forces the browser's command queue to complete. gl.finish alone
    // did not expose comparable wall/GPU durations on this ANGLE configuration.
    const complete = () => { gl.finish(); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,syncPixel); };
    const timer = /** @type {{TIME_ELAPSED_EXT:number,GPU_DISJOINT_EXT:number}|null} */ (gl.getExtension('EXT_disjoint_timer_query_webgl2'));
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const device = { renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), version: gl.getParameter(gl.VERSION), gpuTimerSupported: !!timer };
    const appearance = { ...defaultAppearance, semantic:false, interactive:false, grain:0, resolution:0.5 };
    const volume = createVolume(definition);
    /** @type {{x:number,y:number,z:number}} */
    let arm = {x:0.5,y:0,z:0.2}; let highest = 0;
    for(let x=-0.7;x<=0.7;x+=0.05) for(let z=-0.7;z<=0.7;z+=0.05){
        if(Math.hypot(x,z)<0.4 || Math.hypot(x,z)>0.7) continue;
        const density = sampleField(definition,[x,0,z]); if(density>highest){highest=density;arm={x,y:0,z};}
    }
    /** @type {{name:string,direction:import('../../scripts/mapCamera.js').MapDirection,span:number,inside?:boolean,section?:boolean,paint?:number,edit?:boolean,navigate?:boolean,quad?:boolean}[]} */
    const cases = [
        {name:'face-on',direction:'top',span:120}, {name:'edge-on',direction:'front',span:120}, {name:'oblique',direction:'free',span:120},
        {name:'inside',direction:'free',span:12,inside:true}, {name:'deep-arm',direction:'top',span:0.3},
        {name:'section-detail',direction:'top',span:0.3,section:true}, {name:'navigation',direction:'free',span:60,navigate:true},
        {name:'parameter-edit',direction:'top',span:120,edit:true}, {name:'100-brushes',direction:'top',span:120,paint:100},
        {name:'1000-brushes',direction:'top',span:120,paint:1000}, {name:'four-views',direction:'top',span:120,quad:true}
    ];
    const rows = [];
    const pause = () => new Promise(resolve => setTimeout(resolve,0));
    /** @param {import('../../scripts/views.js').MapCamera} camera @param {THREE.Vector3} focus @param {number} span @param {boolean} sectionOnly */
    function draw(camera,focus,span,sectionOnly){
        renderer.setClearColor(appearance.paper,1); renderer.clear();
        volume.prepare(camera,{...appearance,sectionOnly},1,focus,span,false,true); volume.render(renderer,camera,appearance);
    }
    /** @param {number} span @param {boolean} section */
    async function settle(span,section){
        if(appearance.backend==='sampled'||(appearance.backend==='auto'&&!section)){
            await volume.cache.ready();
            if(appearance.backend==='auto'&&span<16&&!section)await volume.cache.ready('local');
        }
    }
    let initializationMilliseconds = 0;
    try {
        appearance.backend = 'procedural';
        const initialCamera=cameraForSettings({direction:'top',projection:'orthographic',reverse:false},new THREE.Vector3(),undefined,120);
        const initialize=performance.now();draw(initialCamera,new THREE.Vector3(),120,false);complete();initializationMilliseconds=performance.now()-initialize;
        for(const scenario of cases.filter(s=>!options.cases||options.cases.includes(s.name))) for(const backend of options.backends??['sampled','procedural','auto']) {
            progress(`${scenario.name}: ${backend}`); await pause();
            const field = structuredClone(definition);
            if(scenario.paint) for(let i=0;i<scenario.paint;i++){
                const angle=i*2.399963, radius=0.15+0.65*((i*0.618034)%1);
                field.edits.push({x:Math.cos(angle)*radius,y:0,z:Math.sin(angle)*radius,radius:0.035,amount:i%3===0?-0.15:0.1});
            }
            volume.update(field); appearance.backend=/** @type {import('./appearance.js').Backend} */ (backend);
            const focus = scenario.span < 1 ? new THREE.Vector3(arm.x*50,0,arm.z*50) : new THREE.Vector3();
            const camera = cameraForSettings({direction:scenario.direction,projection:scenario.direction==='free'?'perspective':'orthographic',reverse:false},focus,undefined,scenario.span);
            if(scenario.inside){camera.position.set(arm.x*50,0,arm.z*50);focus.copy(camera.position).add(new THREE.Vector3(1,0,1));camera.lookAt(focus);}
            if(camera instanceof THREE.PerspectiveCamera) camera.aspect=width/height;
            else {camera.right=camera.top*width/height;camera.left=-camera.right;}
            camera.updateProjectionMatrix();
            const cameras = scenario.quad ? ['top','front','right','free'].map(direction => {
                const c=cameraForSettings({direction:/** @type {import('../../scripts/mapCamera.js').MapDirection} */(direction),projection:direction==='free'?'perspective':'orthographic',reverse:false},focus,undefined,120);
                if(c instanceof THREE.PerspectiveCamera)c.aspect=width/height;else {c.right=c.top*width/height;c.left=-c.right;}c.updateProjectionMatrix();return c;
            }) : [camera];
            const drawAll = () => {for(const c of cameras)draw(c,focus,scenario.span,!!scenario.section);};
            const cold = performance.now(); drawAll();await settle(scenario.span,!!scenario.section);drawAll(); complete(); const firstDrawWallMs=performance.now()-cold;
            drawAll(); complete();
            const cpu=[], wall=[], gpu=[], edits=[];
            for(let frame=0;frame<frames;frame++){
                if(scenario.navigate){camera.position.applyAxisAngle(new THREE.Vector3(0,1,0),0.015);camera.lookAt(focus);camera.updateMatrixWorld();}
                const editStart=performance.now();
                if(scenario.edit){const next=structuredClone(field);next.components[0].density+=Math.sin(frame+1)*0.025;volume.update(next);}
                if(scenario.edit && (backend==='sampled'||backend==='auto')){drawAll();await settle(scenario.span,!!scenario.section);}
                const query = timer ? gl.createQuery() : null;
                if(query && timer)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
                const start=performance.now(); drawAll(); const submitted=performance.now();
                if(query && timer)gl.endQuery(timer.TIME_ELAPSED_EXT);
                complete(); const finished=performance.now();
                cpu.push(submitted-start);wall.push(finished-start);
                if(scenario.edit)edits.push(finished-editStart);
                if(query && timer){
                    for(let attempt=0;attempt<100&&!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE);attempt++)await pause();
                    if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(timer.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6);
                    gl.deleteQuery(query);
                }
                await pause();
            }
            rows.push({case:scenario.name,backend,actualBackend:volume.diagnostics().backend,frames,views:cameras.length,sectionOnly:!!scenario.section,cpuSubmissionMs:summarize(cpu),completedWallMs:summarize(wall),gpuMs:gpu.length?summarize(gpu):null,editToCompletedRenderMs:edits.length?summarize(edits):null,firstDrawWallMs,memory:volume.resources.stats(),cache:volume.cache.stats()});
        }
        return { version:2, device, initializationMilliseconds, definition:structuredClone(definition), configuration:{viewport:[width,height],pigmentResolution:appearance.resolution,samples:appearance.quality,frames,detail:definition.detail,components:definition.components.length,baseEdits:definition.edits.length,armTarget:[arm.x,arm.y,arm.z]},
            notes:['Reference is the synchronous CPU bake/upload diagnostic; sampled is the GPU cache.','Completed wall time includes gl.finish and a synchronous 1-pixel readback; it is not GPU-only time.','GPU time is null when timer queries are unavailable or disjoint. Cache GPU time is separate from rendering queries.','First draw includes scheduling, cache generation/publication and possible shader compilation; steady rows exclude warm-up draws.','Edit-to-completed-render includes asynchronous cache scheduling and publication.','Four-views row is a sequential batch of four viewports of the stated dimensions.','DOM/canvas copies, labels and input dispatch are outside this microbenchmark.'], rows };
    } finally {volume.dispose();renderer.dispose();}
}
