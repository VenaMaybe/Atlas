// @ts-check
import {symbolCategories,resolveSymbolSize} from './symbols.js';
/** Legend records are drawing inputs, not independent copies of symbol art.
 * @param {(type:string)=>import('./symbols.js').SymbolStyle|null} resolve */
export function symbolKey(resolve){return symbolCategories.filter(type=>type!=='default').map(type=>({type,style:resolve(type)}));}
/** Policy scales declare their input and reuse the map's transfer/clamp/fallback function.
 * @param {import('./symbols.js').SymbolStyle} style */
export function sizeKey(style){return [.25,1,4,16].map(value=>{
 const inputs={physicalDiameter:value,luminosityW:style.referenceLuminosityW*value,bandLuminosityW:style.referenceLuminosityW*value,band:style.band,observerDistanceM:Math.sqrt(style.referenceLuminosityW/(4*Math.PI*style.referenceFluxWm2*value)),context:{zoom:value}};
 const sampleStyle=style.sizing==='screen'?{...style,sizePixels:8*Math.sqrt(value)}:style.sizing==='world'?{...style,worldDiameter:value}:style;
 const label=style.sizing==='luminosity'?`${value} × reference luminosity`:style.sizing==='apparent'?`${value} × reference flux`:style.sizing==='authored'?`expression at zoom ${value}`:['physical','blend','world'].includes(style.sizing)?`${value} root units`: `${8*Math.sqrt(value)} px`;
 return {label,inputs,style:sampleStyle,size:resolveSymbolSize(sampleStyle,1,inputs)};
});}
