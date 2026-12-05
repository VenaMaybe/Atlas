import * as THREE from 'three';
import {sparseShader} from '../libraries/galaxy/sparseShader.js';
import {brickSize,brickBorder,brickInterior} from '../libraries/galaxy/producer.js';
import {sourceUniform} from '../libraries/galaxy/sourceUniform.js';
import {cameraRay,rayIntervals} from '../libraries/galaxy/rayDebug.js';

const vertex='varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}';
function table(values,width=1,height=1){const t=new THREE.DataTexture(new Float32Array(values),width,height,THREE.RGBAFormat,THREE.FloatType);t.needsUpdate=true;return t;}

// A known quadratic must reconstruct to a quadratic plus its constant B-spline
// filter bias, even at voxel centers and across a brick face next to other slots.
export function checkCubicBricks(renderer){
 const side=2,size=side*brickSize,data=new Float32Array(size**3*4);
 for(let slot=0;slot<2;slot++)for(let z=0;z<brickSize;z++)for(let y=0;y<brickSize;y++)for(let x=0;x<brickSize;x++){
  const p=[slot-1+(x-brickBorder+.5)/brickInterior,-1+(y-brickBorder+.5)/brickInterior*2,-1+(z-brickBorder+.5)/brickInterior*2];
  const i=(slot*brickSize+x+size*(y+size*z))*4;data[i]=1-.1*p[0]**2-.05*p[1]**2-.07*p[2]**2;
 }
 const atlas=new THREE.Data3DTexture(data,size,size,size);atlas.format=THREE.RGBAFormat;atlas.type=THREE.FloatType;atlas.minFilter=atlas.magFilter=THREE.LinearFilter;atlas.needsUpdate=true;
 const material=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:sparseShader.slice(0,sparseShader.indexOf('void main()'))+`void main(){float x=screen.x*.9;int slot=x<0.?0:1;vec3 lo=vec3(float(slot)-1.,-1.,-1.),hi=lo+vec3(1.,2.,2.);smoothPeak=true;gl_FragColor=sampleSlot(slot,lo,hi,vec3(x,.17,.23));}`,uniforms:{atlas:{value:atlas},atlasSide:{value:side},atlasSize:{value:size}},depthTest:false,depthWrite:false});
 const n=256,target=new THREE.WebGLRenderTarget(n,1,{type:THREE.FloatType,depthBuffer:false}),geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene();scene.add(new THREE.Mesh(geometry,material));const values=new Float32Array(n*4);
 try{renderer.setRenderTarget(target);renderer.setViewport(0,0,n,1);renderer.render(scene,new THREE.Camera());renderer.readRenderTargetPixels(target,0,0,n,1,values);let error=0;
  const bias=(.1+.05*4+.07*4)/(3*brickInterior**2);
  for(let i=0;i<n;i++){const x=((i+.5)/n*2-1)*.9,expected=1-.1*x*x-.05*.17**2-.07*.23**2-bias;error=Math.max(error,Math.abs(values[i*4]-expected));}return {error};
 }finally{target.dispose();geometry.dispose();material.dispose();atlas.dispose();}
}

// Exercise the production ray marcher with an analytic field to separate ray
// peak errors from density-cache errors. The exact Gaussian ray maximum is known.
export function checkRayPeaks(renderer){
 const width=80,height=100,geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene(),bounds={min:[-1,-3,-1],max:[1,3,1]},source={position:[0,0,0],rotation:[0,0,0],scale:1,bounds,recipe:{}},metadata=new Float32Array(256*256*4).fill(-1);metadata.set([0,-1,0,0]);
 const nodes=table(metadata,256,256),sources=table(sourceUniform(source,bounds,0,new THREE.Vector3(),1),9),tiles=table(Array.from({length:Math.ceil(width/16)*Math.ceil(height/16)},()=>[0,1,0,0]).flat(),Math.ceil(width/16),Math.ceil(height/16)),references=table([0,0,0,0]);
 const uniforms={nodes:{value:nodes},sources:{value:sources},tiles:{value:tiles},references:{value:references},sourceSize:{value:new THREE.Vector2(9,1)},referenceSize:{value:new THREE.Vector2(1,1)},exposure:{value:1},lodError:{value:1},basis:{value:new THREE.Matrix3()},cameraFrame:{value:new THREE.Vector3()},lens:{value:new THREE.Vector4()},orthographic:{value:false},steps:{value:32},maxLevel:{value:-1},debugMode:{value:0},contourPeaks:{value:false}};
 const shader=sparseShader.replace('vec4 sampleSource(', 'vec4 cachedSource(').replace('// Contours use',`vec4 sampleSource(int id,vec3 p){vec3 q=p/vec3(.06,.6,.12);return vec4(.82*exp(-.5*dot(q,q)),0.,0.,0.);}\n// Contours use`);
 const material=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:shader,uniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending});scene.add(new THREE.Mesh(geometry,material));
 const target=new THREE.WebGLRenderTarget(width,height,{type:THREE.FloatType,depthBuffer:false}),rows=[];
 try{for(const orthographic of [false,true])for(const y of [3,-3]){
  const camera=orthographic?new THREE.OrthographicCamera(-1.2,1.2,1.5,-1.5,.001,100):new THREE.PerspectiveCamera(45,width/height,.001,100);camera.position.set(2,y,3);camera.lookAt(0,0,0);camera.updateMatrixWorld();const view={camera,controls:{target:new THREE.Vector3()},element:document.body},p=camera.projectionMatrix.elements;
  uniforms.basis.value.setFromMatrix4(camera.matrixWorld);uniforms.cameraFrame.value.copy(camera.position);uniforms.lens.value.set(1/p[0],1/p[5],p[orthographic?12:8],p[orthographic?13:9]);uniforms.orthographic.value=orthographic;
  const images=[];for(const refined of [false,true]){uniforms.contourPeaks.value=refined;renderer.setRenderTarget(target);renderer.setViewport(0,0,width,height);renderer.render(scene,new THREE.Camera());const values=new Float32Array(width*height*4);renderer.readRenderTargetPixels(target,0,0,width,height,values);images.push(values);}
  let raw=0,fixed=0,rgbError=0,n=0,worst=0;
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){const ray=cameraRay(view,i,j,width,height),interval=rayIntervals(ray,[source],orthographic)[0],index=(i+width*j)*4;
   for(let c=0;c<3;c++)rgbError=Math.max(rgbError,Math.abs(images[0][index+c]-images[1][index+c]));if(!interval)continue;
   const sigma=[.06,.6,.12],o=ray.origin.toArray().map((v,k)=>v/sigma[k]),d=ray.direction.toArray().map((v,k)=>v/sigma[k]),t=Math.max(interval.a,Math.min(interval.b,-o.reduce((s,v,k)=>s+v*d[k],0)/d.reduce((s,v)=>s+v*v,0))),expected=.82*Math.exp(-.5*o.reduce((s,v,k)=>s+(v+t*d[k])**2,0));
   if(expected<.08)continue;raw+=(images[0][index+3]-expected)**2;const error=Math.abs(images[1][index+3]-expected);fixed+=error**2;worst=Math.max(worst,error);n++;
  }rows.push({orthographic,y,n,raw:Math.sqrt(raw/n),fixed:Math.sqrt(fixed/n),worst,rgbError});
 }return rows;}finally{for(const t of [nodes,sources,tiles,references])t.dispose();geometry.dispose();material.dispose();target.dispose();}
}
