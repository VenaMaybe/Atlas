// @ts-check
import * as THREE from 'three';
import { withRenderState } from './renderState.js';
/** Conservative oriented-cell test against the captured screen cone. Atlas depth
 * coverage is unbounded: near/far clip planes are deliberately excluded.
 * @param {import('./planner.js').View} view @param {import('./spatial.js').Source} source */
export function voxelScreenTest(view,source){
    view.camera.updateMatrixWorld();const transform=new THREE.Matrix4().compose(new THREE.Vector3(...source.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...source.rotation)),new THREE.Vector3().setScalar(source.scale));
    const matrix=new THREE.Matrix4().multiplyMatrices(view.camera.projectionMatrix,view.camera.matrixWorldInverse).multiply(transform),frustum=new THREE.Frustum().setFromProjectionMatrix(matrix),planes=frustum.planes.slice(0,4);
    if(view.camera instanceof THREE.PerspectiveCamera){const m=new THREE.Matrix4().multiplyMatrices(view.camera.matrixWorldInverse,transform).elements;planes.push(new THREE.Plane(new THREE.Vector3(-m[2],-m[6],-m[10]),-m[14]).normalize());}
    /** @param {number[]} lo @param {number[]} hi */
    return (lo,hi)=>planes.every(p=>p.constant+p.normal.x*(p.normal.x>=0?hi[0]:lo[0])+p.normal.y*(p.normal.y>=0?hi[1]:lo[1])+p.normal.z*(p.normal.z>=0?hi[2]:lo[2])>=0);
}
/** Whole-voxel visibility: rasterize captured first-hit IDs, scatter their union
 * into a GPU mask, then keep or reject each complete instance. No readback.
 * @param {THREE.MeshBasicMaterial} material */
