import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await browser.call('Page.navigate',{url:browser.origin+'/'});
 for(let i=0;i<200;i++){if(await browser.evaluate(`document.querySelector('.map-view canvas')!==null`))break;await wait(50);}
 const results=await browser.evaluate(`(async()=>{
 const THREE=await import('three'),{createCelestialVisual}=await import('/scripts/celestialVisual.js'),{defaultTypography}=await import('/libraries/atlas/typography.js');
 const results=[];const renderer=new THREE.WebGLRenderer({antialias:true});
 renderer.domElement.style.width='377px';renderer.domElement.style.height='241px';document.body.append(renderer.domElement);
 try{for(const dpr of [1,1.25,2])for(const plane of ['top','front','right','orbit']){
  renderer.setPixelRatio(dpr);renderer.setSize(377,241,false);const buffer=renderer.getDrawingBufferSize(new THREE.Vector2());
  const camera=plane==='orbit'?new THREE.PerspectiveCamera(50,377/241,.1,1000):new THREE.OrthographicCamera(-377/2,377/2,241/2,-241/2,.1,1000);camera.position.set(plane==='right'?100:plane==='orbit'?70:0,plane==='top'?100:plane==='orbit'?40:0,plane==='front'?100:plane==='orbit'?90:0);camera.up.set(0,plane==='top'?0:1,plane==='top'?-1:0);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const scene=new THREE.Scene();scene.background=new THREE.Color('#000000');
  const label=createCelestialVisual({id:'sharpness',kind:'celestialObject',type:'star',name:'Unnamed celestialGroup',position:{x:0,y:0,z:0},properties:{radiusKm:null,luminosityW:null,temperatureK:null}});
  try{
   scene.add(label.group);label.setNamePresentation('Unnamed celestialGroup',{...defaultTypography('dark'),font:'mono',sizePixels:10,haloPixels:.75,haloColor:'#000000'});label.setSelected(true);
   label.showNameForView({camera,renderer,canvas:renderer.domElement},true,{text:'#ffffff',background:'#000000'},{x:40,y:30});
   const sprite=label.group.children.find(o=>o.isSprite);for(const child of label.group.children)if(child!==sprite)child.visible=false;renderer.render(scene,camera);
   const texture=sprite.material.map.image,w=texture.width,h=texture.height,pixels=new Uint8Array(w*h*4);
   const left=Math.round(40*buffer.x/377),top=Math.round(30*buffer.y/241);renderer.getContext().readPixels(left,buffer.y-top-h,w,h,renderer.getContext().RGBA,renderer.getContext().UNSIGNED_BYTE,pixels);
   const reference=texture.getContext('2d').getImageData(0,0,w,h).data;let error=0,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const expected=reference[(y*w+x)*4],actual=pixels[((h-1-y)*w+x)*4];error+=Math.abs(actual-expected);count++;}
   results.push({dpr,plane,textureWidth:w,error:error/count});
  }finally{label.dispose();}
 }}finally{renderer.domElement.remove();renderer.dispose();renderer.forceContextLoss();}return results;
 })()`);
 console.log(JSON.stringify(results));
 for(const result of results)assert.ok(result.error<2,`text receives an extra filtering pass at ${result.plane} DPR ${result.dpr}: ${result.error}`);
}finally{await browser.close();}
