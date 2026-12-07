// @ts-check
import * as THREE from 'three';
import {captureProjection} from './retainedProjection.js';
/** One cancellable worker shared fairly across views. No density volumes or
 * synchronous main-thread density evaluation. A stale job cannot publish.
 * @param {()=>void} changed */
export function createReferenceImages(changed){
 /** @typedef {import('./planner.js').View} View */
 /** @typedef {{key:string,texture:THREE.DataTexture|null,projection:ReturnType<typeof captureProjection>|null,requested:string,error:string,progress:number,milliseconds:number,draws:number,width:number,height:number}} Image */
 /** @type {Map<View,Image>} */const images=new Map();
 /** @type {Map<View,{key:string,job:import('./reference.js').Job,projection:ReturnType<typeof captureProjection>}>} */const queue=new Map();
 /** @type {Worker|null} */let worker=null;
 /** @type {{id:number,view:View,key:string,projection:ReturnType<typeof captureProjection>}|null} */let active=null;
 let sequence=0;
 function schedule(){if(active||!queue.size)return;const [view,request]=/** @type {[View,{key:string,job:import('./reference.js').Job,projection:ReturnType<typeof captureProjection>}]} */(queue.entries().next().value);queue.delete(view);
  worker??=new Worker(new URL('./referenceWorker.js',import.meta.url).href,{type:'module'});
  worker.onmessage=event=>{const running=active;if(!running||event.data.id!==running.id)return;const image=images.get(running.view);if(!image)return;
   if(event.data.progress!==undefined){image.progress=event.data.progress;changed();return;}
   if(image.requested===running.key){if(event.data.error){image.error=event.data.error;}else{image.texture?.dispose();image.texture=new THREE.DataTexture(event.data.data,event.data.width,event.data.height,THREE.RGBAFormat,THREE.FloatType);image.texture.minFilter=image.texture.magFilter=THREE.LinearFilter;image.texture.needsUpdate=true;image.texture.generateMipmaps=false;image.key=running.key;image.width=event.data.width;image.height=event.data.height;image.projection=running.projection;image.milliseconds=event.data.milliseconds;image.progress=1;image.draws++;}}
   active=null;changed();schedule();
  };
  worker.onerror=event=>{const image=active?images.get(active.view):null;if(image)image.error=event.message||'Procedural reference worker failed.';active=null;worker?.terminate();worker=null;changed();schedule();};
  active={id:++sequence,view,key:request.key,projection:request.projection};worker.postMessage({id:active.id,job:request.job});
 }
 /** @param {View} view */function cancel(view){queue.delete(view);if(active?.view===view){worker?.postMessage({id:++sequence});active=null;}}
 return {
  /** @param {View} view @param {string} key @param {import('./reference.js').Job} job */
  request(view,key,job){let image=images.get(view);if(!image){image={key:'',requested:'',texture:null,projection:null,error:'',progress:0,milliseconds:0,draws:0,width:0,height:0};images.set(view,image);}
   if(image.requested!==key){cancel(view);image.requested=key;image.error='';image.progress=0;queue.set(view,{key,job,projection:captureProjection(view.camera)});schedule();}return image;
  },
  /** @param {View} view */removeView(view){cancel(view);images.get(view)?.texture?.dispose();images.delete(view);schedule();},
  reset(){queue.clear();active=null;worker?.terminate();worker=null;for(const image of images.values())image.texture?.dispose();images.clear();},
  /** @param {string} area */summary(area){const image=[...images].find(([v])=>v.element.closest('[data-area]')?.getAttribute('data-area')===area)?.[1];if(!image?.texture)throw Error('No procedural reference image for area.');const data=/** @type {Float32Array} */(image.texture.image.data),sum=[0,0,0];for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)sum[c]+=data[i+c];return {sum,width:image.width,height:image.height};},
  stats:()=>({queued:queue.size,active:!!active,error:[...images.values()].find(i=>i.error)?.error??'',progress:active?images.get(active.view)?.progress??0:1,views:[...images].map(([v,i])=>({area:v.element.closest('[data-area]')?.getAttribute('data-area')??'',width:i.width,height:i.height,pixels:i.width*i.height,milliseconds:i.milliseconds,draws:i.draws,current:i.key===i.requested&&!!i.texture}))})
 };
}
