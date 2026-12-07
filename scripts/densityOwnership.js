// @ts-check
export {emptyDensityDefinition as emptyDensity} from '../libraries/galaxy/definition.js';
/** @typedef {import('../libraries/galaxy/definition.js').GalaxyDefinition} DensityDefinition */
/** Shared ownership adapter. Legacy galaxy storage remains readable without copying
 * a recipe into two authoritative locations.
 * @param {import('./projectData.js').CelestialEntity|null|undefined} group */
export const densityOf=group=>group?.density??(group?.kind==='celestialGroup'?group.galaxy:null)??null;
/** @param {import('./projectData.js').CelestialEntity} group @param {DensityDefinition} definition */
export function setDensity(group,definition){
    if(group.kind==='celestialGroup'&&group.galaxy!==undefined)group.galaxy=definition;
    else{group.density=definition;if(group.kind==='celestialObject'&&definition.field.components[0])group.name=definition.field.components[0].name;}
}
