// @ts-check
import {createReferenceProjector} from './reference.js';
/** @type {{postMessage:(message:unknown,transfer?:Transferable[])=>void,onmessage:((event:MessageEvent)=>void)|null}} */
const scope=/** @type {any} */(globalThis);
let generation=0;
scope.onmessage=event=>{
 const token=++generation,{id,job}=event.data;if(!job)return;
 void (async()=>{try{
  const started=performance.now(),projector=createReferenceProjector(job),data=new Float32Array(job.width*job.height*4);let yielded=started,reported=started;
  for(let pixel=0;pixel<job.width*job.height;pixel++){
   if(token!==generation)return;data.set(projector.pixel(pixel%job.width,Math.floor(pixel/job.width)),pixel*4);
   if(!data.subarray(pixel*4,pixel*4+4).every(Number.isFinite))throw Error('Reference channels exceed float32 image storage.');
   const now=performance.now();if(now-reported>200){scope.postMessage({id,progress:pixel/(job.width*job.height)});reported=now;}
   if(now-yielded>8){await new Promise(resolve=>setTimeout(resolve,0));yielded=performance.now();}
  }
  if(token===generation)scope.postMessage({id,data,width:job.width,height:job.height,milliseconds:performance.now()-started},[data.buffer]);
 }catch(error){if(token===generation)scope.postMessage({id,error:String(error)});}})();
};
