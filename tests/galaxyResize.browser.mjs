// Exercise the real backend compositor while its GPU queue deliberately retains
// an old image. A known circular field makes aspect distortion measurable.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await browser.call('Page.navigate',{url:browser.origin+'/'});
 for(let i=0;i<200;i++){if(await browser.evaluate(`document.querySelector('.map-view canvas')!==null`))break;await wait(50);}
 const results=await browser.evaluate(`(async()=>{
  const THREE=await import('three'),{createGalaxyBackend}=await import('/libraries/galaxy/backend.js');
  const results=[];
  for(const orthographic of [false,true])for(const overlay of [false,true]){
   const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true});renderer.setSize(256,192,false);renderer.autoClear=false;
   const backend=createGalaxyBackend(renderer,()=>{});backend.configure({debugLayers:overlay?4:0,pixelBudget:100000,densityBlocks:8});
   const camera=orthographic?new THREE.OrthographicCamera(-4/3,4/3,1,-1,.1,100):new THREE.PerspectiveCamera(50,4/3,.1,100);camera.position.z=10;camera.updateMatrixWorld();
   const view={camera,controls:{target:new THREE.Vector3()},element:document.createElement('div')};
   const bytes=new Uint8Array(256*192*4);for(let y=0;y<192;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4,v=Math.hypot(x+.5-128,y+.5-96)<32?255:0;bytes.set([v,v,v,255],i);}
   const texture=new THREE.DataTexture(bytes,256,192);texture.needsUpdate=true;
   const render=renderer.render.bind(renderer),transforms=[];
   renderer.render=(scene,camera)=>{const mat=scene.children[0]?.material;if(!mat?.uniforms?.imageTransform)return render(scene,camera);
    const u=mat.uniforms,saved=u.map.value,debug=u.debugMode?.value;u.map.value=texture;if(u.debugMode)u.debugMode.value=1;transforms.push(u.imageTransform.value.toArray());
    try{return render(scene,camera);}finally{u.map.value=saved;if(u.debugMode)u.debugMode.value=debug;}};
   const gl=renderer.getContext(),clientWait=gl.clientWaitSync.bind(gl);
   try{
    for(let i=0;i<2000&&!backend.stats().prepared;i++)await new Promise(r=>setTimeout(r,10));
    if(!backend.stats().prepared)throw Error('Backend did not compile: '+backend.stats().failure);
    backend.draw(view,100);const draws=backend.stats().pigment.draws;
    if(draws!==1)throw Error('Expected one initial image');
    gl.clientWaitSync=()=>gl.TIMEOUT_EXPIRED;
    for(const [width,height] of [[128,192],[384,192],[384,256],[128,128]]){
     renderer.setSize(width,height,false);if(orthographic){camera.left=-width/height;camera.right=width/height;}else camera.aspect=width/height;camera.updateProjectionMatrix();
     renderer.setClearColor(0xff00ff,1);renderer.clear();transforms.length=0;backend.draw(view,100);
     const pixels=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let minX=width,minY=height,maxX=-1,maxY=-1,clear=0;
     for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(pixels[i]>240&&pixels[i+1]>240&&pixels[i+2]>240){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}if(pixels[i]>240&&pixels[i+1]<10&&pixels[i+2]>240)clear++;}
     results.push({orthographic,overlay,width,height,circle:[maxX-minX+1,maxY-minY+1],clear,draws:backend.stats().pigment.draws,transforms:transforms.map(t=>[...t])});
    }
    gl.clientWaitSync=clientWait;await new Promise(r=>setTimeout(r,30));transforms.length=0;backend.draw(view,100);
    results.push({fresh:true,draws:backend.stats().pigment.draws,transforms:transforms.map(t=>[...t])});
   }finally{gl.clientWaitSync=clientWait;backend.dispose();texture.dispose();renderer.dispose();renderer.forceContextLoss();}
  }
  return results;
 })()`);
 for(const row of results){
  if(row.fresh){assert.equal(row.draws,2);for(const t of row.transforms)assert.deepEqual(t,[1,1,0,0]);continue;}
  assert.equal(row.draws,1,'resize preview must reuse the image while GPU work is pending');
  assert.ok(Math.abs(row.circle[0]-row.circle[1])<=2,`retained circle stretched: ${JSON.stringify(row)}`);
  assert.ok(Math.abs(row.circle[1]-64*row.height/192)<=2,'preview follows vertical camera scale');
  assert.equal(row.transforms.length,row.overlay?2:1);
  if(row.overlay)assert.deepEqual(row.transforms[0],row.transforms[1],'debug overlay uses the same projection');
  assert.equal(row.clear>0,row.width/row.height>4/3,'only newly exposed rays stay clear; texture edges must not smear');
 }
 assert.deepEqual(browser.errors,[]);console.log(JSON.stringify(results));
}finally{await browser.close();}
