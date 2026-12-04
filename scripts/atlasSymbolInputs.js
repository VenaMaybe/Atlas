// @ts-check
import {convertDistance} from './units.js';
/** Units and observer positions belong to the host, not the symbol library.
 * @param {import('./projectData.js').CelestialEntity} entity
 * @param {import('./projectData.js').Position} position
 * @param {string} rootUnit
 * @param {import('./views.js').View} view
 * @param {import('../libraries/atlas/symbols.js').SymbolStyle} style
 * @param {import('../libraries/atlas/typography.js').Designations|undefined} metadata
 * @param {(id:string)=>import('./projectData.js').Position|null} observerPosition
 * @returns {import('../libraries/atlas/symbols.js').SizeInputs} */
export function atlasSymbolInputs(entity,position,rootUnit,view,style,metadata,observerPosition){
 const properties=entity.kind==='celestialObject'?entity.properties:null;
 const observer=style.observer==='camera'?view.camera.position:style.observer==='entity'?observerPosition(style.observerEntityId):{x:style.observerX,y:style.observerY,z:style.observerZ};
 return {physicalDiameter:properties&&properties.radiusKm!==null?convertDistance(2*properties.radiusKm,'km',rootUnit):null,luminosityW:properties?.luminosityW??null,band:metadata?.band,bandLuminosityW:metadata?.bandLuminosityW,extinctionMag:metadata?.extinctionMag??0,observerDistanceM:observer?convertDistance(Math.hypot(position.x-observer.x,position.y-observer.y,position.z-observer.z),rootUnit,'km')*1000:null,context:{entity,zoom:view.camera.zoom}};
}
