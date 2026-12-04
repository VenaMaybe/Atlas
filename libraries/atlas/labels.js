// @ts-check
import {labelContents} from './typography.js';
export const labelAnchors=Object.freeze(['right','left','top','bottom','top-right','top-left','bottom-right','bottom-left']);
/** @typedef {{mode:'auto'|'always'|'hidden',importance:number,types:string[],contents:string[],selectedReveal:boolean,anchors:string[],gapPixels:number,paddingPixels:number,hysteresisPixels:number,fadeMs:number,leaderLines:boolean,debug:boolean,alternateText:string,preferredAnchor:string,pinned:boolean,offsetX:number,offsetY:number}} LabelPolicy */
/** @typedef {Partial<{[K in keyof LabelPolicy]:LabelPolicy[K]|null}>} LabelPatch */
/** @returns {LabelPolicy} */
export function defaultLabels(){return {mode:'auto',importance:0,types:[],contents:[...labelContents],selectedReveal:true,anchors:[...labelAnchors],gapPixels:8,paddingPixels:2,hysteresisPixels:2,fadeMs:100,leaderLines:false,debug:false,alternateText:'',preferredAnchor:'auto',pinned:false,offsetX:20,offsetY:-10};}
/** @param {unknown} value @returns {LabelPatch} */
export function validateLabels(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Labels require a settings record.');
 const defaults=defaultLabels();
 for(const [key,v]of Object.entries(value)){
  if(!Object.hasOwn(defaults,key))throw Error('Unknown label property.');if(v===null)continue;
  if(key==='mode'){if(!['auto','always','hidden'].includes(String(v)))throw Error('Invalid label visibility mode.');}
  else if(key==='preferredAnchor'){if(v!=='auto'&&!labelAnchors.includes(String(v)))throw Error('Invalid preferred label anchor.');}
  else if(['selectedReveal','leaderLines','debug','pinned'].includes(key)){if(typeof v!=='boolean')throw Error('Label switch must be boolean.');}
  else if(key==='alternateText'){if(typeof v!=='string'||v.length>2048)throw Error('Alternate label text is too long.');}
  else if(['types','contents','anchors'].includes(key)){
   if(!Array.isArray(v)||v.length>64||new Set(v).size!==v.length||v.some(s=>typeof s!=='string'||!s.trim()||s.length>256))throw Error('Invalid label filter/order.');
   if(key==='anchors'&&(!v.length||v.some(s=>!labelAnchors.includes(s)))||key==='contents'&&v.some(s=>!labelContents.includes(s)))throw Error('Unknown label anchor or content.');
  }else if(typeof v!=='number'||!Number.isFinite(v)||(key==='importance'?Math.abs(v)>1e6:key==='offsetX'||key==='offsetY'?Math.abs(v)>10000:key==='fadeMs'?v<0||v>1000:v<0||v>256))throw Error('Label numeric value is out of range.');
 }
 return structuredClone(/** @type {LabelPatch} */(value));
}
/** @param {LabelPolicy} base @param {LabelPatch} [patch] @returns {LabelPolicy} */
export function applyLabels(base,patch){const defaults=defaultLabels();return {...base,...Object.fromEntries(Object.entries(patch??{}).map(([k,v])=>[k,v??defaults[/** @type {keyof LabelPolicy} */(k)]]))};}
/** Class and content filters remain hard gates, including for selection/always/pins.
 * @param {LabelPolicy} policy @param {string} type @param {boolean} namesVisible */
export function labelAllowed(policy,type,namesVisible){return namesVisible&&policy.mode!=='hidden'&&(!policy.types.length||policy.types.includes(type))&&policy.contents.length>0;}
