// @ts-check
import {readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {replacePart} from '../libraries/galaxy/authoring.js';
import {resolveGalaxyTarget} from './galaxyTargets.js';
/** @param {string} key */
export const isGalaxyDocument=key=>key.startsWith('galaxy:')||key.startsWith('galaxyPart:');
/** @param {import('./projectData.js').Project} project @param {string} key @returns {Record<string,unknown>|null} */
export function readGalaxyDocument(project,key){
    const id=key.slice(key.indexOf(':')+1);
    if(key.startsWith('galaxy:')){const owner=project.celestialGroups.find(g=>g.id===id);return owner?.galaxy?{schemaVersion:1,galaxyId:id,definition:owner.galaxy}:null;}
    const target=resolveGalaxyTarget(project,id);if(!target)return null;const channels=target.recipe.channels,binding=target.part.kind==='component'&&channels&&channels.mode!=='legacy'?channels.bindings.find(b=>b.componentId===target.part.id):null;
    return {schemaVersion:1,targetId:id,value:target.value,...(binding?{binding}:{})};
}
/** @param {import('./projectData.js').Project} project @param {string} key @param {Record<string,unknown>} doc */
export function patchGalaxyDocument(project,key,doc){
    if(doc.schemaVersion!==1)throw Error('schemaVersion must be 1.');const id=key.slice(key.indexOf(':')+1),next=structuredClone(project);
    if(key.startsWith('galaxy:')){if(doc.galaxyId!==id||Object.keys(doc).some(k=>!['schemaVersion','galaxyId','definition'].includes(k)))throw Error('Galaxy document identity is immutable.');const owner=next.celestialGroups.find(g=>g.id===id);if(!owner?.galaxy)throw Error('Galaxy was deleted.');owner.galaxy=readGalaxyDefinition(doc.definition);}
    else{if(doc.targetId!==id||Object.keys(doc).some(k=>!['schemaVersion','targetId','value','binding'].includes(k)))throw Error('Galaxy child document identity is immutable.');const t=resolveGalaxyTarget(next,id);if(!t)throw Error('Galaxy child was deleted.');const owner=next.celestialGroups.find(g=>g.id===t.owner.id);if(owner)owner.galaxy=replacePart(t.recipe,t.part,doc.value,doc.binding);}
    return next;
}
