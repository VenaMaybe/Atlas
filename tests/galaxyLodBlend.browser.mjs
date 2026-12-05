import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const b=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await b.call('Page.navigate',{url:b.origin+'/libraries/interaction/demo/'});await wait(500);
 const result=await b.evaluate(`(async()=>{
  const THREE=await import('three'),{sparseShader}=await import('/libraries/galaxy/sparseShader.js');
  const {brickSize}=await import('/libraries/galaxy/producer.js');const n=128,renderer=new THREE.WebGLRenderer(),size=brickSize*3,voxels=new Float32Array(size**3*4),nodesData=new Float32Array(256*256*4);nodesData.fill(-1);
  for(let slot=0;slot<9;slot++){const bx=slot%3*brickSize,by=Math.floor(slot/3)%3*brickSize,bz=Math.floor(slot/9)*brickSize;for(let z=0;z<brickSize;z++)for(let y=0;y<brickSize;y++)for(let x=0;x<brickSize;x++){const i=((bx+x)+size*((by+y)+size*(bz+z)))*4;voxels.fill(slot===0?.25:.75,i,i+4);}nodesData.set([slot,slot===0?1:-1,slot===0?0:1,1],slot*4);}
  const atlas=new THREE.Data3DTexture(voxels,size,size,size);atlas.format=THREE.RGBAFormat;atlas.type=THREE.FloatType;atlas.minFilter=atlas.magFilter=THREE.LinearFilter;atlas.needsUpdate=true;
  const nodes=new THREE.DataTexture(nodesData,256,256,THREE.RGBAFormat,THREE.FloatType);nodes.needsUpdate=true;
  const table=new Float32Array(36);table.set(new THREE.Matrix4().elements);table.set([-1,-1,-1,0],16);table.set([1,1,1,0],20);table.set([0,0,0,1],24);table.set([-1,-1,-1,0],28);table.set([1,1,1,0],32);
  const sources=new THREE.DataTexture(table,9,1,THREE.RGBAFormat,THREE.FloatType);sources.needsUpdate=true;
  const material=new THREE.ShaderMaterial({vertexShader:'varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:sparseShader.slice(0,sparseShader.indexOf('void main()'))+'void main(){gl_FragColor=sampleSource(0,vec3(.13,.17,screen.x*.9));}',uniforms:{atlas:{value:atlas},nodes:{value:nodes},sources:{value:sources},sourceSize:{value:new THREE.Vector2(9,1)},atlasSide:{value:3},atlasSize:{value:size},lodOrthographic:{value:false},lodCameraFrame:{value:new THREE.Vector3(0,0,3)},lodError:{value:.7},maxLevel:{value:-1}},depthTest:false,depthWrite:false});
  const target=new THREE.WebGLRenderTarget(n,1,{type:THREE.FloatType,depthBuffer:false}),geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene();scene.add(new THREE.Mesh(geometry,material));const values=new Float32Array(n*4);
  try{renderer.setRenderTarget(target);renderer.render(scene,new THREE.Camera());renderer.readRenderTargetPixels(target,0,0,n,1,values);let error=0,jump=0,min=1,max=0;for(let i=0;i<n;i++){const z=((i+.5)/n*2-1)*.9,cone=Math.hypot(.13,.17,z-3),t=Math.max(0,Math.min(1,Math.log2(2/(cone*.7)))),expected=.25+.5*t;error=Math.max(error,Math.abs(values[i*4]-expected));if(i)jump=Math.max(jump,Math.abs(values[i*4]-values[(i-1)*4]));min=Math.min(min,values[i*4]);max=Math.max(max,values[i*4]);}
   // A fine page next to an absent sibling must join the resident ancestor
   // continuously. The former hard fallback jumps from .75 to .25 at x=0.
   nodesData[7*4+3]=2;nodesData[8*4]=-1;nodes.needsUpdate=true;
   material.uniforms.lodOrthographic.value=true;material.uniforms.lodError.value=1;
   material.fragmentShader=sparseShader.slice(0,sparseShader.indexOf('void main()'))+'void main(){smoothPeak=true;gl_FragColor=sampleSource(0,vec3(screen.x*.9,.17,.17));}';material.needsUpdate=true;
   renderer.render(scene,new THREE.Camera());renderer.readRenderTargetPixels(target,0,0,n,1,values);let faceError=0,faceJump=0;
   for(let i=0;i<n;i++){const x=((i+.5)/n*2-1)*.9,t=Math.max(0,Math.min(1,-x*8)),expected=x<0?.25+.5*t*t*(3-2*t):.25;faceError=Math.max(faceError,Math.abs(values[i*4]-expected));if(i)faceJump=Math.max(faceJump,Math.abs(values[i*4]-values[(i-1)*4]));}
   return {error,jump,min,max,faceError,faceJump};}
  finally{target.dispose();geometry.dispose();material.dispose();atlas.dispose();nodes.dispose();sources.dispose();renderer.dispose();}
 })()`);
 assert.ok(result.error<1e-5,JSON.stringify(result));assert.ok(result.jump<.02,JSON.stringify(result));assert.ok(result.max-result.min>.15,'LOD transition exercised');assert.ok(result.faceError<1e-5,JSON.stringify(result));assert.ok(result.faceJump<.09,JSON.stringify(result));assert.deepEqual(b.errors,[]);console.log('Continuous distance LOD and missing-neighbor contour reconstruction on real GPU:',result);
}finally{await b.close();}
