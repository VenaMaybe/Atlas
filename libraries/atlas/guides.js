// @ts-check
/** @typedef {{stemColor:string,stemOpacity:number,footprintColor:string,footprintOpacity:number,footprintSizePixels:number}} Guides */
/** @typedef {Partial<{[K in keyof Guides]:Guides[K]|null}>} GuidePatch */
/** Legacy appearance is the fallback for older projects and null resets. */
/** @type {Readonly<Guides>} */
export const defaultGuides=Object.freeze({stemColor:'#ffe36d',stemOpacity:.65,footprintColor:'#85cebb',footprintOpacity:1,footprintSizePixels:24});
/** @param {unknown} value @returns {GuidePatch} */
export function validateGuides(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Guide appearance must be a record.');
 for(const [key,v] of Object.entries(value)){
  if(!Object.hasOwn(defaultGuides,key))throw Error('Unknown guide appearance property.');
  if(v===null)continue;
  if(key.endsWith('Color')){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw Error('Guide colors require six-digit hex colors.');}
  else if(typeof v!=='number'||!Number.isFinite(v)||(key==='footprintSizePixels'?v<1||v>256:v<0||v>1))throw Error('Guide opacity must be 0–1 and footprint diameter 1–256 pixels.');
 }
 return structuredClone(/** @type {GuidePatch} */(value));
}
/** @param {Guides} base @param {GuidePatch} [patch] @returns {Guides} */
export function applyGuides(base,patch){
 const result={...base};for(const [key,value]of Object.entries(patch??{}))result[/** @type {keyof Guides} */(key)]=/** @type {never} */(value??defaultGuides[/** @type {keyof Guides} */(key)]);return result;
}
