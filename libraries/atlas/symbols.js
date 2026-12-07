// @ts-check
import {compileExpression} from './expressions.js';
/** Renderer-independent symbol vocabulary. Sizes are diameters in CSS pixels or root world units. */
export const symbolShapes=Object.freeze(['circle','ring','triangle','diamond','cross','star','ellipse','variable','multiple']);
export const sizePolicies=Object.freeze(['screen','world','physical','blend','luminosity','apparent','authored']);
export const symbolCategories=Object.freeze(['default','celestialGroup','star','planet','moon','brownDwarf','smallBody','other','density']);
/** @typedef {{shape:string,sizing:string,sizePixels:number,worldDiameter:number,color:string,outlineColor:string,outlinePixels:number,haloColor:string,haloPixels:number,orientation:'billboard'|'xy'|'xz'|'yz',rotation:number,minPixels:number,maxPixels:number,blend:number,referenceLuminosityW:number,referenceFluxWm2:number,exponent:number,missing:'screen'|'hidden',band:string,observer:'camera'|'fixed'|'entity',observerEntityId:string,observerX:number,observerY:number,observerZ:number,sizeExpression:import('./types').Expression,opacity:number,aspect:number}} SymbolStyle */
/** @typedef {Partial<{[K in keyof SymbolStyle]: SymbolStyle[K]|null}>} SymbolPatch */
/** @param {'dark'|'light'} variant @returns {SymbolStyle} */
export function defaultSymbol(variant){return {shape:'circle',sizing:'screen',sizePixels:16,worldDiameter:1,color:variant==='light'?'#202d32':'#e0d1b1',outlineColor:variant==='light'?'#202d32':'#e0d1b1',outlinePixels:0,haloColor:variant==='light'?'#faf9f5':'#18232b',haloPixels:0,orientation:'billboard',rotation:0,minPixels:0,maxPixels:4096,blend:.5,referenceLuminosityW:3.828e26,referenceFluxWm2:1e-8,exponent:.25,missing:'screen',band:'bolometric',observer:'fixed',observerEntityId:'',observerX:0,observerY:0,observerZ:0,sizeExpression:16,opacity:1,aspect:1};}
/** @param {unknown} value @returns {Record<string,SymbolPatch|null>} */
export function validateSymbols(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Symbols require a category record.');
 const defaults=defaultSymbol('dark');
 for(const [category,patch]of Object.entries(value)){
  if(!symbolCategories.includes(category))throw Error('Unknown symbol category.');
  if(patch===null)continue;
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Symbol requires properties or null reset.');
  for(const [key,v]of Object.entries(patch)){
   if(!Object.hasOwn(defaults,key))throw Error('Unknown symbol property.');
   if(v===null)continue;
   if(key==='shape'){if(!symbolShapes.includes(v))throw Error('Unknown symbol shape.');}
   else if(key==='sizing'){if(!sizePolicies.includes(v))throw Error('Unknown symbol sizing.');}
   else if(key==='missing'){if(!['screen','hidden'].includes(v))throw Error('Unknown symbol missing-data policy.');}
   else if(key==='observer'){if(!['camera','fixed','entity'].includes(v))throw Error('Unknown symbol observer.');}
   else if(key==='band'||key==='observerEntityId'){if(typeof v!=='string'||v.length>256||(key==='band'&&!v.trim()))throw Error('Invalid photometric band or observer identity.');}
   else if(key==='sizeExpression'){if(compileExpression(v).type!=='number')throw Error('Symbol size expression must return a number.');}
   else if(key==='orientation'){if(!['billboard','xy','xz','yz'].includes(v))throw Error('Unknown symbol orientation.');}
   else if(key.endsWith('Color')||key==='color'){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw Error('Symbol colors require opaque six-digit hex.');}
   else if(typeof v!=='number'||!Number.isFinite(v)||(key.startsWith('observer')?Math.abs(v)>1e20:key==='rotation'?Math.abs(v)>360000:['worldDiameter','referenceLuminosityW','referenceFluxWm2'].includes(key)?v<=0||v>1e100:key==='sizePixels'?v<=0||v>4096:['minPixels','maxPixels'].includes(key)?v<0||v>4096:['blend','opacity'].includes(key)?v<0||v>1:['exponent','aspect'].includes(key)?v<=0||v>8:v<0||v>128))throw Error('Symbol size, stroke or rotation is out of range.');
  }
 }
 return structuredClone(/** @type {Record<string,SymbolPatch|null>} */(value));
}
/** Resolve once per style revision, never per object. Missing inherits; category null restores legacy markers.
 * @param {Record<string,SymbolPatch|null>[]} layers @param {'dark'|'light'} variant */
