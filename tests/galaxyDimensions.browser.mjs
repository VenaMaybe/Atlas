import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
import {launchFirefox} from '../test/atlas-baseline/firefox.mjs';
const firefox=process.argv.includes('--firefox'),b=await (firefox?launchFirefox:launchChrome)(fileURLToPath(new URL('../',import.meta.url)));
try{
 if(firefox)await b.call('browsingContext.navigate',{context:b.context,url:b.origin+'/libraries/interaction/demo/',wait:'complete'});
 else await b.call('Page.navigate',{url:b.origin+'/libraries/interaction/demo/'});
 await wait(500);
 const rows=await b.evaluate(`(async()=>{
 const THREE=await import('three'),{fieldShader}=await import('/libraries/galaxy/fieldShader.js'),{createFieldResources}=await import('/libraries/galaxy/fieldResources.js'),{newComponent}=await import('/libraries/galaxy/authoring.js'),{sampleField,transformPoint}=await import('/libraries/galaxy/field.js'),{templateGalaxy}=await import('/libraries/galaxy/definition.js');
 const renderer=new THREE.WebGLRenderer(),geometry=new THREE.PlaneGeometry(2,2),scene=new THREE.Scene(),camera=new THREE.Camera(),material=new THREE.ShaderMaterial({vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:fieldShader+'uniform sampler2D points;void main(){vec3 p=texelFetch(points,ivec2(int(gl_FragCoord.x),0),0).xyz;gl_FragColor=vec4(proceduralDensity(p,0.),0.,0.,1.);}',depthTest:false,depthWrite:false});scene.add(new THREE.Mesh(geometry,material));const rows=[];
 try{for(const scale of [.001,1,100])for(const kind of ['gaussian','disk','ring','spiral']){
  const c=newComponent(kind,kind);c.density=.7;c.textured=false;c.center=[25*scale,-30*scale,40*scale];c.rotation=[.2,.3,-.4];c.scale=[2,1,3];let local;
  if(kind==='gaussian'){c.envelope='legacy';c.parameters=[4,2,3,0];local=[[4,0,0],[0,2,0],[0,0,3],[21,0,0]];}
  else if(kind==='disk'){c.parameters=[4.93,.11,0,0];local=[[4.93,0,0],[12,0,0],[0,.11,0],[25,0,0]];}
  else if(kind==='ring'){c.parameters=[12,3,4,0];local=[[12,0,0],[20,0,0],[12,4,0],[28,0,0]];}
  else{c.radius=20;c.parameters=[2.5,2.4,1,3];local=[.3,.5,.7].map(q=>{const angle=Math.log(q)*2.4;return [20*q*Math.cos(angle),0,20*q*Math.sin(angle)];});local.push([21,0,0]);}
  const dimensions=kind==='spiral'?[2,3]:kind==='gaussian'?[0,1,2]:kind==='disk'?[0,1]:[0,1,2];for(const i of dimensions)c.parameters[i]*=scale;if(kind==='spiral')c.radius*=scale;local=local.map(p=>p.map(n=>n*scale));
  const field={...templateGalaxy().field,components:[c],irregularity:0,edits:[]},points=local.map(p=>transformPoint(p,c)),data=new Float32Array(points.length*4);points.forEach((p,i)=>data.set(p,i*4));
  const texture=new THREE.DataTexture(data,points.length,1,THREE.RGBAFormat,THREE.FloatType);texture.needsUpdate=true;const resources=createFieldResources(field),target=new THREE.WebGLRenderTarget(points.length,1,{type:THREE.FloatType,depthBuffer:false});
  const activeMaterial=material.clone();activeMaterial.uniforms={...resources.uniforms,points:{value:texture}};scene.children[0].material=activeMaterial;const output=new Float32Array(points.length*4);
  try{renderer.setRenderTarget(target);renderer.setViewport(0,0,points.length,1);renderer.render(scene,camera);renderer.readRenderTargetPixels(target,0,0,points.length,1,output);let error=0;const values=[];
   for(let i=0;i<points.length;i++){// Compare the actual float32 uploaded point, so tiny rotated dimensions at a displaced origin do not test input rounding instead of the evaluator.
    const p=Array.from(data.slice(i*4,i*4+3)),expected=sampleField(field,p);error=Math.max(error,Math.abs(output[i*4]-expected));values.push(output[i*4]);}
   rows.push({kind,scale,error,values});
  }finally{activeMaterial.dispose();resources.dispose();texture.dispose();target.dispose();}
 }return rows;}finally{material.dispose();geometry.dispose();renderer.dispose();}
 })()`);
 for(const row of rows){assert.ok(row.error<5e-5,JSON.stringify(row));assert.ok(row.values[0]>.05,JSON.stringify(row));assert.equal(row.values.at(-1),0,'Authored finite support is respected');}
 assert.deepEqual(b.errors,[]);console.log(firefox?'Firefox':'Chrome',JSON.stringify(rows));
}finally{await b.close();}
