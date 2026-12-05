import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const b=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await b.call('Page.navigate',{url:b.origin+'/libraries/interaction/demo/'});await wait(500);
 const result=await b.evaluate(`(async()=>{
  const THREE=await import('three'),{spiralProfileShader,spiralArmProfile}=await import('/libraries/galaxy/spiral.js');
  const n=256,renderer=new THREE.WebGLRenderer(),target=new THREE.WebGLRenderTarget(n,1,{type:THREE.FloatType,depthBuffer:false}),geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene(),material=new THREE.ShaderMaterial({vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:spiralProfileShader+'void main(){float t=(gl_FragCoord.x-.5)/255.,phase=(t*2.-1.)*3.141592653589793;gl_FragColor=vec4(spiralArmProfile(phase,2.55454545,12.),0.,0.,1.);}',depthTest:false,depthWrite:false});scene.add(new THREE.Mesh(geometry,material));const values=new Float32Array(n*4);
  try{renderer.setRenderTarget(target);renderer.render(scene,new THREE.Camera());renderer.readRenderTargetPixels(target,0,0,n,1,values);let spiralError=0;for(let i=0;i<n;i++){spiralError=Math.max(spiralError,Math.abs(values[i*4]-spiralArmProfile((i/255*2-1)*Math.PI,2.55454545,12)));}return {spiralError,seam:Math.abs(values[0]-values[(n-1)*4])};}finally{target.dispose();geometry.dispose();material.dispose();renderer.dispose();}
 })()`);
 assert.ok(result.spiralError<1e-4,JSON.stringify(result));assert.ok(result.seam<1e-5,JSON.stringify(result));assert.deepEqual(b.errors,[]);console.log('Fractional spiral CPU/GPU parity:',result);
}finally{await b.close();}