export function compileSymbols(layers,variant){
 const defaults=defaultSymbol(variant);
 /** @type {Map<string,SymbolStyle|null>} */const resolved=new Map();
 for(const type of symbolCategories){
  /** @type {SymbolStyle|null} */let style=type==='density'?{...defaults,shape:'diamond',sizePixels:6,color:'#7fa9b5'}:null;
  for(const layer of layers)for(const category of type==='default'?['default']:['default',type]){
   const patch=layer[category];if(patch===undefined)continue;if(patch===null){style=null;continue;}
   style??={...defaults,...(type==='density'?{shape:'diamond',sizePixels:6,color:'#7fa9b5'}:{})};for(const [key,value]of Object.entries(patch)){if(type==='density'&&category==='default'&&['shape','sizing','sizePixels'].includes(key))continue;style[/** @type {keyof SymbolStyle} */(key)]=/** @type {never} */(value??defaults[/** @type {keyof SymbolStyle} */(key)]);}
  }
  if(style&&style.minPixels>style.maxPixels)throw Error('Symbol minimum exceeds maximum size.');
  resolved.set(type,style?Object.freeze(style):null);
 }
 return (/** @type {string} */ type)=>(resolved.has(type)?resolved.get(type):resolved.get('default'))??null;
}
/** Projected drawing and collision bounds use the same diameter; no physical measurements are changed.
 * @param {SymbolStyle} style @param {number} unitsPerPixel */
export function symbolMetrics(style,unitsPerPixel,inputs={}){
 const size=resolveSymbolSize(style,unitsPerPixel,inputs),diameter=size.pixels;
 const radiusPixels=size.hidden||diameter===0||style.opacity===0?0:diameter/2*Math.max(1,style.aspect)+style.outlinePixels+style.haloPixels;
 return {diameterPixels:diameter,radiusPixels,worldDiameter:diameter*unitsPerPixel,extentWorld:2*radiusPixels*unitsPerPixel};
}
/** @typedef {{physicalDiameter?:number|null,luminosityW?:number|null,bandLuminosityW?:number|null,band?:string,extinctionMag?:number,observerDistanceM?:number|null,context?:import('./styles.js').Context}} SizeInputs */
/** Transfer functions are artistic mappings of declared measurements, never an inferred visual magnitude.
 * @param {SymbolStyle} style @param {number} unitsPerPixel @param {SizeInputs} [inputs] */
export function resolveSymbolSize(style,unitsPerPixel,inputs={}){
 let pixels=style.sizePixels,missing=false;const physical=inputs.physicalDiameter;
 const luminosity=style.band==='bolometric'?inputs.luminosityW:inputs.band===style.band?inputs.bandLuminosityW:null;
 const valid=(/** @type {unknown} */ n)=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
 switch(style.sizing){
  case 'world':pixels=style.worldDiameter/unitsPerPixel;break;
  case 'physical':case 'blend':if(valid(physical)){const p=Number(physical)/unitsPerPixel;pixels=style.sizing==='physical'||style.blend===0?p:style.blend===1?style.sizePixels:p===0?0:Math.exp((1-style.blend)*Math.log(p)+style.blend*Math.log(style.sizePixels));}else missing=true;break;
  case 'luminosity':if(valid(luminosity))pixels=style.sizePixels*Math.pow(Number(luminosity)/style.referenceLuminosityW,style.exponent);else missing=true;break;
  case 'apparent':if(valid(luminosity)&&valid(inputs.observerDistanceM)&&Number(inputs.observerDistanceM)>0){const flux=Number(luminosity)/(4*Math.PI*Number(inputs.observerDistanceM)**2)*10**(-.4*(inputs.extinctionMag??0));pixels=style.sizePixels*Math.pow(flux/style.referenceFluxWm2,style.exponent);}else missing=true;break;
  case 'authored':pixels=Number(sizeExpression(style).read(inputs.context??{}));break;
 }
 if(!Number.isFinite(pixels)||pixels<0)missing=true;
 const hidden=missing&&style.missing==='hidden';if(missing)pixels=style.sizePixels;
 return {pixels:hidden?0:Math.max(style.minPixels,Math.min(style.maxPixels,pixels)),missing,hidden,policy:style.sizing};
}
/** @type {WeakMap<SymbolStyle,ReturnType<typeof compileExpression>>} */const expressions=new WeakMap();
/** @param {SymbolStyle} style */function sizeExpression(style){let compiled=expressions.get(style);if(!compiled){compiled=compileExpression(style.sizeExpression);expressions.set(style,compiled);}return compiled;}
/** @param {SymbolStyle|null} base @param {SymbolPatch|null|undefined} patch @param {'dark'|'light'} variant */
export function overrideSymbol(base,patch,variant){if(patch===undefined)return base;if(patch===null)return null;const defaults=defaultSymbol(variant),result={...(base??defaults)};for(const [key,value]of Object.entries(patch))result[/** @type {keyof SymbolStyle} */(key)]=/** @type {never} */(value??defaults[/** @type {keyof SymbolStyle} */(key)]);if(result.minPixels>result.maxPixels)throw Error('Symbol minimum exceeds maximum size.');return Object.freeze(result);}
