// @ts-check
import {compileRecipeSampler} from './operators.js';
import {transformPoint} from './field.js';
import {channelMode,channelPreviewValues} from './channelLayout.js';
/** Direct, cache-free reference projection. Uses the canonical recipe sampler,
 * including groups, operators, curves, paint and explicit channel bindings.
 * Coordinates are relative to the view target and divided by the host frame unit.
 * @typedef {[number,number,number]} Vector
 * @typedef {{origin:number[],basis:number[],lens:number[],orthographic:boolean}} Camera
 * @typedef {{sources:import('./spatial.js').Source[],camera:Camera,width:number,height:number,steps:number,exposure:number,contours:boolean}} Job */
/** @param {Camera} camera @param {number} x @param {number} y @param {number} width @param {number} height */
export function referenceRay(camera,x,y,width,height){
 const sx=(x+.5)/width*2-1,sy=(y+.5)/height*2-1,b=camera.basis,l=camera.lens;
 /** @param {number[]} v @returns {Vector} */
 const rotate=v=>[b[0]*v[0]+b[3]*v[1]+b[6]*v[2],b[1]*v[0]+b[4]*v[1]+b[7]*v[2],b[2]*v[0]+b[5]*v[1]+b[8]*v[2]];
 const offset=camera.orthographic?rotate([(sx-l[2])*l[0],(sy-l[3])*l[1],0]):[0,0,0];
 const direction=rotate(camera.orthographic?[0,0,-1]:[(sx+l[2])*l[0],(sy+l[3])*l[1],-1]),length=Math.hypot(...direction);
 return {origin:/** @type {Vector} */(camera.origin.map((n,i)=>n+offset[i])),direction:/** @type {Vector} */(direction.map(n=>n/length))};
}
/** Compile once per worker job, never per ray sample. @param {Job} job */
export function createReferenceProjector(job){
 const compiled=job.sources.map(source=>{
  const c={center:source.position,rotation:source.rotation,scale:[source.scale,source.scale,source.scale]};
  /** @param {Vector} p */const inverse=p=>transformPoint(p,/** @type {import('./field.js').Component} */(c),true);
  // Build direction columns without subtracting a distant source translation.
  const zero={...c,center:[0,0,0]},columns=[0,1,2].map(axis=>transformPoint(/** @type {Vector} */([0,1,2].map(i=>i===axis?1:0)),/** @type {import('./field.js').Component} */(zero),true));
  return {source,sample:compileRecipeSampler(source.recipe),legacy:channelMode(source.recipe)==='legacy',inverse,columns};
 });
 /** @param {ReturnType<typeof referenceRay>} ray */
 function project(ray){
  /** @type {(typeof compiled[number] & {origin:Vector,direction:number[],a:number,b:number})[]} */const candidates=[];
  for(const c of compiled){const origin=c.inverse(ray.origin),direction=[0,1,2].map(i=>c.columns[0][i]*ray.direction[0]+c.columns[1][i]*ray.direction[1]+c.columns[2][i]*ray.direction[2]);let a=job.camera.orthographic?-Infinity:0,b=Infinity;
   for(let i=0;i<3;i++){const lo=c.source.bounds.min[i],hi=c.source.bounds.max[i];if(direction[i]===0){if(origin[i]<lo||origin[i]>hi){b=-Infinity;break;}}else{const x=(lo-origin[i])/direction[i],y=(hi-origin[i])/direction[i];a=Math.max(a,Math.min(x,y));b=Math.min(b,Math.max(x,y));}}
   if(b>a&&Number.isFinite(a)&&Number.isFinite(b))candidates.push({...c,origin,direction,a,b});
  }
  candidates.sort((a,b)=>a.a-b.a);
  /** @type {{a:number,b:number}[]} */const intervals=[];
  for(const c of candidates){const last=intervals.at(-1);if(last&&c.a<=last.b)last.b=Math.max(last.b,c.b);else intervals.push({a:c.a,b:c.b});}
  /** Combine at spatial locations before projection; preserve mixed preview semantics.
   * @param {number} t */
  function at(t){let legacy=0,stellar=0,emission=0,dust=0;
   for(const c of candidates){if(t<c.a||t>c.b)continue;const p=/** @type {Vector} */(c.origin.map((n,i)=>n+c.direction[i]*t)),v=c.sample(p,0),preview=channelPreviewValues(c.source.recipe,[v.stellar,v.emission,v.dust]);if(c.legacy)legacy+=preview[0];else stellar+=preview[0];emission+=preview[1];dust+=preview[2];}
   return [Math.min(1,legacy)+stellar,emission,dust];
  }
  /** @param {number} a @param {number} b */
  function refine(a,b){const ratio=.61803398875;let x=b-ratio*(b-a),y=a+ratio*(b-a),fx=at(x)[0],fy=at(y)[0],best=Math.max(fx,fy);
   for(let i=0;i<8;i++){if(fx<fy){a=x;x=y;fx=fy;y=a+ratio*(b-a);fy=at(y)[0];}else{b=y;y=x;fy=fx;x=b-ratio*(b-a);fx=at(x)[0];}best=Math.max(best,fx,fy);}return best;}
  const result=[0,0,0,0];
  for(const {a,b} of intervals){const ds=(b-a)/job.steps;let previous=0,before=0,peak=0,peakAt=a,refined=0;
   for(let step=0;step<job.steps;step++){const t=a+(step+.5)*ds,v=at(t);for(let i=0;i<3;i++)result[i]+=v[i]*ds;if(v[0]>peak){peak=v[0];peakAt=t;}
    if(job.contours&&step>=1&&previous>=Math.max(before,v[0])&&previous>Math.min(before,v[0])&&previous>.035){const center=t-ds;refined=Math.max(refined,refine(Math.max(a,center-ds),Math.min(b,center+ds)));}before=previous;previous=v[0];}
   if(job.contours){if(previous>=before&&previous>.035)refined=Math.max(refined,refine(Math.max(a,b-1.5*ds),b));else if(peak>.035&&refined===0)refined=refine(Math.max(a,peakAt-ds),Math.min(b,peakAt+ds));}
   result[3]=Math.max(result[3],peak,refined);
  }
  for(let i=0;i<3;i++)result[i]*=job.exposure;
  if(!result.every(Number.isFinite))throw Error('Procedural reference exceeded finite channel range. Reduce source strength or exposure.');
  return result;
 }
 return {project,pixel:(/** @type {number} */x,/** @type {number} */y)=>project(referenceRay(job.camera,x,y,job.width,job.height))};
}
