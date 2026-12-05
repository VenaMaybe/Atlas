import {brickSize,brickOffset} from '../libraries/galaxy/producer.js';
import * as THREE from 'three';
import {sparseShader} from '../libraries/galaxy/sparseShader.js';
import {sourceUniform} from '../libraries/galaxy/sourceUniform.js';
import {lodColor} from '../libraries/galaxy/debug.js';
import {withRenderState} from '../libraries/galaxy/renderState.js';
export function checkRayCounts(renderer){
 const data=new Float32Array(brickSize**3*4);for(let i=0;i<data.length;i+=4)data[i]=.5;
 const atlas=new THREE.Data3DTexture(data,brickSize,brickSize,brickSize);atlas.type=THREE.FloatType;atlas.format=THREE.RGBAFormat;atlas.minFilter=atlas.magFilter=THREE.LinearFilter;atlas.needsUpdate=true;
 function table(data,width=1,height=1){const t=new THREE.DataTexture(new Float32Array(data),width,height,THREE.RGBAFormat,THREE.FloatType);t.needsUpdate=true;return t;}
 const metadata=new Float32Array(256*256*4).fill(-1);metadata.set([0,-1,0,.5]);const bounds={min:[-1,-1,-1],max:[1,1,1]},source={position:[0,0,0],rotation:[0,0,0],scale:1,bounds};
 const nodes=table(metadata,256,256),sources=table(sourceUniform(source,bounds,0,new THREE.Vector3(),1),9),tiles=table([0,1,0,0]),references=table([0,0,0,0]);
 const uniforms={atlas:{value:atlas},nodes:{value:nodes},sources:{value:sources},tiles:{value:tiles},references:{value:references},sourceSize:{value:new THREE.Vector2(9,1)},tileSize:{value:new THREE.Vector2(1,1)},referenceSize:{value:new THREE.Vector2(1,1)},pixels:{value:new THREE.Vector2(1,1)},atlasSide:{value:1},atlasSize:{value:brickSize},exposure:{value:1},lodError:{value:1},basis:{value:new THREE.Matrix3()},cameraFrame:{value:new THREE.Vector3(0,0,2)},lodCameraFrame:{value:new THREE.Vector3(0,0,2)},lodOrthographic:{value:false},lens:{value:new THREE.Vector4(1,1,0,0)},orthographic:{value:false},steps:{value:1},maxLevel:{value:-1},debugMode:{value:0},debugPalette:{value:Array.from({length:21},(_,i)=>lodColor(i))}};
 const geometry=new THREE.PlaneGeometry(2,2),material=new THREE.ShaderMaterial({uniforms,vertexShader:'varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:sparseShader,depthTest:false,depthWrite:false,blending:THREE.NoBlending}),scene=new THREE.Scene(),mesh=new THREE.Mesh(geometry,material),camera=new THREE.Camera(),target=new THREE.WebGLRenderTarget(1,1,{type:THREE.FloatType,depthBuffer:false});mesh.frustumCulled=false;scene.add(mesh);const rows=[];
 try{withRenderState(renderer,()=>{renderer.setRenderTarget(target);renderer.setViewport(0,0,1,1);renderer.setScissorTest(false);for(const steps of [1,7,33,177,257,513]){uniforms.steps.value=steps;renderer.render(scene,camera);const pixels=new Float32Array(4);renderer.readRenderTargetPixels(target,0,0,1,1,pixels);rows.push({steps,error:Math.abs(pixels[0]-1)});}});return rows;}finally{for(const t of [atlas,nodes,sources,tiles,references])t.dispose();geometry.dispose();material.dispose();target.dispose();}
}


export async function checkVoxelVisibility(renderer){
 const {createVoxelDebug}=await import('../libraries/galaxy/voxelDebug.js');
 const bounds={min:[-1,-1,-1],max:[1,1,1]},data=new Float32Array(brickSize**3*4);
 for(const [z,density] of [[4,.2],[12,1]])data[brickOffset(8,8,z)]=density;
 const source={id:'visibility',key:'visibility',position:[0,0,0],rotation:[0,0,0],scale:1,bounds,recipe:{}},nodes=[{id:0,key:'visibility',bounds,children:-1,level:0,data:{data}}];
 const camera=new THREE.OrthographicCamera(-.3,.3,.3,-.3,.01,100);camera.position.set(.0625,.0625,5);camera.lookAt(.0625,.0625,0);camera.updateMatrixWorld();const captured={camera,controls:{target:new THREE.Vector3()},element:document.body};
 const observerCamera=camera.clone();observerCamera.position.z=-5;observerCamera.lookAt(.0625,.0625,0);observerCamera.updateMatrixWorld();const observer={camera:observerCamera,controls:{target:new THREE.Vector3()},element:document.body};
 const debug=createVoxelDebug(),target=new THREE.WebGLRenderTarget(128,128,{type:THREE.FloatType,depthBuffer:true}),base={width:128,height:128,errorPixels:16,cull:true,backfaces:true,opacity:1,firstHit:false};
 let lastPixels;
 function draw(options,view=observer){debug.update(captured,[{source,root:0}],nodes,()=>true,.05,50000,options);return withRenderStateValue(()=>{renderer.setRenderTarget(target);renderer.setViewport(0,0,128,128);renderer.setScissorTest(false);renderer.setClearColor(0,0);renderer.clear();renderer.autoClear=false;debug.draw(renderer,view);const pixels=new Float32Array(128*128*4);lastPixels=pixels;renderer.readRenderTargetPixels(target,0,0,128,128,pixels);let sum=0,covered=0;for(let i=0;i<pixels.length;i+=4){sum+=pixels[i]+pixels[i+1]+pixels[i+2];if(pixels[i+3]>.01)covered++;}return {sum,covered,center:Array.from(pixels.slice((64*128+64)*4,(64*128+64)*4+4))};});}
 function withRenderStateValue(action){let value;withRenderState(renderer,()=>{value=action();});return value;}
 try{const full=draw(base),first=draw({...base,firstHit:true}),translucent=draw({...base,firstHit:true,opacity:.25}),single=draw({...base,firstHit:true,backfaces:false}),captureSingle=draw({...base,firstHit:true,backfaces:false},captured);const angledCamera=observerCamera.clone();angledCamera.position.set(3,2,-4);angledCamera.lookAt(.0625,.0625,.5625);angledCamera.updateMatrixWorld();const angled={camera:angledCamera,controls:{target:new THREE.Vector3()},element:document.body};
 const whole=draw({...base,firstHit:true},angled),selectedPixels=lastPixels.slice();
 data[brickOffset(8,8,4)]=0;nodes[0].data={data:data.slice()};
 const reference=draw(base,angled);let wholeError=0;for(let i=0;i<lastPixels.length;i++)wholeError=Math.max(wholeError,Math.abs(lastPixels[i]-selectedPixels[i]));
 return {full,first,translucent,single,captureSingle,whole,reference,wholeError};}finally{debug.dispose();target.dispose();}
}
