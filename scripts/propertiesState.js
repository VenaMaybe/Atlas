// @ts-check
import {allAreas,readLayout} from '../libraries/blender-workspace/layout.js';

export const legacyPropertiesEditors=['galaxy','objectPresentation','atlasStyle','material'];
/** @param {unknown} value @returns {Record<string,import('../libraries/blender-workspace/types').Json>} */
export function propertiesRecord(value){return value&&typeof value==='object'&&!Array.isArray(value)?/** @type {Record<string,import('../libraries/blender-workspace/types').Json>} */(value):{};}
/** Retain old targets and variants while replacing the editor type.
 * @param {string} editor @param {unknown} saved
 * @returns {Record<string,import('../libraries/blender-workspace/types').Json>} */
export function legacyPropertiesState(editor,saved){
    const state=propertiesRecord(saved);
    if(editor==='atlasStyle'||editor==='material')return {...state,scope:editor==='atlasStyle'?'style':'material',followSelection:false};
    return {...state,target:editor==='galaxy'&&typeof state.ownerId==='string'?'entity:'+state.ownerId:'',followSelection:true,sections:editor==='objectPresentation'?{appearance:true,object:false}:{density:true}};
}
/** @param {import('../libraries/blender-workspace/windows.js').OpenEditorRequest} request */
export function migratePropertiesRequest(request){return legacyPropertiesEditors.includes(request.editor)?{...request,editor:'properties',state:legacyPropertiesState(request.editor,request.state)}:request;}
/** Pure, idempotent migration of tiled/floating tabs and dormant editor settings.
 * @param {unknown} value */
export function migratePropertiesLayout(value){
    const layout=readLayout(value);
    for(const area of allAreas(layout)){
        for(const tab of area.tabs??[area]){
            if(legacyPropertiesEditors.includes(tab.editor)){
                tab.states.properties=legacyPropertiesState(tab.editor,tab.states[tab.editor]);
                if('title' in tab&&typeof tab.title==='string'&&['Galaxy editor','Object presentation','Atlas Style','Galaxy appearance'].includes(tab.title))tab.title='Properties';
                tab.editor='properties';
            }
            for(const old of legacyPropertiesEditors)delete tab.states[old];
        }
        const active=area.tabs?.find(tab=>tab.id===area.activeTab);
        if(active){area.editor=active.editor;area.states=active.states;}
    }
    return layout;
}
