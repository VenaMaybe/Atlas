// Compare the final composited screenshot, not just the WebGL glyph texture.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchChrome,wait} from '../test/atlas-baseline/chrome.mjs';
const browser=await launchChrome(fileURLToPath(new URL('../',import.meta.url)));
try{
 await browser.call('Page.navigate',{url:browser.origin+'/'});
 for(let i=0;i<200;i++){if(await browser.evaluate(`document.querySelector('.map-view canvas')!==null`))break;await wait(50);}
 const results=[];
 for(const dpr of [1,1.25,1.5,2])for(const plane of ['top','orbit']){
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1000,height:700,deviceScaleFactor:dpr,mobile:false});
  await browser.evaluate(`(async()=>{window.probe?.dispose();const THREE=await import('three'),{createMapRendering}=await import('/scripts/mapRendering.js'),{createCelestialVisual}=await import('/scripts/celestialVisual.js'),{defaultTypography}=await import('/libraries/atlas/typography.js');
   const host=document.createElement('div');host.className='map-view';Object.assign(host.style,{position:'fixed',left:'8.5px',top:'8.5px',width:'356.5px',height:'240.5px',zIndex:'100000',background:'#000'});document.body.append(host);
   const rendering=createMapRendering(),canvas=rendering.createSurface(host),w=canvas.clientWidth,h=canvas.clientHeight,camera=${plane==='top'}?new THREE.OrthographicCamera(-w/2,w/2,h/2,-h/2,.1,1000):new THREE.PerspectiveCamera(50,w/h,.1,1000);camera.position.set(${plane==='top'}?0:70,${plane==='top'}?100:40,${plane==='top'}?0:90);camera.up.set(0,${plane==='top'}?0:1,${plane==='top'}?-1:0);camera.lookAt(0,0,0);camera.updateMatrixWorld();
   const scene=new THREE.Scene();scene.background=new THREE.Color('#000');const visual=createCelestialVisual({id:'probe',kind:'celestialObject',type:'star',name:'Unnamed celestialGroup',position:{x:0,y:0,z:0},properties:{radiusKm:null,luminosityW:null,temperatureK:null}});scene.add(visual.group);
   visual.setNamePresentation('Unnamed celestialGroup',{...defaultTypography('dark'),font:'mono',sizePixels:10,haloPixels:.75,haloColor:'#000'});visual.setSelected(true);const view={camera,renderer:rendering.renderer,canvas,element:host};visual.showNameForView(view,true,{text:'#fff',background:'#000'},{x:40,y:30});const sprite=visual.group.children.find(o=>o.isSprite);for(const c of visual.group.children)if(c!==sprite)c.visible=false;rendering.render(view,scene);
   window.probe={canvas,sprite,dispose(){visual.dispose();rendering.dispose();host.remove();}};return true;
  })()`);
  await wait(100);
  const shot=await browser.call('Page.captureScreenshot',{format:'png'});
  results.push(await browser.evaluate(`(async()=>{const {canvas,sprite}=probe,rect=canvas.getBoundingClientRect(),texture=sprite.material.map.image,w=texture.width,h=texture.height,reference=texture.getContext('2d').getImageData(0,0,w,h).data;
   const img=await createImageBitmap(await(await fetch('data:image/png;base64,${shot.data}')).blob()),c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);img.close();const ratio=c.width/innerWidth,left=Math.round((rect.left+40/canvas.clientWidth*rect.width)*ratio),top=Math.round((rect.top+30/canvas.clientHeight*rect.height)*ratio);let best=Infinity;
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){const actual=ctx.getImageData(left+dx,top+dy,w,h).data;let error=0;for(let i=0;i<reference.length;i+=4)error+=Math.abs(reference[i]-actual[i]);best=Math.min(best,error/(w*h));}
   const raw=canvas.getContext('2d').getImageData(Math.round(40*canvas.width/canvas.clientWidth),Math.round(30*canvas.height/canvas.clientHeight),w,h).data;let rawError=0;for(let i=0;i<reference.length;i+=4)rawError+=Math.abs(reference[i]-raw[i]);
   return {dpr:devicePixelRatio,plane:${JSON.stringify(plane)},error:best,rawError:rawError/(w*h),rect:[rect.x,rect.y,rect.width,rect.height],buffer:[canvas.width,canvas.height]};})()`));
 }
 console.log(JSON.stringify(results));
 for(const result of results){assert.ok(result.rawError<2,`copied frame blurs ${result.plane} at DPR ${result.dpr}`);assert.ok(result.error<2,`final displayed ${result.plane} text is resampled at DPR ${result.dpr}: ${result.error}`);}
 await browser.evaluate(`probe.dispose();true`);
 // The aligned display surface must still agree with real pointer picking.
 await browser.evaluate(`(async()=>{window.app=await import('/scripts/map.js');app.commands.setPlacementType('star');app.commands.placeEntity({x:0,y:0,z:0});window.pickedId=app.selectionState.getIds()[0];app.selectionState.setIds([]);return true;})()`);
 await wait(150);
 const pointer=await browser.evaluate(`(()=>{const c=document.querySelector('[data-area="top"] canvas'),r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',...pointer,button:'left',buttons:1,clickCount:1});
 await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',...pointer,button:'left',buttons:0,clickCount:1});
 await wait(100);
 assert.equal(await browser.evaluate(`app.selectionState.getIds().includes(pickedId)`),true,'picking stays aligned after display snapping');
 assert.deepEqual(browser.errors,[]);
}finally{await browser.close();}
