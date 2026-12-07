// @ts-check
import {readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {replacePart} from '../libraries/galaxy/authoring.js';
import {resolveGalaxyTarget} from './galaxyTargets.js';
import {densityOf,setDensity} from './densityOwnership.js';
/** @param {string} key */
export const isGalaxyDocument=key=>key.startsWith('galaxy:')||key.startsWith('galaxyPart:');
/** @param {import('./projectData.js').Project} project @param {string} key @returns {Record<string,unknown>|null} */
export function readGalaxyDocument(project,key){
    const id=key.slice(key.indexOf(':')+1);
    if(key.startsWith('galaxy:')){const definition=densityOf([...project.celestialGroups,...project.celestialObjects].find(g=>g.id===id));return definition?{schemaVersion:1,galaxyId:id,definition}:null;}
    const target=resolveGalaxyTarget(project,id);if(!target)return null;const channels=target.recipe.channels,binding=target.part.kind==='component'&&channels&&channels.mode!=='legacy'?channels.bindings.find(b=>b.componentId===target.part.id):null;
    return {schemaVersion:1,targetId:id,value:target.value,...(target.native?{fieldUnitLy:target.recipe.fieldUnitLy,...(target.owner.kind==='celestialObject'&&target.owner.densityTarget!==undefined?{scope:target.owner.densityTarget}:{})}:{}),...(binding?{binding}:{})};
}
/** @param {import('./projectData.js').Project} project @param {string} key @param {Record<string,unknown>} doc */
export function patchGalaxyDocument(project,key,doc){
    if(doc.schemaVersion!==1)throw Error('schemaVersion must be 1.');const id=key.slice(key.indexOf(':')+1),next=structuredClone(project);
    if(key.startsWith('galaxy:')){if(doc.galaxyId!==id||Object.keys(doc).some(k=>!['schemaVersion','galaxyId','definition'].includes(k)))throw Error('Density document identity is immutable.');const owner=[...next.celestialGroups,...next.celestialObjects].find(g=>g.id===id);if(!owner||!densityOf(owner))throw Error('Density owner was deleted.');setDensity(owner,readGalaxyDefinition(doc.definition));}
    else{if(doc.targetId!==id||Object.keys(doc).some(k=>!['schemaVersion','targetId','value','binding',...(resolveGalaxyTarget(next,id)?.native?['fieldUnitLy','scope']:[])].includes(k)))throw Error('Density child document identity is immutable.');const t=resolveGalaxyTarget(next,id);if(!t)throw Error('Density child was deleted.');const owner=[...next.celestialGroups,...next.celestialObjects].find(g=>g.id===t.owner.id);if(owner){const definition=replacePart(t.recipe,t.part,doc.value,doc.binding);if(t.native){definition.fieldUnitLy=/** @type {number} */(doc.fieldUnitLy);if(owner.kind==='celestialObject'&&owner.densityTarget!==undefined)owner.densityTarget=/** @type {string|null} */(doc.scope);}setDensity(owner,readGalaxyDefinition(definition));}}
    return next;
}
