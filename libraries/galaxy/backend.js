// @ts-check
import * as THREE from 'three';
import { createPageCache } from './pageCache.js';
import { createBrickAtlas } from './atlas.js';
import { planView, projectMoments, projectBounds } from './planner.js';
import { transformedBounds } from './spatial.js';
import { createSourceIndex } from './spatial.js';
import { withRenderState } from './renderState.js';
import { watercolorAlphaBody } from './material.js';
import {createReferenceImages} from './referenceImages.js';
import { sparseShader } from './sparseShader.js';
import { changedRegion } from './invalidation.js';
import { sourcePoint } from './spatial.js';
import { sampleBrick } from './producer.js';
import { sourceUniform } from './sourceUniform.js';
import { createLodMetric } from './lod.js';
import { createVoxelDebug,selectVoxelRegions } from './voxelDebug.js';
import { createRayDebug } from './rayDebug.js';
import { debugOverlay, lodColor } from './debug.js';
import { worldCacheSources, changedWorldRegion } from './worldCache.js';
import { captureProjection, retainedImageTransform, retainedImageSampling, retainedImageClip } from './retainedProjection.js';
import {channelPreviewValues,channelMode} from './channelLayout.js';

const vertex='varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}';
const sharedWorldThreshold=8;
const modes=/** @type {const} */(['legacy','normalized','calibrated']);
const emptyChannels=()=>({legacy:{stellar:0,emission:0,dust:0},normalized:{stellar:0,emission:0,dust:0},calibrated:{stellar:0,emission:0,dust:0}});
/** @typedef {import('./planner.js').View} View */
/** @typedef {{renderMode:'sparse'|'reference',pixelBudget:number,pixelBudgetUnit:'pixels'|'percent',maxLevel:number|null,densityBlocks:number,steps:number,errorPixels:number,exposure:number,fade:boolean,symbols:boolean,pigment:number,contours:number,grain:number,color:string,washOpacity:number,quantization:number,bandCount:number,debugMode:number,debugLayers:number,debugRayCount:number,debugCull:boolean,debugBackfaces:boolean,debugOpacity:number,debugFirstHit:boolean,debugSlice:number,debugDensity:number,debugVoxelLimit:number,maxInFlight:number}} Settings */
/** @type {Readonly<Settings>} */
export const defaultBackendSettings=Object.freeze({renderMode:'sparse',pixelBudget:120000,pixelBudgetUnit:'pixels',maxLevel:null,densityBlocks:512,steps:32,errorPixels:3,exposure:1,fade:false,symbols:false,pigment:.65,contours:.28*.28/.85,grain:.25,color:'#7fa9b5',washOpacity:1,quantization:0,bandCount:7,debugMode:0,debugLayers:0,debugRayCount:25,debugCull:false,debugBackfaces:true,debugOpacity:1,debugFirstHit:false,debugSlice:.5,debugDensity:.05,debugVoxelLimit:30000,maxInFlight:1});
/** @param {Settings} input */
export function validateBackendSettings(input){const next={...input};if(!['sparse','reference'].includes(next.renderMode)||typeof next.color!=='string'||!/^#[0-9a-f]{6}$/i.test(next.color)||!Number.isInteger(next.bandCount)||next.bandCount<2||next.bandCount>256||!['pixels','percent'].includes(next.pixelBudgetUnit)||next.maxLevel!==null&&(!Number.isInteger(next.maxLevel)||next.maxLevel<0||next.maxLevel>2147483647)||['debugCull','debugBackfaces','debugFirstHit'].some(k=>typeof next[/** @type {'debugCull'|'debugBackfaces'|'debugFirstHit'} */(k)]!=='boolean')||next.debugOpacity<0||next.debugOpacity>1||!Number.isInteger(next.debugLayers)||next.debugLayers<0||next.debugLayers>31||!Number.isInteger(next.debugRayCount)||next.debugRayCount<1||next.debugRayCount>1024||!Number.isInteger(next.debugVoxelLimit)||next.debugVoxelLimit<1||next.debugVoxelLimit>250000||!Number.isInteger(next.densityBlocks)||next.densityBlocks<1||next.densityBlocks>2048||Object.keys(next).some(k=>!(k in defaultBackendSettings))||typeof next.fade!=='boolean'||typeof next.symbols!=='boolean'||!Object.entries(next).every(([k,v])=>k==='renderMode'?v==='sparse'||v==='reference':k==='maxLevel'?v===null||typeof v==='number'&&Number.isFinite(v):k==='color'?typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v):k==='pixelBudgetUnit'?v==='pixels'||v==='percent':['fade','symbols','debugCull','debugBackfaces','debugFirstHit'].includes(k)?typeof v==='boolean':typeof v==='number'&&Number.isFinite(v))||![1,2].includes(next.maxInFlight)||!Number.isInteger(next.debugMode)||next.debugMode<0||next.debugMode>6||next.debugDensity<0||next.debugDensity>1||next.debugSlice<0||next.debugSlice>1||(next.pixelBudgetUnit==='pixels'?(!Number.isInteger(next.pixelBudget)||next.pixelBudget<1||next.pixelBudget>16000000):(next.pixelBudget<=0||next.pixelBudget>100))||!Number.isInteger(next.steps)||next.steps<1||next.steps>2147483647||next.errorPixels<.25||next.errorPixels>16||next.exposure<=0||next.exposure>1e20||['pigment','contours','grain','washOpacity','quantization'].some(k=>next[/** @type {'pigment'|'contours'|'grain'|'washOpacity'|'quantization'} */(k)]<0||next[/** @type {'pigment'|'contours'|'grain'|'washOpacity'|'quantization'} */(k)]>1))throw Error('Invalid galaxy backend settings.');return {...next};}
/** Legacy single-mode callers can coexist with independent debug flags.
 * @param {Settings} current @param {Partial<Settings>} patch */
export function patchBackendSettings(current,patch){const next={...current,...patch};if(patch.pixelBudget!==undefined&&patch.pixelBudgetUnit===undefined)next.pixelBudgetUnit='pixels';if(patch.debugMode!==undefined&&patch.debugLayers===undefined)next.debugLayers=({0:0,1:1,2:2,3:0,4:0,5:4,6:8})[patch.debugMode]??0;return validateBackendSettings(next);}
/** Galaxy image pixels are distinct from stored density voxels.
 * @param {Settings} settings @param {number} width @param {number} height @param {number} visibleCount */
export function galaxyImageSize(settings,width,height,visibleCount){const scale=Math.min(1,Math.sqrt(settings.pixelBudgetUnit==='percent'?settings.pixelBudget/100:settings.pixelBudget/Math.max(1,visibleCount)/(width*height)));return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};}
/** @param {number[]} values @param {number} [width] */
function table(values,width=256){const height=Math.max(1,Math.ceil(values.length/4/width)),data=new Float32Array(width*height*4);data.set(values);
    const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);texture.needsUpdate=true;return texture;}
/** @param {THREE.DataTexture} texture */
const tableSize=texture=>new THREE.Vector2(texture.image.width,texture.image.height);