export function createVoxelVisibility(material){
    const uniforms={voxelCapture:{value:new THREE.Matrix4()},voxelEye:{value:new THREE.Vector3()},voxelDirection:{value:new THREE.Vector3()},voxelOrtho:{value:false},voxelBackfaces:{value:true},voxelFirstHit:{value:false},voxelIdPass:{value:false},voxelMask:{value:/** @type {THREE.Texture|null} */(null)},voxelMaskWidth:{value:1},voxelRange:{value:new THREE.Vector2()}};
    const previous=material.onBeforeCompile;
    material.onBeforeCompile=(shader,renderer)=>{previous.call(material,shader,renderer);Object.assign(shader.uniforms,uniforms);
        shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
varying vec3 voxelWorld;varying vec3 voxelNormal;flat varying vec2 voxelId;
uniform bool voxelFirstHit,voxelIdPass;uniform sampler2D voxelMask;uniform int voxelMaskWidth;
`).replace('#include <begin_vertex>',`#include <begin_vertex>
vec4 voxelPosition=instanceMatrix*vec4(position,1.);voxelWorld=(modelMatrix*voxelPosition).xyz;voxelNormal=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
voxelId=vec2(float(gl_InstanceID%65536),float(gl_InstanceID/65536));
`).replace('#include <project_vertex>',`#include <project_vertex>
if(voxelFirstHit&&!voxelIdPass&&texelFetch(voxelMask,ivec2(gl_InstanceID%voxelMaskWidth,gl_InstanceID/voxelMaskWidth),0).r<.5)gl_Position=vec4(2.,2.,2.,1.);
`);
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 voxelWorld;varying vec3 voxelNormal;flat varying vec2 voxelId;
uniform mat4 voxelCapture;uniform vec3 voxelEye,voxelDirection;uniform bool voxelOrtho,voxelBackfaces,voxelIdPass;uniform vec2 voxelRange;
`).replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
gl_FragDepth=gl_FragCoord.z;
if(!voxelBackfaces&&dot(voxelNormal,voxelOrtho?-voxelDirection:voxelEye-voxelWorld)<=0.)discard;
if(voxelIdPass){float distance=-(voxelCapture*vec4(voxelWorld,1.)).z;gl_FragDepth=clamp((distance-voxelRange.x)/(voxelRange.y-voxelRange.x),0.,1.);gl_FragColor=vec4(voxelId,0.,1.);return;}
`);
    };
    material.customProgramCacheKey=()=> 'frozen-whole-voxel-visibility-v2';material.forceSinglePass=true;material.transparent=true;
    const scatterUniforms={hits:{value:/** @type {THREE.Texture|null} */(null)},hitSize:{value:new THREE.Vector2()},maskSize:{value:new THREE.Vector2()}};
    const scatterGeometry=new THREE.InstancedBufferGeometry();scatterGeometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));
    const scatterMaterial=new THREE.ShaderMaterial({uniforms:scatterUniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending,
        vertexShader:`uniform sampler2D hits;uniform vec2 hitSize,maskSize;
void main(){int pixel=gl_InstanceID;vec4 hit=texelFetch(hits,ivec2(pixel%int(hitSize.x),pixel/int(hitSize.x)),0);int id=int(hit.x)+65536*int(hit.y);vec2 cell=vec2(float(id%int(maskSize.x)),float(id/int(maskSize.x)));gl_Position=hit.a>.5?vec4((cell+.5)/maskSize*2.-1.,0.,1.):vec4(2.,2.,2.,1.);gl_PointSize=1.;}`,
        fragmentShader:'void main(){gl_FragColor=vec4(1.);}'});
    const scatterScene=new THREE.Scene(),scatter=new THREE.Points(scatterGeometry,scatterMaterial),scatterCamera=new THREE.Camera();scatter.frustumCulled=false;scatterScene.add(scatter);
    /** @type {THREE.WebGLRenderTarget|null} */let target=null;
    /** @type {THREE.WebGLRenderTarget|null} */let mask=null;let selectionKey='',builds=0;
    /** @type {THREE.WebGLRenderer|null} */let rendererHost=null;const restored=()=>{selectionKey='';};
    /** @param {THREE.WebGLRenderer} renderer @param {THREE.Scene} scene @param {import('./planner.js').View} captured @param {THREE.Vector3} origin @param {THREE.Sphere} bounds @param {{width:number,height:number,backfaces:boolean,opacity:number,firstHit:boolean}} options @param {string} key @param {number} count */
    function prepare(renderer,scene,captured,origin,bounds,options,key,count){
        if(rendererHost!==renderer){rendererHost?.domElement.removeEventListener('webglcontextrestored',restored);rendererHost=renderer;renderer.domElement.addEventListener('webglcontextrestored',restored);}
        material.opacity=options.opacity;material.depthWrite=options.opacity>=1;uniforms.voxelBackfaces.value=options.backfaces;
        if(!options.firstHit){release();return;}
        const camera=captured.camera.clone();camera.position.sub(origin);camera.updateMatrixWorld();const extent=Math.max(1,camera.position.distanceTo(bounds.center)+bounds.radius*1.1);camera.near=camera instanceof THREE.OrthographicCamera?-extent:Math.max(1e-12,extent*1e-9);camera.far=extent;camera.updateProjectionMatrix();
        uniforms.voxelRange.value.set(camera instanceof THREE.OrthographicCamera?-extent:0,extent);
        const maskWidth=Math.max(1,Math.min(count,2048,renderer.capabilities.maxTextureSize)),maskHeight=Math.max(1,Math.ceil(count/maskWidth));
        if(maskHeight>renderer.capabilities.maxTextureSize)throw Error('Voxel visibility mask exceeds GPU texture capacity.');
        if(!target){target=new THREE.WebGLRenderTarget(options.width,options.height,{type:THREE.FloatType,depthBuffer:true,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});selectionKey='';}
        if(!mask){mask=new THREE.WebGLRenderTarget(maskWidth,maskHeight,{depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});selectionKey='';}
        if(target.width!==options.width||target.height!==options.height){target.setSize(options.width,options.height);selectionKey='';}
        if(mask.width!==maskWidth||mask.height!==maskHeight){mask.setSize(maskWidth,maskHeight);selectionKey='';}
        if(selectionKey!==key){const oldPosition=scene.position.clone(),blending=material.blending,depthWrite=material.depthWrite;uniforms.voxelFirstHit.value=false;uniforms.voxelMask.value=null;uniforms.voxelIdPass.value=true;scatterUniforms.hits.value=null;material.blending=THREE.NoBlending;material.depthWrite=true;scene.position.set(0,0,0);setCamera(camera);
            try{withRenderState(renderer,()=>{renderer.setRenderTarget(target);renderer.setViewport(0,0,options.width,options.height);renderer.setScissorTest(false);renderer.setClearColor(0,0);renderer.clear();renderer.autoClear=false;renderer.render(scene,camera);
                uniforms.voxelIdPass.value=false;scatterUniforms.hits.value=/** @type {THREE.WebGLRenderTarget} */(target).texture;scatterUniforms.hitSize.value.set(options.width,options.height);scatterUniforms.maskSize.value.set(maskWidth,maskHeight);scatterGeometry.instanceCount=options.width*options.height;
                renderer.setRenderTarget(mask);renderer.setViewport(0,0,maskWidth,maskHeight);renderer.setClearColor(0,0);renderer.clear();renderer.render(scatterScene,scatterCamera);
            });selectionKey=key;builds++;}
            finally{scene.position.copy(oldPosition);material.blending=blending;material.depthWrite=depthWrite;uniforms.voxelIdPass.value=false;}}
        uniforms.voxelMask.value=mask.texture;uniforms.voxelMaskWidth.value=maskWidth;uniforms.voxelFirstHit.value=true;
    }
    function release(){target?.dispose();mask?.dispose();target=mask=null;selectionKey='';uniforms.voxelMask.value=null;scatterUniforms.hits.value=null;uniforms.voxelFirstHit.value=false;}
    /** @param {THREE.PerspectiveCamera|THREE.OrthographicCamera} camera */
    function setCamera(camera){uniforms.voxelCapture.value.copy(camera.matrixWorldInverse);uniforms.voxelEye.value.copy(camera.position);camera.getWorldDirection(uniforms.voxelDirection.value);uniforms.voxelOrtho.value=camera instanceof THREE.OrthographicCamera;}
    return {prepare,setCamera,builds:()=>builds,dispose(){rendererHost?.domElement.removeEventListener('webglcontextrestored',restored);release();scatterGeometry.dispose();scatterMaterial.dispose();},bytes:()=>(target?target.width*target.height*20:0)+(mask?mask.width*mask.height*4:0)};
}
