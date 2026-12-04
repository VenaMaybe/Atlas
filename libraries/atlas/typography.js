// @ts-check
/** Distinct, authored content. Catalog provenance stays on the original entity source record. */
export const labelContents=Object.freeze(['name','properName','bayer','flamsteed','catalogIds']);
export const fontFamilies=Object.freeze({sans:'Arial, "Noto Sans", sans-serif',serif:'Georgia, "Noto Serif", serif',mono:'Consolas, "Noto Sans Mono", monospace'});
/** @typedef {{font:'sans'|'serif'|'mono',sizePixels:number,haloPixels:number,haloColor:string,content:string[]}} Typography */
/** @typedef {Partial<{[K in keyof Typography]:Typography[K]|null}>} TypographyPatch */
/** @typedef {{properName?:string,bayer?:string,flamsteed?:string,catalogIds?:string[],notation?:string,provenance?:string,band?:string,bandLuminosityW?:number,extinctionMag?:number}} Designations */
/** @param {'dark'|'light'} variant @returns {Typography} */
export function defaultTypography(variant){return {font:'sans',sizePixels:12,haloPixels:0,haloColor:variant==='light'?'#faf9f5':'#18232b',content:['name']};}
/** @param {unknown} value @returns {TypographyPatch} */
export function validateTypography(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Typography must be a record.');
 for(const [key,v]of Object.entries(value)){
  if(!Object.hasOwn(defaultTypography('dark'),key))throw Error('Unknown typography property.');if(v===null)continue;
  if(key==='font'){if(!Object.hasOwn(fontFamilies,String(v)))throw Error('Unknown font class.');}
  else if(key==='content'){if(!Array.isArray(v)||v.length>5||new Set(v).size!==v.length||v.some(c=>!labelContents.includes(c)))throw Error('Invalid label content descriptors.');}
  else if(key==='haloColor'){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw Error('Invalid text halo color.');}
  else if(typeof v!=='number'||!Number.isFinite(v)||(key==='sizePixels'?v<6||v>96:v<0||v>8))throw Error('Invalid typography size.');
 }
 return structuredClone(/** @type {TypographyPatch} */(value));
}
/** @param {unknown} value @returns {Designations} */
export function validateDesignations(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Designations must be a record.');
 for(const [key,v]of Object.entries(value)){
  if(!['properName','bayer','flamsteed','catalogIds','notation','provenance','band','bandLuminosityW','extinctionMag'].includes(key))throw Error('Unknown designation/photometry property.');
  if(key==='catalogIds'){if(!Array.isArray(v)||v.length>64||v.some(s=>typeof s!=='string'||s.length>256))throw Error('Invalid catalog identifiers.');}
  else if(key==='bandLuminosityW'||key==='extinctionMag'){if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e100)throw Error('Invalid photometric measurement.');}
  else if(typeof v!=='string'||v.length>2048)throw Error('Designation text exceeds its limit.');
 }
 const data=/** @type {Designations} */(value);if(data.bandLuminosityW!==undefined&&!data.band?.trim())throw Error('Band luminosity requires an explicit photometric band.');
 return structuredClone(data);
}
/** @param {Typography} base @param {TypographyPatch|undefined} patch @param {'dark'|'light'} variant @returns {Typography} */
export function applyTypography(base,patch,variant){const result={...base},defaults=defaultTypography(variant);for(const [key,value]of Object.entries(patch??{}))result[/** @type {keyof Typography} */(key)]=/** @type {never} */(value??defaults[/** @type {keyof Typography} */(key)]);return result;}
/** No fabricated designations; omit missing requested fields. @param {{name:string,source?:{objectId:string,fields:Record<string,string>}|null}} entity @param {Designations|undefined} metadata @param {Typography} typography */
export function labelText(entity,metadata,typography){return typography.content.flatMap(key=>{
 if(key==='name')return entity.name;
 if(key==='catalogIds')return metadata?.catalogIds??(entity.source?.objectId?[entity.source.objectId]:[]);
 return metadata?.[/** @type {'properName'|'bayer'|'flamsteed'} */(key)]??[];
 }).filter(Boolean).join(' · ');}
export const greekLetters=Object.freeze([
 ['α','Alpha'],['β','Beta'],['γ','Gamma'],['δ','Delta'],['ε','Epsilon'],['ζ','Zeta'],['η','Eta'],['θ','Theta'],['ι','Iota'],['κ','Kappa'],['λ','Lambda'],['μ','Mu'],['ν','Nu'],['ξ','Xi'],['ο','Omicron'],['π','Pi'],['ρ','Rho'],['σ','Sigma'],['τ','Tau'],['υ','Upsilon'],['φ','Phi'],['χ','Chi'],['ψ','Psi'],['ω','Omega']
]);