/** A reusable host-supplied-renderer backend. Recipes and physical transforms enter
 * through setSources; the workspace, history, tools and project schema live outside.
 * @param {THREE.WebGLRenderer} renderer @param {()=>void} changed
 * @param {(event:import('./pageCache.js').WorkerStartupEvent)=>void} [workerEvent] */
export function createGalaxyBackend(renderer,changed,workerEvent){
    let revision=0,disposed=false,compileStarted=false,prepared=false,compileEpoch=0,failure='',visibleCount=1,frameUnit=50000;
    let settings={...defaultBackendSettings},channelPreview=0;
    let lastTiming={submissionMs:0,gpuMs:/** @type {number|null} */(null),completionMs:0};
    const dirty=()=>{revision++;changed();};
    let lodFrozen=false;
    /** @type {WeakMap<View,{view:View,width:number,height:number,spanLy:number}>} */const virtualSpecs=new WeakMap();
    /** @type {Map<View,{view:View,width:number,height:number,spanLy:number}>} */const lodCameras=new Map();
    /** @type {WeakMap<View,number>} */const lodSpans=new WeakMap();
    /** @type {Map<View,{width:number,height:number}>} */const lodSizes=new Map();
    /** @param {View} view @param {number} width @param {number} height */
    function captureLod(view,width,height){const camera=view.camera.clone();camera.updateMatrixWorld();const snapshot={view:{camera,controls:{target:view.controls.target.clone()},element:view.element},width,height,spanLy:lodSpans.get(view)??0};lodCameras.set(view,snapshot);virtualSpecs.set(snapshot.view,snapshot);changed();return snapshot;}

    let cache=createPageCache({slots:settings.densityBlocks,changed:()=>{atlas.changed();dirty();},produced:page=>atlas.produced(page),workerEvent}),atlas=createBrickAtlas(cache);
    /** @type {import('./spatial.js').Source[]} */let sources=[];
    /** @type {import('./spatial.js').Source[]} */let worlds=[];
    /** Compact session IDs keep world keys small while dragging distinct recipes. */
    /** @type {Map<string,number>} */const recipeIds=new Map();let nextRecipeId=0;
    let index=createSourceIndex(sources);
    const geometry=new THREE.PlaneGeometry(2,2),camera=new THREE.Camera();
    const placeholder=table([0,0,0,0]);
    const uniforms={contourPeaks:{value:true},debugMode:{value:0},debugPalette:{value:Array.from({length:21},(_,i)=>lodColor(i))},atlas:{value:atlas.texture},nodes:{value:atlas.nodes},sources:{value:placeholder},tiles:{value:placeholder},references:{value:placeholder},
        sourceSize:{value:new THREE.Vector2(256,1)},tileSize:{value:new THREE.Vector2(1,1)},referenceSize:{value:new THREE.Vector2(256,1)},pixels:{value:new THREE.Vector2(1,1)},
        atlasSide:{value:atlas.side},atlasSize:{value:atlas.size},lodError:{value:1.5},exposure:{value:1},basis:{value:new THREE.Matrix3()},cameraFrame:{value:new THREE.Vector3()},lodCameraFrame:{value:new THREE.Vector3()},lodOrthographic:{value:true},lens:{value:new THREE.Vector4()},orthographic:{value:true},steps:{value:64},maxLevel:{value:-1}};
    const material=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:sparseShader,uniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
    const scene=new THREE.Scene(),quad=new THREE.Mesh(geometry,material);quad.frustumCulled=false;scene.add(quad);
    const composite=new THREE.ShaderMaterial({vertexShader:vertex,depthTest:false,depthWrite:false,transparent:true,uniforms:{channelPreview:{value:0},imageTransform:{value:new THREE.Vector4(1,1,0,0)},map:{value:/** @type {THREE.Texture|null} */(null)},ink:{value:new THREE.Color('#7fa9b5')},pigment:{value:.65},contour:{value:.28},washOpacity:{value:1},quantization:{value:0},bandCount:{value:7},grain:{value:.25},fade:{value:1},debugMode:{value:0}},
        fragmentShader:`varying vec2 screen;uniform sampler2D map;uniform vec3 ink;uniform float pigment,contour,grain,fade,washOpacity,quantization,bandCount;uniform int debugMode,channelPreview;
        ${retainedImageSampling}
        void main(){${retainedImageClip}vec4 field=texture2D(map,uv);if(debugMode==1){gl_FragColor=vec4(field.rgb,1.);}else if(debugMode>=5){gl_FragColor=field;}else{float optical=channelPreview==1?field.r:channelPreview==2?field.g:channelPreview==3?field.b:max(0.,field.r+field.b),peak=channelPreview>1?0.:field.a;
            ${watercolorAlphaBody}
            if(channelPreview==0)alpha=1.-(1.-alpha)*exp(-field.g);float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
            gl_FragColor=vec4(ink,clamp(alpha*fade*(1.-grain*.35*n),0.,.98));}
#include <colorspace_fragment>
        }`});
    // Three shader chunks must start on a fresh line.
    composite.fragmentShader=composite.fragmentShader.replace(';#include',';\n#include');
    const overlayMaterial=new THREE.ShaderMaterial({vertexShader:vertex,depthTest:false,depthWrite:false,transparent:true,uniforms:{imageTransform:{value:new THREE.Vector4(1,1,0,0)},map:{value:/** @type {THREE.Texture|null} */(null)}},fragmentShader:`varying vec2 screen;uniform sampler2D map;${retainedImageSampling}
void main(){${retainedImageClip}gl_FragColor=texture2D(map,uv);
#include <colorspace_fragment>
}`});
    const overlayScene=new THREE.Scene(),overlayQuad=new THREE.Mesh(geometry,overlayMaterial);overlayQuad.frustumCulled=false;overlayScene.add(overlayQuad);
    const compositeScene=new THREE.Scene(),compositeQuad=new THREE.Mesh(geometry,composite);compositeQuad.frustumCulled=false;compositeScene.add(compositeQuad);
    const farGeometry=new THREE.InstancedBufferGeometry();farGeometry.setIndex(geometry.index);farGeometry.setAttribute('position',geometry.attributes.position);
    const farMaterial=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,transparent:true,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendEquation:THREE.AddEquation,
        blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneFactor,blendEquationAlpha:THREE.MaxEquation,
        uniforms:{pixels:uniforms.pixels,exposure:uniforms.exposure},
        vertexShader:`attribute vec2 center,extent;attribute vec3 inverse,mass;varying vec2 delta;varying vec3 inv,energy;uniform vec2 pixels;
            void main(){delta=position.xy*extent;inv=inverse;energy=mass;gl_Position=vec4(center+delta/pixels*2.,0.,1.);}`,
        fragmentShader:`varying vec2 delta;varying vec3 inv,energy;uniform float exposure;
            void main(){float q=inv.x*delta.x*delta.x+2.*inv.y*delta.x*delta.y+inv.z*delta.y*delta.y;if(q>9.)discard;
                gl_FragColor=vec4(energy*exposure*exp(-.5*q)/.988891,0.);}`});
    const farScene=new THREE.Scene(),farMesh=new THREE.Mesh(farGeometry,farMaterial);farMesh.frustumCulled=false;farScene.add(farMesh);
    /** @typedef {{target:THREE.WebGLRenderTarget,lod:{unmet:number,regions:number,capped:number,maxError:number},key:string,tables:THREE.DataTexture[],draws:number,pixels:number,resolved:number,far:number,degraded:number,ready:boolean,symbol:SVGSVGElement|null,debug:ReturnType<typeof debugOverlay>|null,overlay:THREE.WebGLRenderTarget|null,rays:ReturnType<typeof createRayDebug>|null,rayStats:ReturnType<ReturnType<typeof createRayDebug>['update']>|null,previewLabel:HTMLDivElement|null,nearest:ReturnType<typeof createVoxelDebug>|null,nearestKey:string,nearestBudget:number,nearestStats:ReturnType<ReturnType<typeof createVoxelDebug>['update']>|null,voxels:ReturnType<typeof createVoxelDebug>|null,voxelPolicy:string,voxelKey:string,voxelStats:ReturnType<ReturnType<typeof createVoxelDebug>['update']>|null,cameraKey:string,projection:ReturnType<typeof captureProjection>|null}} Image */
    /** @type {Map<View,Image>} */const images=new Map();
    /** FIFO completion prevents a stream of page publications from starving the
     * later windows. The active view receives every other available turn. */
    const requests=new Set();let sequence=0;
    let draws=0,recording=false;
    /** @type {{area:string,revision:number,pixels:number,submittedAt:number,submissionMs:number,gpuMs:number|null,completionMs:number|null,resolved:number,far:number,cameraKey:string}[]} */const measurements=[];
    /** @type {{fence:WebGLSync|null,query:WebGLQuery|null,row:typeof measurements[number]}[]} */const inFlight=[];
    const gl=/** @type {WebGL2RenderingContext} */(renderer.getContext()),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    function poll(){if(gl.isContextLost())return false;
        while(inFlight.length){const pending=inFlight[0];if(pending.fence&&gl.clientWaitSync(pending.fence,0,0)===gl.TIMEOUT_EXPIRED)break;
            inFlight.shift();if(pending.fence)gl.deleteSync(pending.fence);pending.row.completionMs=performance.now()-pending.row.submittedAt;
            if(pending.query&&timer){if(gl.getQueryParameter(pending.query,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(timer.GPU_DISJOINT_EXT))pending.row.gpuMs=gl.getQueryParameter(pending.query,gl.QUERY_RESULT)/1e6;gl.deleteQuery(pending.query);}lastTiming={submissionMs:pending.row.submissionMs,gpuMs:pending.row.gpuMs,completionMs:pending.row.completionMs??0};}
        return inFlight.length<settings.maxInFlight;}
    function compile(){compileStarted=true;const epoch=++compileEpoch;prepared=false;
        if(!gl.getExtension('EXT_color_buffer_float')||!gl.getExtension('OES_texture_float_linear')){failure='Floating-point channel accumulation is unavailable.';return;}
        const current=()=>!disposed&&compileEpoch===epoch;
        // Three.js keys programs by output color space. Preparing the field for
        // the screen compiles the wrong variant and stalls again on its first
        // float-target draw. Prepare each pass for its actual destination.
        const target=new THREE.WebGLRenderTarget(1,1,{type:THREE.FloatType,depthBuffer:false,stencilBuffer:false});
        try{withRenderState(renderer,()=>{
            renderer.setRenderTarget(null);const screen=renderer.compileAsync(compositeScene,camera);
            renderer.setRenderTarget(target);
            Promise.all([screen,renderer.compileAsync(scene,camera),renderer.compileAsync(farScene,camera)])
                .then(()=>{if(!current())return;prepared=true;dirty();},error=>{if(!current())return;failure=String(error);changed();});
        });}finally{target.dispose();}}
    function restore(){inFlight.length=0;atlas.reset();for(const image of images.values())image.key='';compile();changed();}
    renderer.domElement.addEventListener('webglcontextrestored',restore);
    /** @param {View} view */
    function cameraKey(view){view.camera.updateMatrixWorld();const p=view.camera.projectionMatrix.elements;return JSON.stringify([view.camera.matrixWorld.elements.map((n,i)=>Math.round(n/(i>=12&&i<=14?frameUnit:1)*1e8)/1e8),[p[0],p[5],p[8],p[9],p[12],p[13]]]);}
    const projection=new THREE.Matrix4(),frustum=new THREE.Frustum();
    /** @param {View} view @param {number} width @param {number} height */
    function bind(view,width,height,virtualPass=false){
        if(!virtualPass)lodSizes.set(view,{width,height});
        const flags=virtualPass?0:settings.debugLayers;
        const snapshot=lodFrozen&&!virtualPass?(lodCameras.get(view)??captureLod(view,width,height)):null;
        const lodView=snapshot?.view??view,lodWidth=snapshot?.width??width,lodHeight=snapshot?.height??height;
        projection.multiplyMatrices(lodView.camera.projectionMatrix,lodView.camera.matrixWorldInverse);frustum.setFromProjectionMatrix(projection);
        const candidates=index.query(bounds=>frustum.planes.slice(0,4).every(plane=>plane.distanceToPoint(new THREE.Vector3(...bounds.min.map((n,i)=>plane.normal.getComponent(i)>0?bounds.max[i]:n)))>=0)).sources;
        // Subpixel sources keep individual conserved moments. Never replace their
        // collective light with a coarse world volume that could miss them entirely.
        const projected=new Map(candidates.map(source=>[source.id,{source,diameter:projectBounds(lodView,transformedBounds(source.bounds,p=>sourcePoint(source,p)),lodWidth,lodHeight)?.diameter??0}]));
        const large=[...projected.values()].filter(e=>e.diameter>=4).length;
        /** @type {import('./spatial.js').Source[]|null} */let shared=null;
        if(worlds.length&&large>=sharedWorldThreshold){shared=[];for(const world of worlds){const members=world.recipe.worldSources?.flatMap(s=>{const entry=projected.get(s.id);return entry?[entry]:[];})??[];
            if(!members.length)continue;
            // A cell containing unresolved sources must not hide their mass in a
            // coarse volume. Keep individual filtered moments for that cell. This
            // conservative mixed-cell fallback can cost more than a pure world cell.
            if(members.some(e=>e.diameter<4))shared.push(...members.map(e=>e.source));else shared.push(world);}}
        const plan=planView(lodView,shared??candidates,cache,{width:lodWidth,height:lodHeight,errorPixels:settings.errorPixels,maxLevel:settings.maxLevel,requestLimit:Math.max(1,Math.floor(settings.densityBlocks*.75/visibleCount))});
        // Residency and LOD use the snapshot, but tile coverage uses the moving observer.
        if(snapshot)for(const entry of plan.resolved)entry.screen=projectBounds(view,transformedBounds(entry.source.bounds,p=>sourcePoint(entry.source,p)),width,height)??{min:[width,height],max:[width,height],diameter:0};
        uniforms.lodCameraFrame.value.copy(lodView.camera.position).sub(view.controls.target).divideScalar(frameUnit);
        uniforms.maxLevel.value=settings.maxLevel??-1;
        uniforms.lodOrthographic.value=lodView.camera instanceof THREE.OrthographicCamera;
        const focus=view.controls.target,values=/** @type {number[]} */([]);
        const columns=Math.ceil(width/16),rows=Math.ceil(height/16),lists=/** @type {number[][]} */(Array.from({length:columns*rows},()=>[]));
        let ready=true,drawable=true;
        for(let i=0;i<plan.resolved.length;i++){
            const entry=plan.resolved[i],source=entry.source;
            values.push(...sourceUniform(source,cache.nodes[entry.root].bounds,entry.root,focus,frameUnit,{camera:lodView.camera,width:lodWidth,height:lodHeight}));
            const lo=entry.screen.min.map(n=>Math.floor(n/16)),hi=entry.screen.max.map(n=>Math.floor(n/16));
            for(let y=Math.max(0,lo[1]);y<=Math.min(rows-1,hi[1]);y++)for(let x=Math.max(0,lo[0]);x<=Math.min(columns-1,hi[0]);x++)lists[x+columns*y].push(i);
            if(!atlas.ready(entry.root)){ready=false;drawable=false;}
        }
        const references=/** @type {number[]} */([]),tiles=/** @type {number[]} */([]);
        for(const list of lists){tiles.push(references.length/4,list.length,0,0);for(const id of list)references.push(id,0,0,0);}
        const sourceTexture=table(values),tileTexture=table(tiles,columns),referenceTexture=table(references);
        uniforms.sources.value=sourceTexture;uniforms.tiles.value=tileTexture;uniforms.references.value=referenceTexture;
        uniforms.sourceSize.value=tableSize(sourceTexture);uniforms.tileSize.value=tableSize(tileTexture);uniforms.referenceSize.value=tableSize(referenceTexture);
        const moments=plan.far.map(entry=>{const result=projectMoments(view,entry.source,cache.recipes.get(entry.source.key)?.moments??null,width,height,frameUnit);if(result){result.mass=channelPreviewValues(entry.source.recipe,result.mass);}return result;}).filter(m=>m!==null);
        for(const entry of plan.far)if(!cache.recipes.get(entry.source.key)?.moments)ready=false;
        for(const [name,size,values] of /** @type {[string,number,number[]][]} */([
            ['center',2,moments.flatMap(m=>m.center)],['extent',2,moments.flatMap(m=>m.extent)],['inverse',3,moments.flatMap(m=>m.inverse)],['mass',3,moments.flatMap(m=>m.mass)]
        ]))farGeometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(values.length?values:Array(size).fill(0)),size));
        farGeometry.instanceCount=moments.length;
        const image=images.get(view);
        if(image){
            image.debug?.remove();image.debug=null;
            if(flags&2)image.debug=debugOverlay(view,plan.resolved,cache.nodes,id=>atlas.ready(id),2,settings.debugSlice,frameUnit);
            else if(flags&1)image.debug=debugOverlay(view,plan.resolved,cache.nodes,id=>atlas.ready(id),1,settings.debugSlice,frameUnit);
            const voxelSettings={width:lodWidth,height:lodHeight,errorPixels:settings.errorPixels,maxLevel:settings.maxLevel,cull:!!snapshot&&settings.debugCull,backfaces:!snapshot||settings.debugBackfaces,opacity:settings.debugOpacity,firstHit:!!snapshot&&settings.debugFirstHit};
            if(flags&4){if(!image.voxels)image.voxels=createVoxelDebug();const key=JSON.stringify([revision,cameraKey(lodView),lodWidth,lodHeight]);if(image.voxelKey!==key){image.voxelStats=image.voxels.update(lodView,plan.resolved,cache.nodes,id=>atlas.ready(id),settings.debugDensity,frameUnit,voxelSettings);image.voxelKey=key;}}
            else if(image.voxels){image.voxels.dispose();image.voxels=null;image.voxelStats=null;image.voxelKey='';}
            if(flags&8){if(!image.nearest||image.nearestBudget!==settings.debugVoxelLimit){image.nearest?.dispose();image.nearest=createVoxelDebug(settings.debugVoxelLimit);image.nearestBudget=settings.debugVoxelLimit;image.nearestKey='';}const key=JSON.stringify([revision,cameraKey(lodView),cameraKey(view),lodWidth,lodHeight]);if(image.nearestKey!==key){image.nearestStats=image.nearest.update(lodView,plan.resolved,cache.nodes,id=>atlas.ready(id),settings.debugDensity,frameUnit,voxelSettings,snapshot?lodView.camera.position:view.camera.position);image.nearestKey=key;}}
            else if(image.nearest){image.nearest.dispose();image.nearest=null;image.nearestStats=null;image.nearestKey='';}
            if(flags&16){image.rays??=createRayDebug();image.rayStats=image.rays.update(lodView,plan.resolved.map(e=>e.source),lodWidth,lodHeight,settings.debugRayCount,settings.steps);}
            else if(image.rays){image.rays.dispose();image.rays=null;image.rayStats=null;}
            if(flags&28){const label=document.createElement('div');label.dataset.galaxyDebugLegend='';label.style.cssText='position:absolute;left:12px;bottom:36px;max-width:80%;padding:6px;background:#101014e8;color:#eee;font:11px sans-serif;pointer-events:none';
                const nearest=image.nearestStats,full=image.voxelStats,rays=image.rayStats;
                label.textContent=`${lodFrozen?'LOD CAMERAS FROZEN; captured views keep rendering. ':''}${full?`Minecraft: ${full.drawn.toLocaleString()} ${full.visibility.firstHit?'candidate cubes; whole-voxel first-hit selection on GPU':'cubes, true selected sizes'}. `:''}${nearest?`Nearest: ${nearest.drawn.toLocaleString()} / ${nearest.eligible.toLocaleString()} ${nearest.visibility.firstHit?'candidate cubes; whole-voxel first-hit selection on GPU':'cubes'}; ${nearest.limited?'farther cells omitted':'all fit'}, no coarsening. `:''}${rays?`Rays: ${rays.rays} representative pixel-centre rays, ${rays.steps} samples per occupied interval. ${rays.markers.toLocaleString()} markers${rays.markerStride>1?`, every ${rays.markerStride}th actual sample`:''}. Blue: camera to support; orange: sampled intervals. `:''}One brick holds 4,096 voxels. Missing fine data uses cached ancestors.`;
                view.element.append(label);const old=image.debug;image.debug={remove(){old?.remove();label.remove();}};
            }
        }
        if(image){image.symbol?.remove();image.symbol=null;
            if(settings.symbols&&!virtualPass){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden';svg.dataset.galaxySymbols='';
                for(const source of candidates){const center=source.bounds.min.map((n,i)=>(n+source.bounds.max[i])/2),variance=source.bounds.max.map((n,i)=>(n-source.bounds.min[i])**2/12);
                    const shape=projectMoments(view,source,{data:new Float32Array(0),mass:[0,0,0],center,covariance:[...variance,0,0,0],peak:0,footprint:0},width,height,frameUnit);if(!shape)continue;
                    const [u,v,w]=shape.inverse,det=u*w-v*v,a=w/det,b=-v/det,c=u/det,root=Math.hypot(a-c,2*b),angle=-Math.atan2(2*b,a-c)*90/Math.PI;
                    const ellipse=document.createElementNS(ns,'ellipse'),x=(shape.center[0]+1)*width/2,y=(1-shape.center[1])*height/2;
                    const major=Math.sqrt(1.5*(a+c+root)),minor=Math.sqrt(Math.max(0,1.5*(a+c-root))),glyph=6*width/Math.max(1,view.element.clientWidth);
                    ellipse.setAttribute('cx',String(x));ellipse.setAttribute('cy',String(y));ellipse.setAttribute('rx',String(glyph));ellipse.setAttribute('ry',String(glyph*Math.max(.2,Math.min(1,minor/Math.max(major,1e-9)))));ellipse.setAttribute('transform',`rotate(${angle} ${x} ${y})`);ellipse.setAttribute('fill','none');ellipse.setAttribute('stroke','#83aeba');ellipse.setAttribute('stroke-width','.8');ellipse.setAttribute('vector-effect','non-scaling-stroke');svg.append(ellipse);
                }view.element.append(svg);image.symbol=svg;}}
        const regions=selectVoxelRegions(lodView,plan.resolved,cache.nodes,id=>atlas.ready(id),voxelSettingsForStats());
        const metrics=new Map(plan.resolved.map(e=>[e.source,createLodMetric(lodView,e.source,lodWidth,lodHeight)]));
        let unmet=0,capped=0,maxError=0;for(const region of regions){const error=metrics.get(region.source)?.(region.page.bounds)??0;maxError=Math.max(maxError,error);if(error>settings.errorPixels){unmet++;if(settings.maxLevel!==null&&region.page.level>=settings.maxLevel)capped++;}}
        function voxelSettingsForStats(){return {width:lodWidth,height:lodHeight,errorPixels:settings.errorPixels,maxLevel:settings.maxLevel};}
        return {lod:{unmet,regions:regions.length,capped,maxError},tables:[sourceTexture,tileTexture,referenceTexture],resolved:plan.resolved.length,far:plan.far.length,degraded:plan.degraded,ready,drawable};
    }
    const reference=createReferenceImages(changed);
    /** @param {View} view @param {number} spanLy */
    function drawReference(view,spanLy){
        view.camera.updateMatrixWorld();const buffer=renderer.getDrawingBufferSize(new THREE.Vector2()),size=galaxyImageSize(settings,buffer.x,buffer.y,visibleCount),p=view.camera.projectionMatrix.elements,orthographic=view.camera instanceof THREE.OrthographicCamera;
        const key=JSON.stringify([sources.map(s=>[s.id,s.key,s.position,s.rotation,s.scale,s.bounds]),size,orthographic,cameraKey(view),view.controls.target.toArray(),frameUnit,settings.steps,settings.exposure,settings.contours>0]);
        const image=reference.request(view,key,{sources:sources.map(s=>({...s,position:/** @type {[number,number,number]} */(s.position.map((n,i)=>(n-view.controls.target.getComponent(i))/frameUnit)),scale:s.scale/frameUnit})),camera:{origin:view.camera.position.clone().sub(view.controls.target).divideScalar(frameUnit).toArray(),basis:new THREE.Matrix3().setFromMatrix4(view.camera.matrixWorld).elements,lens:[1/p[0]/(orthographic?frameUnit:1),1/p[5]/(orthographic?frameUnit:1),p[orthographic?12:8],p[orthographic?13:9]],orthographic},width:size.width,height:size.height,steps:settings.steps,exposure:settings.exposure,contours:settings.contours>0});
        if(image.texture){composite.uniforms.imageTransform.value.fromArray(retainedImageTransform(image.projection,view.camera));composite.uniforms.map.value=image.texture;composite.uniforms.ink.value.set(settings.color);composite.uniforms.washOpacity.value=settings.washOpacity;composite.uniforms.quantization.value=settings.quantization;composite.uniforms.bandCount.value=settings.bandCount;composite.uniforms.debugMode.value=0;composite.uniforms.pigment.value=settings.pigment;composite.uniforms.contour.value=settings.contours;composite.uniforms.grain.value=settings.grain;composite.uniforms.fade.value=settings.fade?THREE.MathUtils.smoothstep(spanLy,400,18000):1;renderer.render(compositeScene,camera);}
        return image.key===key&&!!image.texture;
    }
    return {
        // Status labels must not construct the full cache/voxel diagnostic report
        // on every view frame. Detailed stats remain an explicit inspection API.
        /** @param {'all'|'stellar'|'emission'|'dust'} channel */
        setChannelPreview(channel){const index=['all','stellar','emission','dust'].indexOf(channel);if(index<0)throw Error('Unknown channel preview.');channelPreview=index;composite.uniforms.channelPreview.value=index;changed();},
        status:()=>({failure:settings.renderMode==='reference'?reference.stats().error:failure,error:settings.renderMode==='reference'?'':cache.error(),interpretation:sources.some(s=>channelMode(s.recipe)!=='legacy')?'source-strength-preview':'legacy-pigment'}),
        /** @param {import('./spatial.js').Source[]} next @param {number} unit */
        setSources(next,unit){const old=new Map(sources.map(s=>[s.id,s])),retained=new Set(next.map(s=>s.key));
            for(const key of recipeIds.keys())if(!retained.has(key))recipeIds.delete(key);for(const key of retained)if(!recipeIds.has(key))recipeIds.set(key,++nextRecipeId);
            const previousWorld=new Map(worlds.map(s=>[s.id,s]));worlds=next.length>=sharedWorldThreshold?worldCacheSources(next,unit,key=>/** @type {number} */(recipeIds.get(key))):[];
            for(const world of worlds){retained.add(world.key);const before=previousWorld.get(world.id);if(before&&before.key!==world.key)cache.revise(before.key,world.key,world.recipe,changedWorldRegion(before,world),world.bounds);}
            for(const source of next){const before=old.get(source.id);if(before&&before.key!==source.key){const dirty=changedRegion(before.recipe,source.recipe);
                if(retained.has(before.key))cache.fork(before.key,source.key,source.recipe,dirty,source.bounds);else cache.revise(before.key,source.key,source.recipe,dirty,source.bounds);}}
            sources=next;frameUnit=unit;index=createSourceIndex(sources);cache.retain(retained);atlas.changed();dirty();},
        /** @param {number} count */
        beginFrame(count){visibleCount=Math.max(1,count);cache.beginFrame();if(inFlight.length)poll();if(requests.size)changed();},
        /** @param {Partial<Settings>} patch */
        configure(patch){const next=patchBackendSettings(settings,patch);
            const enablePeaks=settings.contours===0&&next.contours>0;
            const changes=Object.keys(next).filter(key=>next[/** @type {keyof Settings} */(key)]!==settings[/** @type {keyof Settings} */(key)]);
            if(!changes.length)return;
            if(next.densityBlocks!==settings.densityBlocks){
                // Construct replacement storage before releasing the current cache.
                const nextCache=createPageCache({slots:next.densityBlocks,changed:()=>{atlas.changed();dirty();},produced:page=>atlas.produced(page),workerEvent});
                const nextAtlas=createBrickAtlas(nextCache);
                cache.dispose();atlas.dispose();cache=nextCache;atlas=nextAtlas;
                uniforms.atlas.value=atlas.texture;uniforms.nodes.value=atlas.nodes;
                uniforms.atlasSide.value=atlas.side;uniforms.atlasSize.value=atlas.size;
            }
            if(next.renderMode!==settings.renderMode){reference.reset();requests.clear();for(const view of images.keys())cache.removePlan(view);}
            settings=next;
            // Ink-only changes reuse the field. Turning contours on also needs
            // refined peaks; exposure still requires ray integration.
            if(!enablePeaks&&changes.every(key=>['pigment','contours','grain','color','washOpacity','quantization','bandCount'].includes(key)))changed();else dirty();},
        /** Freeze selection cameras, not navigation, authored data or cache generation.
         * @param {boolean} frozen */
        freezeLodCameras(frozen){if(frozen===lodFrozen)return;
            if(frozen){for(const view of images.keys()){const size=lodSizes.get(view);if(size)captureLod(view,size.width,size.height);cache.removePlan(view);}}
            else{for(const snapshot of [...lodCameras.values()])this.removeView(snapshot.view);lodCameras.clear();for(const image of images.values()){image.previewLabel?.remove();image.previewLabel=null;}}
            lodFrozen=frozen;dirty();},
        settings:()=>({...settings}),
        /** Explicit acceptance readback of linear, pre-material signal. Never used
         * by normal input, cache selection or atlas rendering. @param {string} area */
        fieldImageSummary(area){if(settings.renderMode==='reference')return reference.summary(area);const image=[...images].find(([view])=>view.element.closest('[data-area]')?.getAttribute('data-area')===area)?.[1];if(!image)throw Error('No rendered image for area.');
            const pixels=new Float32Array(image.target.width*image.target.height*4),sum=[0,0,0];renderer.readRenderTargetPixels(image.target,0,0,image.target.width,image.target.height,pixels);for(let i=0;i<pixels.length;i+=4)for(let c=0;c<3;c++)sum[c]+=pixels[i+c];return {sum,width:image.target.width,height:image.target.height};},
        /** CPU reconstruction is independent of GPU texture coordinates and fetches.
         * @param {{x:number,y:number,z:number}[]} points */
        referenceDensity(points){if(sources.some(s=>channelMode(s.recipe)!=='legacy'))throw Error('Use referenceChannels for nonlegacy channel units.');return this.referenceChannels(points).map(p=>p.legacy.stellar);},
        /** CPU interpolation of the same resident pages, separated by semantic units.
         * @param {{x:number,y:number,z:number}[]} points */
        referenceChannels(points){return points.map(p=>{const result=emptyChannels();for(const source of worlds.length&&worlds.every(s=>cache.recipes.has(s.key))?worlds:sources){const local=sourcePoint(source,[p.x,p.y,p.z],true);if(local.some((n,i)=>n<source.bounds.min[i]||n>source.bounds.max[i]))continue;const root=cache.recipes.get(source.key)?.root;if(root===undefined)continue;let node=cache.nodes[root],selected=null;
            if(local.some((n,i)=>n<node.bounds.min[i]||n>node.bounds.max[i]))continue;
            for(let visited=0;visited<cache.nodes.length;visited++){if(node.data&&atlas.ready(node.id))selected=node;if(node.children<0)break;const center=node.bounds.min.map((n,i)=>(n+node.bounds.max[i])/2),child=local.reduce((id,n,i)=>id+(n>=center[i]?1<<i:0),0);node=cache.nodes[node.children+child];}
            if(selected?.data){const value=sampleBrick(selected.data,selected.bounds,local),out=result[channelMode(source.recipe)];out.stellar+=value[0];out.emission+=value[1];out.dust+=value[2];}}result.legacy.stellar=Math.min(1,result.legacy.stellar);return result;});},
        /** Explicit diagnostic only: synchronous float readback is excluded from
         * normal rendering. Queries the actual atlas indirection and world clamp.
         * @param {{x:number,y:number,z:number}[]} points */
        probeDensity(points){if(sources.some(s=>channelMode(s.recipe)!=='legacy'))throw Error('Use probeChannels for nonlegacy channel units.');return this.probeChannels(points).map(p=>p.legacy.stellar);},
        /** Raw coefficient diagnostics; never sum incompatible modes in one lane.
         * @param {{x:number,y:number,z:number}[]} points */
        probeChannels(points){if(!points.length)return [];if(points.length>4096)throw Error('Probe capacity is 4096 points.');if(points.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))throw Error('Probe positions must be finite.');
            const focus=new THREE.Vector3(points[0].x,points[0].y,points[0].z),values=[];
            const contributors=worlds.length&&worlds.every(s=>cache.recipes.has(s.key))?worlds:sources;
            for(const source of contributors){const entry=cache.recipes.get(source.key);if(!entry||!atlas.ready(entry.root))throw Error('Wait for current root density before probing.');const domain=cache.nodes[entry.root].bounds;
                values.push(...sourceUniform(source,domain,entry.root,focus,frameUnit));}
            const sourceTexture=table(values),pointTexture=table(points.flatMap(p=>[...new THREE.Vector3(p.x,p.y,p.z).sub(focus).divideScalar(frameUnit).toArray(),0]),points.length);
            const probe=new THREE.ShaderMaterial({vertexShader:vertex,depthTest:false,depthWrite:false,uniforms:{...uniforms,sources:{value:sourceTexture},sourceSize:{value:tableSize(sourceTexture)},probePoints:{value:pointTexture},maxLevel:{value:-1},lodError:{value:0},sourceCount:{value:contributors.length}},fragmentShader:sparseShader.slice(0,sparseShader.indexOf('void main()'))+`uniform sampler2D probePoints;uniform int sourceCount;void main(){vec3 p=texelFetch(probePoints,ivec2(int(gl_FragCoord.x),0),0).xyz;vec3 value=vec3(0.);int mode=int(gl_FragCoord.y);for(int i=0;i<sourceCount;i++)if(int(source(i,5).w)==mode)value+=sampleSource(i,p).rgb;if(mode==0)value.r=clamp(value.r,0.,1.);gl_FragColor=vec4(value,1.);}`});
            const target=new THREE.WebGLRenderTarget(points.length,3,{type:THREE.FloatType,depthBuffer:false}),probeScene=new THREE.Scene(),mesh=new THREE.Mesh(geometry,probe);mesh.frustumCulled=false;probeScene.add(mesh);const result=new Float32Array(points.length*3*4);
            try{withRenderState(renderer,()=>{atlas.flush(renderer);renderer.setRenderTarget(target);renderer.setViewport(0,0,points.length,3);renderer.setScissorTest(false);renderer.render(probeScene,camera);renderer.readRenderTargetPixels(target,0,0,points.length,3,result);});return points.map((p,i)=>{const value=emptyChannels();for(const [m,mode] of modes.entries()){const offset=(m*points.length+i)*4;value[mode]={stellar:result[offset],emission:result[offset+1],dust:result[offset+2]};}return value;});}
            finally{target.dispose();sourceTexture.dispose();pointTexture.dispose();probe.dispose();}},
        /** @param {View} view @param {number} spanLy @param {boolean} [virtualPass] */
        draw(view,spanLy,virtualPass=false){
            if(disposed||gl.isContextLost())return false;
            if(settings.renderMode==='reference')return drawReference(view,spanLy);
            if(!compileStarted)compile();if(!prepared)return false;
            if(!virtualPass)lodSpans.set(view,spanLy);
            if(lodFrozen&&!virtualPass){const snapshot=lodCameras.get(view);if(snapshot)this.draw(snapshot.view,snapshot.spanLy,true);}
            const spec=virtualSpecs.get(view),flags=virtualPass?0:settings.debugLayers;
            const buffer=renderer.getDrawingBufferSize(new THREE.Vector2()),size=galaxyImageSize(settings,buffer.x,buffer.y,visibleCount),width=virtualPass&&spec?spec.width:size.width,height=virtualPass&&spec?spec.height:size.height;
            let image=images.get(view);
            if(!image){image={target:new THREE.WebGLRenderTarget(width,height,{type:THREE.FloatType,depthBuffer:false,stencilBuffer:false}),lod:{unmet:0,regions:0,capped:0,maxError:0},key:'',tables:[],draws:0,pixels:width*height,resolved:0,far:0,degraded:0,ready:false,symbol:null,debug:null,overlay:null,rays:null,rayStats:null,previewLabel:null,nearest:null,nearestKey:'',nearestBudget:0,nearestStats:null,voxels:null,voxelPolicy:'',voxelKey:'',voxelStats:null,cameraKey:'',projection:null};images.set(view,image);}
            view.camera.updateMatrixWorld();const p=view.camera.projectionMatrix.elements;
            const key=JSON.stringify([revision,width,height,(flags&28)?[buffer.x,buffer.y]:null,view.camera.matrixWorld.elements.map((n,i)=>Math.round(n/(i>=12&&i<=14?frameUnit:1)*1e8)/1e8),[p[0],p[5],p[8],p[9],p[12],p[13]]]);
            if(image.key!==key||atlas.stats().queuedUploads>0)requests.add(view);else requests.delete(view);
            const active=[...requests].find(v=>v.element.contains(document.activeElement));
            // Camera changes outrank background refinement. Inspect every camera before
            // the first window consumes the shared GPU turn.
            const moving=[...images].find(([v,i])=>cameraKey(v)!==i.cameraKey)?.[0];if(moving)requests.add(moving);
            const virtualPending=sequence%3===0?[...requests].find(v=>virtualSpecs.has(v)):undefined;
            const selected=virtualPending??moving??(sequence%2===0&&active?active:requests.values().next().value);
            if(requests.has(view)&&selected===view&&poll()){
                const start=performance.now(),uploads=atlas.stats().uploads;atlas.flush(renderer);if(atlas.stats().uploads!==uploads)revision++;
                for(const texture of image.tables)texture.dispose();const bound=bind(view,width,height,virtualPass);Object.assign(image,bound);
                // Keep a complete previous image while a changed root is produced.
                // Its revision remains stale and is reported as such; never replace
                // a complete atlas with holes or an edit-only draft material.
                if(bound.drawable||image.draws===0){
                uniforms.contourPeaks.value=settings.contours>0;uniforms.debugMode.value=flags&1?1:0;uniforms.orthographic.value=view.camera instanceof THREE.OrthographicCamera;uniforms.pixels.value.set(width,height);uniforms.steps.value=settings.steps;uniforms.lodError.value=settings.errorPixels;uniforms.exposure.value=settings.exposure;
                uniforms.basis.value.setFromMatrix4(view.camera.matrixWorld);uniforms.cameraFrame.value.copy(view.camera.position).sub(view.controls.target).divideScalar(frameUnit);
                uniforms.lens.value.set(1/p[0],1/p[5],p[uniforms.orthographic.value?12:8],p[uniforms.orthographic.value?13:9]);if(uniforms.orthographic.value){uniforms.lens.value.x/=frameUnit;uniforms.lens.value.y/=frameUnit;}
                const outputWidth=width,outputHeight=height;image.target.setSize(width,height);
                if(flags&28){image.overlay??=new THREE.WebGLRenderTarget(1,1,{type:THREE.FloatType,depthBuffer:true});image.overlay.setSize(buffer.x,buffer.y);}else if(image.overlay){image.overlay.dispose();image.overlay=null;}
                const query=timer?gl.createQuery():null;if(query&&timer)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
                try{withRenderState(renderer,()=>{renderer.setRenderTarget(/** @type {Image} */(image).target);renderer.setViewport(0,0,outputWidth,outputHeight);renderer.setScissorTest(false);renderer.setClearColor(0,0);renderer.clear();renderer.autoClear=false;
                    // Empty tiles are never rasterized by the ray marcher.
                    const tiles=/** @type {Float32Array} */(bound.tables[1].image.data),columns=bound.tables[1].image.width;
                    let minX=columns,minY=Math.ceil(height/16),maxX=-1,maxY=-1;
                    for(let i=0;i<tiles.length/4;i++)if(tiles[i*4+1]>0){const x=i%columns,y=Math.floor(i/columns);minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
                    if(maxX>=minX){renderer.setScissorTest(true);renderer.setScissor(minX*16,minY*16,Math.min(width,(maxX+1)*16)-minX*16,Math.min(height,(maxY+1)*16)-minY*16);renderer.render(scene,camera);}
                    renderer.setScissorTest(false);if(!(flags&1)&&farGeometry.instanceCount)renderer.render(farScene,camera);
                    if(image?.overlay){renderer.setRenderTarget(image.overlay);renderer.setViewport(0,0,buffer.x,buffer.y);renderer.setClearColor(0,0);renderer.clear();image.voxels?.draw(renderer,view);image.nearest?.draw(renderer,view);image.rays?.draw(renderer,view);}
                });}finally{if(query&&timer)gl.endQuery(timer.TIME_ELAPSED_EXT);}
                const row={cameraKey:cameraKey(view),area:view.element.closest('[data-area]')?.getAttribute('data-area')??'',revision,pixels:outputWidth*outputHeight,submittedAt:start,submissionMs:performance.now()-start,gpuMs:/** @type {number|null} */(null),completionMs:/** @type {number|null} */(null),resolved:bound.resolved,far:bound.far};
                if(recording){measurements.push(row);if(measurements.length>2048)measurements.shift();}inFlight.push({query,row,fence:gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)});gl.flush();
                image.projection=captureProjection(view.camera);image.key=key;image.cameraKey=cameraKey(view);image.draws++;image.pixels=outputWidth*outputHeight;draws++;requests.delete(view);sequence++;
                }else{requests.delete(view);sequence++;changed();}
                if(!bound.ready||atlas.stats().queuedUploads)changed();
            }
            if(!virtualPass){
                const transform=retainedImageTransform(image.projection,view.camera);
                composite.uniforms.imageTransform.value.fromArray(transform);overlayMaterial.uniforms.imageTransform.value.fromArray(transform);
                composite.uniforms.ink.value.set(settings.color);composite.uniforms.washOpacity.value=settings.washOpacity;composite.uniforms.quantization.value=settings.quantization;composite.uniforms.bandCount.value=settings.bandCount;composite.uniforms.debugMode.value=flags&1?1:0;composite.uniforms.map.value=image.target.texture;composite.uniforms.pigment.value=settings.pigment;composite.uniforms.contour.value=settings.contours;composite.uniforms.grain.value=settings.grain;composite.uniforms.fade.value=settings.fade?THREE.MathUtils.smoothstep(spanLy,400,18000):1;renderer.render(compositeScene,camera);
                if(image.overlay){overlayMaterial.uniforms.map.value=image.overlay.texture;renderer.render(overlayScene,camera);}
                const frozen=lodFrozen?lodCameras.get(view):null,frozenImage=frozen?images.get(frozen.view):null;
                if(frozenImage?.draws){const factor=Math.min(240/frozenImage.target.width,160/frozenImage.target.height,.4*buffer.x/frozenImage.target.width),w=Math.max(1,Math.floor(frozenImage.target.width*factor)),h=Math.max(1,Math.floor(frozenImage.target.height*factor));
                    withRenderState(renderer,()=>{renderer.setViewport(buffer.x-w-10,10,w,h);renderer.setScissor(buffer.x-w-10,10,w,h);renderer.setScissorTest(true);renderer.setClearColor(0x17191a,1);renderer.clear();composite.uniforms.debugMode.value=0;composite.uniforms.imageTransform.value.set(1,1,0,0);composite.uniforms.map.value=frozenImage.target.texture;composite.uniforms.fade.value=settings.fade?THREE.MathUtils.smoothstep(frozen?.spanLy??0,400,18000):1;renderer.render(compositeScene,camera);});
                    if(!image.previewLabel){image.previewLabel=document.createElement('div');image.previewLabel.dataset.galaxyFrozenPreview='';image.previewLabel.style.cssText='position:absolute;right:10px;color:white;background:#111b;font:11px sans-serif;pointer-events:none';view.element.append(image.previewLabel);}image.previewLabel.style.bottom=(h+12)+'px';image.previewLabel.textContent=`Frozen density render (live) | ${frozenImage.target.width} x ${frozenImage.target.height}`;
                }
            }
            return image.key===key&&image.ready;
        },
        /** @param {View} view */
        removeView(view){reference.removeView(view);const image=images.get(view);if(image){image.target.dispose();for(const texture of image.tables)texture.dispose();image.symbol?.remove();image.debug?.remove();image.voxels?.dispose();image.nearest?.dispose();image.rays?.dispose();image.overlay?.dispose();image.previewLabel?.remove();}images.delete(view);requests.delete(view);cache.removePlan(view);const snapshot=lodCameras.get(view);if(snapshot){this.removeView(snapshot.view);cache.removePlan(snapshot.view);}virtualSpecs.delete(view);lodCameras.delete(view);lodSizes.delete(view);},
        startTrace(){recording=true;measurements.length=0;},stopTrace(){recording=false;poll();return measurements.map(m=>({...m}));},
        stats:()=>({backend:settings.renderMode,reference:reference.stats(),interpretation:sources.some(s=>channelMode(s.recipe)!=='legacy')?'source-strength-preview':'legacy-pigment',channelModes:[...new Set(sources.map(s=>channelMode(s.recipe)))],timing:{...lastTiming},lodFrozen,lodCameras:[...lodCameras.values()].map(s=>({position:s.view.camera.position.toArray(),target:s.view.controls.target.toArray(),orthographic:s.view.camera instanceof THREE.OrthographicCamera,width:s.width,height:s.height})),inFlightFrames:inFlight.length,revision,sources:sources.length,worldGroups:worlds.length,frozenRenders:[...lodCameras.values()].map(s=>({position:s.view.camera.position.toArray(),rotation:s.view.camera.quaternion.toArray(),projection:s.view.camera.projectionMatrix.elements.slice(),zoom:s.view.camera.zoom,width:s.width,height:s.height,draws:images.get(s.view)?.draws??0,current:images.get(s.view)?.key.startsWith('['+revision+',')??false})),prepared,failure,cache:{...cache.stats(),requestsPerView:Math.max(1,Math.floor(settings.densityBlocks*.75/visibleCount))},atlas:atlas.stats(),pigment:{prepared,failure,draws,images:[...images.keys()].filter(v=>!virtualSpecs.has(v)).length,pixels:[...images].filter(([v])=>!virtualSpecs.has(v)).map(([,i])=>i).map(i=>i.pixels),bytes:[...images.values()].reduce((n,i)=>n+i.pixels*(i.target.depthBuffer?20:16)+(i.overlay?i.overlay.width*i.overlay.height*20:0)+(i.voxelStats?.visibilityBytes??0)+(i.nearestStats?.visibilityBytes??0),0),views:[...images].filter(([v])=>!virtualSpecs.has(v)).map(([v,i])=>({area:v.element.closest('[data-area]')?.getAttribute('data-area')??'',width:i.target.width,height:i.target.height,lod:i.lod,resolved:i.resolved,far:i.far,degraded:i.degraded,ready:i.ready,voxelDebug:i.nearestStats??i.voxelStats,fullVoxels:i.voxelStats,nearestVoxels:i.nearestStats,rays:i.rayStats,overlay:!!i.overlay,current:i.key.startsWith('['+revision+',')}))},settings:{...settings}}),
        get cache(){return cache;},
        dispose(){disposed=true;reference.reset();compileEpoch++;renderer.domElement.removeEventListener('webglcontextrestored',restore);for(const frame of inFlight){if(frame.fence)gl.deleteSync(frame.fence);if(frame.query)gl.deleteQuery(frame.query);}inFlight.length=0;
            cache.dispose();atlas.dispose();placeholder.dispose();for(const view of [...images.keys()])this.removeView(view);material.dispose();composite.dispose();overlayMaterial.dispose();farMaterial.dispose();farGeometry.dispose();geometry.dispose();}
    };
}
