// @ts-check
import * as THREE from 'three';
import { createFieldResources } from './fieldResources.js';
import { fieldShader } from './fieldShader.js';
import { cacheKey } from './cachePolicy.js';

/** @typedef {{min:number[],max:number[]}} Bounds */
/** @typedef {{bounds:Bounds,size:number[]}} CacheSpec */
/** @typedef {'invalidated'|'queued'|'generating'|'ready'|'failed'} CacheState */
/** @typedef {ReturnType<typeof generate>} Generation */
/** @typedef {{key:string,revision:number,field:import('./field.js').Field,spec:CacheSpec,target:THREE.WebGL3DRenderTarget,milliseconds:number,gpuMilliseconds:number|null,publishedAt:number}} Entry */
/** @typedef {{material:THREE.ShaderMaterial,geometry:THREE.PlaneGeometry,scene:THREE.Scene,camera:THREE.Camera}} Kernel */

/** A bounded, layered GPU bake. No density readback or CPU voxel loop. Each batch
 * completes before the next batch is submitted, limiting pressure on shared GPUs.
 * @param {THREE.WebGLRenderer} renderer @param {import('./field.js').Field} field @param {CacheSpec} spec
 * @param {{kernel?:Kernel}} [shared] */
function generate(renderer, field, spec, shared = {}) {
    const resources = createFieldResources(field), [w,h,d] = spec.size;
    const extent = spec.bounds.max.map((n,i) => n - spec.bounds.min[i]);
    const footprint = Math.max(...extent.map((n,i) => n / spec.size[i]));
    const target = new THREE.WebGL3DRenderTarget(w,h,d,{format:THREE.RedFormat,type:THREE.UnsignedByteType,internalFormat:'R8',minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:false,stencilBuffer:false,generateMipmaps:false});
    target.texture.colorSpace = THREE.NoColorSpace;
    const uniforms={...resources.uniforms,cacheMin:{value:new THREE.Vector3(...spec.bounds.min)},cacheExtent:{value:new THREE.Vector3(...extent)},cacheSize:{value:new THREE.Vector3(w,h,d)},layer:{value:0},footprint:{value:footprint}};
    if(!shared.kernel){
    const material = new THREE.ShaderMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,uniforms,
        vertexShader:'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader:`precision highp float; ${fieldShader}
        uniform vec3 cacheMin,cacheExtent,cacheSize; uniform float layer,footprint;
        void main(){vec3 p=cacheMin+vec3(gl_FragCoord.xy,layer+0.5)/cacheSize*cacheExtent;
        gl_FragColor=vec4(proceduralDensity(p,footprint),0.0,0.0,1.0);}`});
    const geometry = new THREE.PlaneGeometry(2,2), scene = new THREE.Scene(), camera = new THREE.Camera();
    const quad = new THREE.Mesh(geometry,material); quad.frustumCulled=false; scene.add(quad);
    shared.kernel={material,geometry,scene,camera};
    }
    const {material,scene,camera}=shared.kernel;
    for(const [key,uniform] of Object.entries(uniforms))material.uniforms[key].value=uniform.value;
    material.uniformsNeedUpdate=true;
    const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext());
    const timer = /** @type {{TIME_ELAPSED_EXT:number,GPU_DISJOINT_EXT:number}|null} */ (gl.getExtension('EXT_disjoint_timer_query_webgl2'));
    let layer=0, compiled=false, disposed=false, checked=false, gpuMilliseconds=0, measured=false, disjoint=false;
    /** @type {WebGLSync|null} */ let fence=null;
    /** @type {WebGLQuery|null} */ let query=null;
    /** @type {Error|null} */ let error=null;
    const started=performance.now();
    // KHR_parallel_shader_compile, when available, keeps shader linking out of input handlers.
    renderer.compileAsync(scene,camera).then(() => {compiled=true;}, reason => {error=reason instanceof Error?reason:Error(String(reason));});
    function step() {
        if(disposed) throw Error('Disposed cache generation.');
        if(error) throw error;
        if(gl.isContextLost()) throw Error('WebGL context lost during cache generation.');
        if(!compiled) return false;
        if(fence){
            const status=gl.clientWaitSync(fence,0,0);
            if(status===gl.WAIT_FAILED) throw Error('GPU cache fence failed.');
            if(status===gl.TIMEOUT_EXPIRED) return false;
            gl.deleteSync(fence);fence=null;
            if(query && timer){
                if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(timer.GPU_DISJOINT_EXT)){gpuMilliseconds+=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;measured=true;}
                else disjoint=true;
                gl.deleteQuery(query);query=null;
            }
            if(layer===d) return true;
        }
        const previous=renderer.getRenderTarget(), face=renderer.getActiveCubeFace(), mip=renderer.getActiveMipmapLevel();
        const viewport=renderer.getViewport(new THREE.Vector4()), scissor=renderer.getScissor(new THREE.Vector4()), test=renderer.getScissorTest(), auto=renderer.autoClear;
        try {
            renderer.autoClear=false;
            query=timer?gl.createQuery():null;
            if(query && timer)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
            const end=Math.min(d,layer+8);
            for(;layer<end;layer++){
                material.uniforms.layer.value=layer;renderer.setRenderTarget(target,layer);
                renderer.setViewport(0,0,w,h);renderer.setScissorTest(false);
                if(!checked){if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('R8 3D framebuffer is incomplete.');checked=true;}
                renderer.render(scene,camera);
            }
        } finally {
            if(query && timer)gl.endQuery(timer.TIME_ELAPSED_EXT);
            renderer.setRenderTarget(previous,face,mip);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(test);renderer.autoClear=auto;
        }
        fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
        if(!fence)throw Error('Could not create GPU cache fence.');
        return false;
    }
    return {target,step,get layers(){return layer;},get milliseconds(){return performance.now()-started;},get gpuMilliseconds(){return measured&&!disjoint?gpuMilliseconds:null;},
        dispose(keepTarget=false){if(disposed)return;disposed=true;if(fence)gl.deleteSync(fence);if(query)gl.deleteQuery(query);resources.dispose();if(!keepTarget)target.dispose();}};
}

/** Two slots (one overview and one local), at most one in-flight job. Publication
 * happens only after every layer and its GPU fence complete. New revisions replace
 * queued work, cancel obsolete work, and keep the last complete front explicitly stale.
 * @param {import('./field.js').Field} initial @param {() => void} changed
 * @param {{generate?:typeof generate,requestFrame?:(callback:()=>void)=>number,cancelFrame?:(id:number)=>void,now?:()=>number,onEvent?:(event:Record<string,any>)=>void}} [options] */
export function createGpuCache(initial, changed = () => {}, options = {}) {
    /** @type {{kernel?:Kernel}} */ const shared={};
    const make=options.generate??((renderer,field,spec)=>generate(renderer,field,spec,shared)),requestFrame=options.requestFrame??requestAnimationFrame,cancelFrame=options.cancelFrame??cancelAnimationFrame,now=options.now??(()=>performance.now());
    let field=initial, revision=0, disposed=false, frame=0, due=0;
    /** @type {THREE.WebGLRenderer|null} */ let renderer=null;
    /** @type {{slot:Slot,generation:Generation,key:string,revision:number,field:import('./field.js').Field,spec:CacheSpec}|null} */ let job=null;
    /** @typedef {{name:string,state:CacheState,spec:CacheSpec|null,key:string,front:Entry|null,error:string}} Slot */
    /** @type {Slot[]} */ const slots=['overview','local'].map(name => ({name,state:'invalidated',spec:null,key:'',front:null,error:''}));
    const counters={started:0,published:0,cancelled:0,failed:0};
    function contextLost(){
        cancel();cancelFrame(frame);frame=0;
        for(const slot of slots){slot.front?.target.dispose();slot.front=null;slot.state='failed';slot.error='WebGL context lost.';}
        changed();
    }
    function contextRestored(){update(field);changed();}
    function schedule(){if(!disposed && renderer && !frame && (job || slots.some(s=>s.state==='queued')))frame=requestFrame(tick);}
    function cancel(){if(job){options.onEvent?.({event:'cancelled',slot:job.slot.name,revision:job.revision});job.generation.dispose();job=null;counters.cancelled++;}}
    function tick(){
        frame=0;if(disposed || !renderer)return;
        /** @type {Slot|undefined} */ let starting;
        try {
            if(!job && now()>=due){
                const slot=slots.find(s=>s.state==='queued'&&s.spec);
                if(slot && slot.spec){starting=slot;slot.state='generating';counters.started++;options.onEvent?.({event:'generating',slot:slot.name,revision});job={slot,generation:make(renderer,field,slot.spec),key:slot.key,revision,field,spec:slot.spec};}
            }
            if(job && job.generation.step()){
                const completed=job;
                if(completed.key===completed.slot.key && completed.revision===revision){
                    const entry={key:completed.key,revision,field:completed.field,spec:completed.spec,target:completed.generation.target,milliseconds:completed.generation.milliseconds,gpuMilliseconds:completed.generation.gpuMilliseconds,publishedAt:now()};
                    completed.generation.dispose(true);completed.slot.front?.target.dispose();completed.slot.front=entry;completed.slot.state='ready';counters.published++;options.onEvent?.({event:'published',slot:completed.slot.name,revision,milliseconds:entry.milliseconds,gpuMs:entry.gpuMilliseconds});
                }else completed.generation.dispose();
                job=null;changed();
            }
        }catch(reason){
            if(job){job.slot.state='failed';job.slot.error=String(reason);job.generation.dispose();job=null;counters.failed++;changed();}
            else if(starting){starting.state='failed';starting.error=String(reason);counters.failed++;changed();}
        }
        schedule();
    }
    /** @param {import('./field.js').Field} next */
    function update(next){
        field=next;revision++;cancel();cancelFrame(frame);frame=0;due=now()+60;
        options.onEvent?.({event:'invalidated',revision});
        for(const slot of slots){if(slot.spec)slot.key=cacheKey(revision,slot.spec.bounds,slot.spec.size);slot.state='invalidated';slot.error='';}
        // A subsequent viewport request queues only the caches it actually needs.
    }
    /** @param {THREE.WebGLRenderer} owner @param {'overview'|'local'} name @param {CacheSpec} spec */
    function request(owner,name,spec){
        if(disposed)return;
        if(renderer&&renderer!==owner)throw Error('A density cache cannot be shared between WebGL contexts.');
        if(!renderer){renderer=owner;renderer.domElement?.addEventListener('webglcontextlost',contextLost);renderer.domElement?.addEventListener('webglcontextrestored',contextRestored);}
        const slot=slots[name==='overview'?0:1],key=cacheKey(revision,spec.bounds,spec.size);
        if(slot.key!==key||slot.state==='invalidated'){if(job?.slot===slot)cancel();slot.spec=spec;slot.key=key;slot.state='queued';slot.error='';options.onEvent?.({event:'queued',slot:name,revision,bounds:spec.bounds,size:spec.size});}
        schedule();
    }
    return {update,request,get revision(){return revision;},
        /** @param {'overview'|'local'} [name] */
        front:(name='overview')=>slots[name==='overview'?0:1].front,
        stats:()=>({revision,...counters,active:job?{slot:job.slot.name,layers:job.generation.layers}:null,slots:slots.map(s=>({name:s.name,state:s.state,revision:s.front?.revision??null,stale:!!s.front&&s.front.revision!==revision,bounds:s.front?.spec.bounds??null,size:s.front?.spec.size??null,bytes:s.front?s.front.spec.size.reduce((a,b)=>a*b,1):0,milliseconds:s.front?.milliseconds??null,gpuMilliseconds:s.front?.gpuMilliseconds??null,error:s.error})),allocatedBytes:slots.reduce((n,s)=>n+(s.front?s.front.spec.size.reduce((a,b)=>a*b,1):0),0)+(job?job.spec.size.reduce((a,b)=>a*b,1):0)}),
        /** Explicit diagnostic waiting, never called by viewport input/rendering.
         * @param {'overview'|'local'} [name] */
        async ready(name='overview'){
            const slot=slots[name==='overview'?0:1],start=performance.now();
            while(!disposed && slot.state!=='ready'){
                if(slot.state==='failed')throw Error(slot.error);
                if(performance.now()-start>30000)throw Error('Cache generation timed out.');
                await new Promise(resolve=>setTimeout(resolve,16));
            }
            if(disposed)throw Error('Cache disposed.');return slot.front;
        },
        dispose(){disposed=true;cancelFrame(frame);cancel();for(const s of slots){s.front?.target.dispose();s.front=null;}renderer?.domElement?.removeEventListener('webglcontextlost',contextLost);renderer?.domElement?.removeEventListener('webglcontextrestored',contextRestored);shared.kernel?.material.dispose();shared.kernel?.geometry.dispose();shared.kernel=undefined;}
    };
}
