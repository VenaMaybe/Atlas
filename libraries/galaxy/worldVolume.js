// @ts-check
import * as THREE from 'three';
import { legacySamplerCapacity as maxGalaxies, worldFieldUnitLy } from './definition.js';
import { cartographicAlphaBody, pigmentCompositeShader } from './material.js';
import { withRenderState } from './renderState.js';

const vertexShader='varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}';
/** @typedef {{galaxy:import('../../scripts/galaxyField.js').WorldGalaxy,texture:THREE.Texture}} Contributor */

/** One ray integrator sums spatial density at each sample BEFORE the common
 * cartographic material. Intrinsic textures are bounded contribution caches, not
 * separate galaxy pictures. Ray intervals skip empty gaps between distant supports.
 * @param {()=>void} changed */
export function createWorldVolume(changed) {
    const empty=new THREE.Data3DTexture(new Uint8Array(1),1,1,1);
    empty.format=THREE.RedFormat;empty.minFilter=empty.magFilter=THREE.LinearFilter;empty.needsUpdate=true;
    const uniforms={count:{value:0},local:{value:Array.from({length:maxGalaxies},()=>new THREE.Matrix4())},
        low:{value:Array.from({length:maxGalaxies},()=>new THREE.Vector3())},high:{value:Array.from({length:maxGalaxies},()=>new THREE.Vector3())},
        cameraPositionFrame:{value:new THREE.Vector3()},basis:{value:new THREE.Matrix3()},lens:{value:new THREE.Vector4()},
        orthographic:{value:false},pigment:{value:0.65},contour:{value:0.28},style:{value:0},fade:{value:1},
        ink:{value:new THREE.Color('#7fa9b5')},steps:{value:112}};
    /** @type {Record<string,THREE.IUniform>} */
    const densityUniforms={};
    for(let i=0;i<maxGalaxies;i++)densityUniforms['density'+i]={value:empty};
    const lookup=Array.from({length:maxGalaxies},(_,i)=>`if(count>${i}){
        vec3 q=(local[${i}]*vec4(p,1.)).xyz,uv=(q-low[${i}])/(high[${i}]-low[${i}]);
        if(all(greaterThanEqual(uv,vec3(0.)))&&all(lessThanEqual(uv,vec3(1.))))sum+=texture(density${i},uv).r;
    }`).join('\n');
    const material=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,
        uniforms:{...uniforms,...densityUniforms},vertexShader,fragmentShader:`
        precision highp float;precision highp sampler3D;varying vec2 screen;
        ${Array.from({length:maxGalaxies},(_,i)=>`uniform sampler3D density${i};`).join('\n')}
        uniform int count,steps,style;uniform mat4 local[${maxGalaxies}];
        uniform vec3 low[${maxGalaxies}],high[${maxGalaxies}],cameraPositionFrame,ink;
        uniform mat3 basis;uniform vec4 lens;uniform bool orthographic;uniform float pigment,contour,fade;
        float densityAt(vec3 p){float sum=0.;${lookup}return clamp(sum,0.,1.);}
        vec2 interval(vec3 o,vec3 d,vec3 lo,vec3 hi){
            float a=-1e30,b=1e30;
            for(int axis=0;axis<3;axis++){
                if(abs(d[axis])<1e-12){if(o[axis]<lo[axis]||o[axis]>hi[axis])return vec2(1e30,-1e30);}
                else{float t0=(lo[axis]-o[axis])/d[axis],t1=(hi[axis]-o[axis])/d[axis];a=max(a,min(t0,t1));b=min(b,max(t0,t1));}
            }
            return vec2(orthographic?a:max(a,0.),b);
        }
        void integrate(vec3 o,vec3 d,float a,float b,inout float optical,inout float peak){
            if(b<=a)return;float stepLength=(b-a)/float(steps);
            for(int i=0;i<176;i++){if(i>=steps)break;
                float value=densityAt(o+d*(a+(float(i)+.5)*stepLength));
                peak=max(peak,value);optical+=value*stepLength;
            }
        }
        void main(){
            vec3 origin=cameraPositionFrame,direction;
            if(orthographic){origin+=basis*vec3((screen-lens.zw)*lens.xy,0.);direction=basis*vec3(0.,0.,-1.);}
            else direction=normalize(basis*vec3((screen+lens.zw)*lens.xy,-1.));
            float starts[${maxGalaxies}],ends[${maxGalaxies}];
            for(int i=0;i<${maxGalaxies};i++){
                vec2 range=vec2(1e30,-1e30);
                if(i<count)range=interval((local[i]*vec4(origin,1.)).xyz,mat3(local[i])*direction,low[i],high[i]);
                starts[i]=range.x;ends[i]=range.y;
            }
            // Stable insertion sort, then union. Overlap is integrated only once;
            // empty distance between disjoint galaxies consumes no marching samples.
            for(int i=1;i<${maxGalaxies};i++)for(int j=i;j>0;j--){
                if(starts[j]>=starts[j-1])break;
                float a=starts[j],b=ends[j];starts[j]=starts[j-1];ends[j]=ends[j-1];starts[j-1]=a;ends[j-1]=b;
            }
            float a=starts[0],b=ends[0],optical=0.,peak=0.;
            for(int i=1;i<${maxGalaxies};i++){
                if(ends[i]<=starts[i])continue;
                if(starts[i]>b){integrate(origin,direction,a,b,optical,peak);a=starts[i];b=ends[i];}
                else b=max(b,ends[i]);
            }
            integrate(origin,direction,a,b,optical,peak);
            ${cartographicAlphaBody}
            gl_FragColor=vec4(ink,clamp(alpha*fade,0.,.92));
        }`});
    const geometry=new THREE.PlaneGeometry(2,2),quad=new THREE.Mesh(geometry,material);
    quad.frustumCulled=false;
    const scene=new THREE.Scene(),camera=new THREE.Camera();scene.add(quad);
    const composite=new THREE.ShaderMaterial({uniforms:{map:{value:/** @type {THREE.Texture|null} */(null)},grain:{value:0.25}},
        vertexShader,fragmentShader:pigmentCompositeShader,transparent:true,depthTest:false,depthWrite:false});
    const compositeScene=new THREE.Scene(),compositeQuad=new THREE.Mesh(geometry,composite);
    compositeQuad.frustumCulled=false;compositeScene.add(compositeQuad);
    /** @type {Map<import('../../scripts/views.js').View,{target:THREE.WebGLRenderTarget,key:string,draws:number,pixels:number}>} */
    const images=new Map();
    let owner=/** @type {THREE.WebGLRenderer|null} */(null),prepared=false,compiling=false,disposed=false,totalDraws=0,programEpoch=0;
    let failure='';
    let recording=false;
    /** @typedef {{area:string,revision:number,pixels:number,steps:number,submittedAt:number,submissionMs:number,gpuMs:number|null}} FrameMeasurement */
    /** @type {FrameMeasurement[]} */const measurements=[];
    /** @type {{query:WebGLQuery,row:FrameMeasurement}[]} */const queries=[];
    /** @param {THREE.WebGLRenderer} renderer */
    function pollTimers(renderer){
        const gl=/** @type {WebGL2RenderingContext} */(renderer.getContext());
        const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
        for(let i=queries.length-1;i>=0;i--){const {query,row}=queries[i];
            if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE))continue;
            if(timer&&!gl.getParameter(timer.GPU_DISJOINT_EXT))row.gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
            gl.deleteQuery(query);queries.splice(i,1);
        }
    }
    function reset(){programEpoch++;prepared=false;compiling=false;failure='';queries.length=0;for(const image of images.values())image.key='';changed();}
    const drawingSize=new THREE.Vector2();
    /** OrbitControls can change the last few floating-point bits on update even
     * without input. Ignore numerical drift well below a pigment pixel.
     * @param {number[]} values */
    const imageValues=values=>values.map(n=>Math.round(n*1e9)/1e9);
    /** @param {Contributor[]} contributors @param {THREE.Vector3} focus @param {number} rootUnitsPerFrame */
    function bindContributors(contributors,focus,rootUnitsPerFrame){
        uniforms.count.value=contributors.length;
        for(let i=0;i<maxGalaxies;i++){
            const source=contributors[i];densityUniforms['density'+i].value=source?.texture??empty;
            if(!source)continue;
            const g=source.galaxy,rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(...g.definition.rotation,'XYZ'));
            const translation=new THREE.Vector3(g.position.x-focus.x,g.position.y-focus.y,g.position.z-focus.z).divideScalar(rootUnitsPerFrame);
            uniforms.local.value[i].compose(translation,rotation,new THREE.Vector3().setScalar(g.definition.fieldUnitLy/worldFieldUnitLy)).invert();
            uniforms.low.value[i].fromArray(g.bounds.min);uniforms.high.value[i].fromArray(g.bounds.max);
        }
    }
    /** @param {THREE.WebGLRenderer} renderer */
    function prepareProgram(renderer){
        if(owner&&owner!==renderer)throw Error('World pigment must use the session GPU owner.');
        if(!owner){owner=renderer;owner.domElement.addEventListener('webglcontextrestored',reset);owner.domElement.addEventListener('webglcontextlost',reset);}
        if(!prepared&&!compiling){compiling=true;const epoch=programEpoch;
            Promise.all([renderer.compileAsync(scene,camera),renderer.compileAsync(compositeScene,camera)]).then(()=>{
                if(disposed||epoch!==programEpoch)return;prepared=true;compiling=false;changed();
            },reason=>{if(disposed||epoch!==programEpoch)return;failure=String(reason);compiling=false;changed();});
        }
    }

    return {
        /** Render into a per-camera image, then composite into the owner's current
         * framebuffer. Frame unit is physical, never the active editing grid.
         * @param {THREE.WebGLRenderer} renderer @param {import('../../scripts/views.js').View} view
         * @param {Contributor[]} contributors @param {number} rootUnitsPerFrame
         * @param {number} revision @param {number} spanLy */
        draw(renderer,view,contributors,rootUnitsPerFrame,revision,spanLy){
            prepareProgram(renderer);if(!prepared||failure)return false;
            renderer.getDrawingBufferSize(drawingSize);
            const scale=Math.min(1,Math.sqrt(300000/(drawingSize.x*drawingSize.y)));
            const width=Math.max(1,Math.floor(drawingSize.x*scale)),height=Math.max(1,Math.floor(drawingSize.y*scale));
            let image=images.get(view);
            if(!image){image={target:new THREE.WebGLRenderTarget(width,height,{depthBuffer:false,stencilBuffer:false}),key:'',draws:0,pixels:0};images.set(view,image);}
            const focus=view.controls.target;
            view.camera.updateMatrixWorld();
            const projection=view.camera.projectionMatrix.elements,ortho=view.camera instanceof THREE.OrthographicCamera;
            // Clip planes fit ordinary scene geometry every frame. They do not
            // affect these optical rays and must not invalidate cached pigment.
            const key=JSON.stringify([revision,width,height,imageValues(view.camera.matrixWorld.elements.map((n,i)=>i>=12&&i<=14?n/rootUnitsPerFrame:n)),
                imageValues([projection[0],projection[5],projection[ortho?12:8],projection[ortho?13:9]]),ortho,imageValues(focus.toArray().map(n=>n/rootUnitsPerFrame)),imageValues([spanLy/worldFieldUnitLy])]);
            if(image.key!==key){
                bindContributors(contributors,focus,rootUnitsPerFrame);
                uniforms.orthographic.value=view.camera instanceof THREE.OrthographicCamera;
                uniforms.cameraPositionFrame.value.copy(view.camera.position).sub(focus).divideScalar(rootUnitsPerFrame);
                uniforms.basis.value.setFromMatrix4(view.camera.matrixWorld);
                const p=view.camera.projectionMatrix.elements;
                uniforms.lens.value.set(1/p[0],1/p[5],p[uniforms.orthographic.value?12:8],p[uniforms.orthographic.value?13:9]);
                if(uniforms.orthographic.value){uniforms.lens.value.x/=rootUnitsPerFrame;uniforms.lens.value.y/=rootUnitsPerFrame;}
                // Match the lab's semantic fading in physical ly, retaining authored markers.
                uniforms.fade.value=THREE.MathUtils.smoothstep(spanLy,400,18000);
                image.target.setSize(width,height);
                pollTimers(renderer);
                const gl=/** @type {WebGL2RenderingContext} */(renderer.getContext()),timer=recording?gl.getExtension('EXT_disjoint_timer_query_webgl2'):null;
                const query=timer?gl.createQuery():null,start=performance.now();
                if(query&&timer)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
                withRenderState(renderer,()=>{
                    renderer.setRenderTarget(/** @type {NonNullable<typeof image>} */(image).target);renderer.setViewport(0,0,width,height);renderer.setScissorTest(false);
                    renderer.setClearColor(0,0);renderer.clear();renderer.autoClear=false;renderer.render(scene,camera);
                });
                if(query&&timer)gl.endQuery(timer.TIME_ELAPSED_EXT);
                if(recording){const row={area:view.element.closest('[data-area]')?.getAttribute('data-area')??'',revision,pixels:width*height,
                    steps:uniforms.steps.value,submittedAt:start,submissionMs:performance.now()-start,gpuMs:/** @type {number|null} */(null)};
                    measurements.push(row);if(measurements.length>128)measurements.shift();if(query)queries.push({query,row});}
                image.key=key;image.draws++;image.pixels=width*height;totalDraws++;
            }
            composite.uniforms.map.value=image.target.texture;
            renderer.render(compositeScene,camera);
            return true;
        },
        /** Explicit synchronous numerical diagnostic; never used for input or drawing.
         * Uses the SAME densityAt and transforms as ordinary pigment integration.
         * @param {THREE.WebGLRenderer} renderer @param {Contributor[]} contributors
         * @param {number} rootUnitsPerFrame @param {{x:number,y:number,z:number}[]} points */
        probe(renderer,contributors,rootUnitsPerFrame,points){
            if(!points.length)return [];
            const focus=new THREE.Vector3(points[0].x,points[0].y,points[0].z);
            bindContributors(contributors,focus,rootUnitsPerFrame);
            const samplePoint={value:new THREE.Vector3()};
            const probe=new THREE.ShaderMaterial({uniforms:{...material.uniforms,samplePoint},vertexShader,
                fragmentShader:material.fragmentShader.slice(0,material.fragmentShader.indexOf('void main(){'))+
                    'uniform vec3 samplePoint;void main(){gl_FragColor=vec4(vec3(densityAt(samplePoint)),1.);}',
                depthTest:false,depthWrite:false,blending:THREE.NoBlending});
            const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,stencilBuffer:false});
            const probeScene=new THREE.Scene(),mesh=new THREE.Mesh(geometry,probe);mesh.frustumCulled=false;probeScene.add(mesh);
            /** @type {number[]} */const values=[];
            try{withRenderState(renderer,()=>{
                renderer.autoClear=false;renderer.setRenderTarget(target);renderer.setViewport(0,0,1,1);renderer.setScissorTest(false);
                for(const p of points){samplePoint.value.set(p.x,p.y,p.z).sub(focus).divideScalar(rootUnitsPerFrame);
                    renderer.render(probeScene,camera);const pixel=new Uint8Array(4);renderer.readRenderTargetPixels(target,0,0,1,1,pixel);values.push(pixel[0]/255);}
            });}finally{target.dispose();probe.dispose();}
            return values;
        },
        /** @param {import('../../scripts/views.js').View} view */
        removeView(view){images.get(view)?.target.dispose();images.delete(view);},
        /** Explicit diagnostics only; normal rendering does not retain traces. */
        startTrace(){recording=true;measurements.length=0;},
        stopTrace(){recording=false;if(owner)pollTimers(owner);return measurements.map(row=>({...row}));},
        trace(){if(owner)pollTimers(owner);return measurements.map(row=>({...row}));},
        stats:()=>({prepared,failure,draws:totalDraws,images:images.size,pixels:[...images.values()].map(i=>i.pixels),bytes:[...images.values()].reduce((n,i)=>n+i.pixels*4,0)}),
        dispose(){
            disposed=true;
            owner?.domElement.removeEventListener('webglcontextrestored',reset);
            owner?.domElement.removeEventListener('webglcontextlost',reset);
            if(owner)for(const {query} of queries)(/** @type {WebGL2RenderingContext} */(owner.getContext())).deleteQuery(query);
            queries.length=0;
            for(const image of images.values())image.target.dispose();images.clear();
            material.dispose();composite.dispose();geometry.dispose();empty.dispose();
        }
    };
}
