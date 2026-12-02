// @ts-check
import * as THREE from 'three';
import { createFieldResources } from './fieldResources.js';
import { fieldShader } from './fieldShader.js';
import { defaultAppearance } from './appearance.js';
import { createGpuCache } from './gpuCache.js';
import { localBounds } from './cachePolicy.js';
export { defaultAppearance } from './appearance.js';

/** @typedef {import('./appearance.js').Appearance} Appearance */
const vertexShader = `varying vec2 screen; void main(){ screen=position.xy; gl_Position=vec4(position.xy,0.0,1.0); }`;

/** Two density backends, one ray integrator and one cartographic material.
 * @param {import('./field.js').Field} field */
export function createVolume(field, changed = () => {}, budget = /** @type {ReturnType<import('./performance.js').createBudget>|null} */(null),trace = /** @type {ReturnType<import('./performance.js').createPerformance>|null} */(null)) {
    const resources = createFieldResources(field);
    const cache = createGpuCache(field, changed,{onEvent:event=>trace?.record('cache-event',event)});
    let pendingField=/** @type {import('./field.js').Field|null} */(null),modelEditing=false;
    let localSpec = /** @type {import('./cachePolicy.js').Bounds|null} */ (null);
    let selected = 'procedural', lastSpan = 120, priority = false, localWanted = false;
    let preparedAppearance = defaultAppearance;
    let reduced = false,reason='explicit',state='settled';
    let lastRender = {backend:'direct',samples:112,resolution:0.5,cpuSubmissionMs:0,stale:false,revision:0,densityRevision:0};
    const uniforms = {
        ...resources.uniforms, field: { value: resources.texture }, backend: { value: 0 },
        cacheMin: {value:new THREE.Vector3()}, cacheMax:{value:new THREE.Vector3()},
        localField:{value:resources.texture},localMin:{value:new THREE.Vector3()},localMax:{value:new THREE.Vector3()},useLocal:{value:false},
        inverseProjection: { value: new THREE.Matrix4() }, cameraWorld: { value: new THREE.Matrix4() }, worldToGalaxy: { value: new THREE.Matrix4() },
        pigment: { value: 0.65 }, contour: { value: 0.28 }, ink: { value: new THREE.Color(defaultAppearance.color) }, fade: { value: 1 },
        style: { value: 0 }, steps: { value: 112 }, cut: { value: false }, section: { value: 0 }, sectionOnly: { value: false },
        focus: { value: new THREE.Vector3() }, focusRadius: { value: 1 }
    };
    /** Four small variants share integration and material code. The sampled programs
     * contain no procedural evaluator; section programs contain no ray loop.
     * @param {boolean} sampled @param {boolean} sectionView */
    function makeMaterial(sampled, sectionView, draft = false) { return new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader,
        fragmentShader: /* glsl */`
            precision highp float;
            precision highp sampler3D;
            varying vec2 screen;
            ${sampled ? 'uniform vec3 boundsMin,boundsMax;' : fieldShader}
            uniform sampler3D field;
            uniform sampler3D localField; uniform vec3 cacheMin,cacheMax,localMin,localMax; uniform bool useLocal;
            uniform mat4 inverseProjection, cameraWorld, worldToGalaxy;
            uniform float pigment, contour, fade, section, focusRadius;
            uniform int steps, style, backend;
            uniform bool cut, sectionOnly;
            uniform vec3 ink, focus;
            vec3 unproject(float depth) {
                vec4 p=inverseProjection*vec4(screen,depth,1.0);
                return (worldToGalaxy*cameraWorld*vec4(p.xyz/p.w,1.0)).xyz;
            }
            float densityAt(vec3 p,float footprint){
                ${sampled ? `
                vec3 uv=(p-cacheMin)/(cacheMax-cacheMin);
                float value=any(lessThan(uv,vec3(0.0)))||any(greaterThan(uv,vec3(1.0)))?0.0:texture(field,uv).r;
                if(useLocal){
                    vec3 q=(p-localMin)/(localMax-localMin);
                    float edge=min(min(q.x,min(q.y,q.z)),min(1.0-q.x,min(1.0-q.y,1.0-q.z)));
                    float weight=smoothstep(0.0,0.12,edge);
                    if(weight>0.0)value=mix(value,texture(localField,q).r,weight);
                }
                return value;` : 'return proceduralDensity(p,footprint);'}
            }
            ${sectionView ? '' : `
            void integrate(vec3 origin,vec3 direction,vec3 ox,vec3 oy,vec3 dx,vec3 dy,float a,float b,int count,inout float optical,inout float peak){
                if(b<=a) return;
                float stepLength=(b-a)/float(count);
                for(int i=0;i<${draft?32:176};i++){
                    if(i>=count) break;
                    float t=a+(float(i)+0.5)*stepLength;
                    vec3 p=origin+direction*t;
                    if(cut && p.y>section) continue;
                    ${sampled?'float density=densityAt(p,0.0);':`float pixel=max(length(ox+dx*t),length(oy+dy*t));
                    float density=densityAt(p,max(pixel,stepLength));`}
                    peak=max(peak,density); optical+=density*stepLength;
                }
            }`}
            void main(){
                vec3 origin=unproject(-1.0), direction=normalize(unproject(1.0)-origin);
                // Derivatives are taken outside divergent loops. They measure each ray's footprint.
                vec3 ox=dFdx(origin), oy=dFdy(origin), dx=dFdx(direction), dy=dFdy(direction);
                vec3 safeDirection=sign(direction+vec3(1e-12))*max(abs(direction),vec3(1e-8));
                vec3 a=(boundsMin-origin)/safeDirection, b=(boundsMax-origin)/safeDirection;
                vec3 lo=min(a,b), hi=max(a,b);
                float start=max(0.0,max(lo.x,max(lo.y,lo.z))), end=min(hi.x,min(hi.y,hi.z));
                if(end<=start) {gl_FragColor=vec4(0.0);return;}
                float optical=0.0, peak=0.0;
                ${sectionView ? `
                    float t=(section-origin.y)/safeDirection.y;
                    if(abs(direction.y)<1e-6 || t<start || t>end){gl_FragColor=vec4(0.0);return;}
                    vec3 p=origin+direction*t;
                    peak=densityAt(p,max(length(ox+dx*t),length(oy+dy*t))); optical=peak*0.3;
                ` : `
                    ${draft?'integrate(origin,direction,ox,oy,dx,dy,start,end,min(steps,32),optical,peak);':`
                    ${sampled?'if(!useLocal){integrate(origin,direction,ox,oy,dx,dy,start,end,steps,optical,peak);}else{':''}
                    // Coarse outer intervals retain context; the focus neighborhood gets the full budget.
                    float center=dot(focus-origin,direction);
                    float nearFocus=clamp(center-focusRadius,start,end), farFocus=clamp(center+focusRadius,start,end);
                    integrate(origin,direction,ox,oy,dx,dy,start,nearFocus,max(16,steps/4),optical,peak);
                    integrate(origin,direction,ox,oy,dx,dy,nearFocus,farFocus,steps,optical,peak);
                    integrate(origin,direction,ox,oy,dx,dy,farFocus,end,max(16,steps/4),optical,peak);
                    ${sampled?'}':''}`}
                `}
                float alpha=1.0-exp(-optical*pigment*9.0);
                float bands=peak*10.0, edgeDistance=abs(fract(bands+0.5)-0.5), width=max(fwidth(bands),0.018);
                float line=(1.0-smoothstep(width*0.35,width*1.2,edgeDistance))*smoothstep(0.035,0.12,peak);
                if(style==1) alpha=alpha*0.12+line*contour*0.85;
                else if(style==2) alpha=floor(alpha*7.0)/7.0+line*contour*0.3;
                else alpha+=line*contour*0.28;
                gl_FragColor=vec4(ink,clamp(alpha*fade,0.0,0.92));
            }`
    }); }
    const materials = {direct:makeMaterial(false,false),preview:makeMaterial(false,false,true),sampled:makeMaterial(true,false),directSection:makeMaterial(false,true),sampledSection:makeMaterial(true,true)};
    let material=materials.direct;
    const geometry = new THREE.PlaneGeometry(2, 2), quad = new THREE.Mesh(geometry, material); quad.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(quad);
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false });
    const composite = new THREE.ShaderMaterial({ uniforms: { map: { value: target.texture }, grain: { value: 0.25 } }, vertexShader, transparent: true, depthTest: false, depthWrite: false,
        fragmentShader: `varying vec2 screen; uniform sampler2D map; uniform float grain; void main(){
            gl_FragColor=texture2D(map,screen*0.5+0.5);
            float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
            gl_FragColor.a*=1.0-grain*0.35*n;
            #include <colorspace_fragment>
        }` });
    const compositeScene = new THREE.Scene(), compositeQuad = new THREE.Mesh(geometry, composite); compositeQuad.frustumCulled = false; compositeScene.add(compositeQuad);
    const rotation = new THREE.Matrix4(), inverse = new THREE.Matrix4(), drawingSize = new THREE.Vector2();
    /** @type {WeakMap<THREE.Material,{ready:boolean}>} */let programs=new WeakMap();
    /** @type {Set<Promise<void>>} */const compiling=new Set();
    /** @type {THREE.WebGLRenderer|null} */let shaderOwner=null;
    function resetPrograms(){programs=new WeakMap();compiling.clear();changed();}
    /** @param {import('../../scripts/views.js').MapCamera} camera @param {Appearance} appearance @param {number} fade @param {THREE.Vector3} [focus] @param {number} [span] @param {boolean} [moving] */
    function prepare(camera, appearance, fade, focus = new THREE.Vector3(), span = 120, moving = false, active = false, detail = span < 16,editing = false) {
        const stride=budget&&appearance.backend==='auto'&&!appearance.sectionOnly?3:1;
        if(pendingField){resources.update(pendingField,stride);pendingField=null;trace?.record('field-upload',{revision:cache.revision,curves:resources.stats().curveSegments,stride});}else resources.setCurveStride(stride);modelEditing=editing;
        preparedAppearance=appearance;lastSpan=span;priority=active;localWanted=detail;
        reason=appearance.sectionOnly?'section-density':'explicit-backend';
        reduced=moving&&appearance.interactive;
        selected=appearance.backend;
        if (appearance.backend === 'reference') {resources.ensureCache();uniforms.field.value=resources.texture;uniforms.cacheMin.value.copy(uniforms.boundsMin.value);uniforms.cacheMax.value.copy(uniforms.boundsMax.value);selected='sampled';}
        camera.updateMatrixWorld(); rotation.makeRotationX(THREE.MathUtils.degToRad(appearance.tilt)); inverse.copy(rotation).invert();
        uniforms.worldToGalaxy.value.makeScale(0.02, 0.02, 0.02).multiply(inverse);
        uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse); uniforms.cameraWorld.value.copy(camera.matrixWorld);
        uniforms.focus.value.copy(focus).applyMatrix4(uniforms.worldToGalaxy.value);
        uniforms.focusRadius.value = Math.max(0.00005, span / 50 * 0.65);
        uniforms.ink.value.set(appearance.color); uniforms.pigment.value = appearance.pigment; uniforms.contour.value = appearance.contours; uniforms.fade.value = fade;
        uniforms.style.value = appearance.style === 'contour' ? 1 : appearance.style === 'bands' ? 2 : 0;
        uniforms.steps.value = reduced ? Math.min(48, appearance.quality) : appearance.quality;
        uniforms.cut.value = appearance.cut; uniforms.section.value = appearance.section / 50; uniforms.sectionOnly.value = appearance.sectionOnly;
        composite.uniforms.grain.value = appearance.grain;
    }
    /** Low-resolution pigment, full-resolution grid and typography. @param {THREE.WebGLRenderer} renderer @param {THREE.Camera} camera @param {Appearance} appearance @param {boolean} [moving] */
    function render(renderer, camera, appearance, moving = false) {
        if(!shaderOwner){shaderOwner=renderer;renderer.domElement.addEventListener('webglcontextrestored',resetPrograms);}
        const start=performance.now();
        const wantsCache=(selected==='auto'&&!preparedAppearance.sectionOnly)||preparedAppearance.backend==='sampled';
        uniforms.useLocal.value=false;
        let stale=false, actual='direct',densityRevision=cache.revision;
        if(wantsCache){
            cache.request(renderer,'overview',{bounds:resources.bounds,size:[128,48,128]});
            const states=cache.stats().slots,failed=states[0].state==='failed',localFailed=states[1].state==='failed';
            const front=failed?null:cache.front();
            if(selected==='auto' && localWanted && priority && !moving){
                localSpec=localBounds(uniforms.focus.value.toArray(),lastSpan,localSpec);
                cache.request(renderer,'local',{bounds:localSpec,size:[96,96,96]});
            }
            const local=cache.front('local');
            const localFits=local && local.revision===cache.revision && uniforms.focus.value.toArray().every((n,i)=>n>local.spec.bounds.min[i]&&n<local.spec.bounds.max[i]);
            // Retain an explicitly stale complete overview while rebuilding. The active
            // editor gets a current, reduced direct preview instead of obsolete pigment.
            if(front && !(selected==='auto' && front.revision!==cache.revision && priority && (modelEditing||!moving))){
                selected='sampled';uniforms.field.value=front.target.texture;uniforms.cacheMin.value.fromArray(front.spec.bounds.min);uniforms.cacheMax.value.fromArray(front.spec.bounds.max);
                stale=front.revision!==cache.revision;actual='overview';densityRevision=front.revision;
                if(localFits && local && !stale && localWanted){uniforms.localField.value=local.target.texture;uniforms.localMin.value.fromArray(local.spec.bounds.min);uniforms.localMax.value.fromArray(local.spec.bounds.max);uniforms.useLocal.value=true;actual='local + overview';}
                reason=moving?'navigation-cache':localWanted&&!localFits?'waiting-local-cache':'complete-cache';
            }else {
                selected='procedural';
                if(preparedAppearance.interactive && !failed && !(localWanted&&localFailed) && (!front || priority)) {reduced=true;uniforms.steps.value=Math.min(48,appearance.quality);}
                if(failed||localWanted&&localFailed)actual='direct (cache failed)';
                reason=front?'current-edit-preview':'waiting-overview-cache';
                if(preparedAppearance.backend==='auto')reduced=true;
            }
        }else if(preparedAppearance.backend==='reference')actual='CPU reference';
        material=selected==='sampled'?(preparedAppearance.sectionOnly?materials.sampledSection:materials.sampled):(preparedAppearance.sectionOnly?materials.directSection:materials.direct);
        quad.material=material;
        renderer.getDrawingBufferSize(drawingSize);
        state=moving?'interactive':reduced?'current-preview':'settled';
        const draft=budget?.draft(selected!=='sampled',appearance.previewPreset==='performance')??{pixels:selected==='sampled'?140000:96000,samples:selected==='sampled'?64:24,octaves:2};
        const settledPixels=appearance.previewPreset==='performance'?180000:300000;
        const settledScale=budget&&appearance.backend==='auto'&&appearance.previewPreset!=='unlimited'?Math.min(appearance.resolution,Math.sqrt(settledPixels/(drawingSize.x*drawingSize.y))):appearance.resolution;
        const scale = reduced ? Math.min(appearance.resolution,selected==='sampled'?0.4:1,Math.sqrt(draft.pixels/(drawingSize.x*drawingSize.y))) : settledScale;
        if(reduced){uniforms.steps.value=Math.min(uniforms.steps.value,draft.samples);uniforms.contour.value=0;}
        if(reduced&&selected!=='sampled'&&!preparedAppearance.sectionOnly){material=materials.preview;quad.material=material;}
        uniforms.detailOctaves.value=reduced&&selected!=='sampled'?Math.min(resources.field.detail.octaves,draft.octaves):resources.field.detail.octaves;
        const w = Math.max(1, Math.round(drawingSize.x * scale)), h = Math.max(1, Math.round(drawingSize.y * scale));
        if (target.width !== w || target.height !== h) target.setSize(w, h);
        const previous = renderer.getRenderTarget(); renderer.setRenderTarget(target);
        if(budget){let program=programs.get(material);if(!program){program={ready:false};programs.set(material,program);const pending=program;const task=renderer.compileAsync(scene,camera).then(()=>{pending.ready=true;changed();},()=>{pending.ready=true;changed();});compiling.add(task);task.finally(()=>compiling.delete(task));}
            if(!program.ready){renderer.setRenderTarget(previous);lastRender={backend:'preparing shader',samples:0,resolution:scale,cpuSubmissionMs:performance.now()-start,stale:true,revision:cache.revision,densityRevision};state='preparing';reason='asynchronous-shader-compilation';return;}}
        renderer.render(scene, camera);
        renderer.setRenderTarget(previous); renderer.render(compositeScene, camera);
        lastRender={backend:actual,samples:preparedAppearance.sectionOnly?1:uniforms.steps.value,resolution:scale,cpuSubmissionMs:performance.now()-start,stale,revision:cache.revision,densityRevision};
    }
    return { resources, cache, scene, get material(){return material;}, rotation, prepare, render,async readyShaders(){await Promise.all([...compiling]);},diagnostics:()=>({...lastRender,state,reason,octaves:uniforms.detailOctaves.value,curveStride:resources.stats().curveStride,cache:cache.stats()}),
        /** @param {import('./field.js').Field} next */
        update(next){resources.update(next);cache.update(next);},
        /** Coalesce parameter/index uploads; invalidation itself is immediate.
         * @param {import('./field.js').Field} next */
        queueUpdate(next){pendingField=next;cache.update(next);},
        dispose() {shaderOwner?.domElement.removeEventListener('webglcontextrestored',resetPrograms);cache.dispose();resources.dispose(); geometry.dispose(); Object.values(materials).forEach(m=>m.dispose()); composite.dispose(); target.dispose(); }
    };
}
