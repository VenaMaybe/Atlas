// @ts-check
import {densityOf} from './densityOwnership.js';
import {createSelectionState} from './selectionState.js';
import {createDropdown} from '../libraries/blender-workspace/dropdown.js';
import {createGalaxyEditor} from './galaxyEditor.js';
import {createObjectPresentationEditor} from './objectPresentationEditor.js';
import {createAtlasOptionsEditor} from './atlasOptionsEditor.js';
import {createEntityProperties} from './entityProperties.js';
import {galaxyChildren,resolveGalaxyTarget,parseGalaxyTarget} from './galaxyTargets.js';
import {propertiesRecord} from './propertiesState.js';

/** One window composes inspectors for scene records, density children and shared assets.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @param {import('./atlasDocuments.js').AtlasDocuments} documents
 * @param {ReturnType<import('./mapTheme.js').createMapTheme>} theme
 * @param {import('./editorUI.js').PanelActions} actions
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createPropertiesEditor(session,documents,theme,actions){return {
    label:'Properties',icon:'',symbol:'edit_note',
    create(host,saved,context){
        host.classList.add('properties-editor');host.dataset.editorUi='';
        const state=propertiesRecord(saved),events=new AbortController();
        let following=state.followSelection!==false,target=typeof state.target==='string'?state.target:'';
        let variant=state.variant==='light'||state.variant==='dark'?state.variant:theme.get('atlas');
        const open=propertiesRecord(state.sections);
        const localSelection=createSelectionState(),localSession={...session,selection:localSelection};
        const toolbar=document.createElement('div');toolbar.className='properties-target';
        const select=document.createElement('select');select.setAttribute('aria-label','Properties target');
        const follow=document.createElement('input');follow.type='checkbox';follow.setAttribute('aria-label','Follow selection');
        const label=document.createElement('label');label.append(follow,'Follow selection');
        const pin=document.createElement('button');pin.type='button';pin.setAttribute('aria-label','Pin Properties target');
        toolbar.append(select,label,pin);host.append(toolbar);
        const dropdown=createDropdown(select);
        const title=document.createElement('h3'),scope=document.createElement('p'),body=document.createElement('div');
        scope.className='properties-scope';scope.setAttribute('role','status');body.className='properties-body';host.append(title,scope,body);
        /** @type {import('../libraries/blender-workspace/workspace.js').EditorInstance[]} */let children=[];
        let mounted='',asset=/** @type {import('../libraries/blender-workspace/workspace.js').EditorInstance|null} */(null),listKey='';
        let sectionEvents=new AbortController();
        /** @type {Array<{key:string,name:string}>} */let choices=[];
        const selectedTarget=()=>{const id=session.selection.getIds()[0];return id?(parseGalaxyTarget(id)?'galaxyPart:':'entity:')+id:'';};
        if(state.scope==='style'||state.scope==='material'){
            following=false;
            const atlas=session.store.getSnapshot().atlas;
            if(!target)target=state.scope+':'+(state.scope==='style'?atlas.activeStyleId:atlas.activeMaterialId??'builtin:watercolor');
        }else if(following)target=selectedTarget()||target;
        /** @param {string} next @param {boolean} [nextFollow] */
        function choose(next,nextFollow=false){target=next;following=nextFollow;render();context.changed();}
        /** @param {string} key @param {string} name @param {boolean} [initial] */
        function section(key,name,initial=false){
            const details=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('div');
            details.dataset.propertiesSection=key;details.open=typeof open[key]==='boolean'?/** @type {boolean} */(open[key]):initial;
            summary.textContent=name;details.append(summary,content);body.append(details);
            details.addEventListener('toggle',()=>{open[key]=details.open;context.changed();},{signal:sectionEvents.signal});
            return content;
        }
        /** @param {import('../libraries/blender-workspace/workspace.js').EditorDefinition} definition @param {HTMLElement} parent @param {import('../libraries/blender-workspace/types').Json} [childState] */
        function mount(definition,parent,childState={}){
            const header=document.createElement('div'),content=document.createElement('div');header.className='properties-section-header';parent.append(header,content);
            const instance=definition.create(content,childState,{...context,header,changed(){const s=propertiesRecord(asset?.save?.());if(s.variant==='dark'||s.variant==='light')variant=s.variant;context.changed();}});
            children.push(instance);return instance;
        }
        /** @param {HTMLElement} parent */
        function sharedLinks(parent){
            const help=document.createElement('p');help.textContent='Object appearance inherits the active atlas style. Local overrides affect this object; shared assets affect the atlas. Use Inherit in an override section to restore its shared settings.';parent.append(help);
            for(const [kind,label]of [['style','Edit shared atlas style'],['material','Edit shared density material']]){
                const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',()=>{const atlas=session.store.getSnapshot().atlas;choose(kind+':'+(kind==='style'?atlas.activeStyleId:atlas.activeMaterialId??'builtin:watercolor'));},{signal:sectionEvents.signal});parent.append(button);
            }
        }
        function render(){
            const project=session.store.getSnapshot();
            choices=[...session.store.getEntities().map(e=>({key:'entity:'+e.id,name:e.name+' — '+e.type})),
                ...project.celestialGroups.flatMap(g=>galaxyChildren(project,g.id).map(c=>({key:'galaxyPart:'+c.id,name:g.name+' / '+c.name}))),
                ...documents.list().filter(d=>d.key.startsWith('style:')||d.key.startsWith('material:')).map(d=>({key:d.key,name:(d.key.startsWith('style:')?'Atlas style: ':'Density material: ')+d.name}))];
            const nextList=JSON.stringify([choices,target]);
            if(nextList!==listKey){listKey=nextList;select.replaceChildren(new Option('Choose an object or shared asset',''));for(const item of choices)select.add(new Option(item.name,item.key));if(target&&!choices.some(c=>c.key===target))select.add(new Option('Missing target: '+target,target));select.value=target;dropdown.refresh();}
            follow.checked=following;pin.disabled=!target;pin.textContent=following?'Pin target':'Unpin target';pin.setAttribute('aria-pressed',String(!following));
            const kind=target.slice(0,target.indexOf(':')),id=target.slice(target.indexOf(':')+1),entity=kind==='entity'?session.store.getEntity(id):null,part=kind==='galaxyPart'?resolveGalaxyTarget(project,id):null;
            const exists=!!entity||!!part||(kind==='style'||kind==='material')&&choices.some(c=>c.key===target);
            title.textContent=entity?.name??part?.name??choices.find(c=>c.key===target)?.name??'Properties';
            const multi=following&&session.selection.getIds().length>1?` Showing the first of ${session.selection.getIds().length} selected items.`:'';
            scope.textContent=!target?'Select an object in the map or Scene Outliner, or choose a shared asset.':!exists?'This target was deleted. Choose another target or unpin to follow selection.':
                kind==='style'?'Shared atlas style — edits apply wherever this style is used.':kind==='material'?'Shared density material — edits affect the atlas wash wherever this material is used.':part?'Density child — edits change this child in its owning field.':`Object properties — appearance overrides apply to this object.${multi}`;
            const signature=JSON.stringify([target,exists,entity?.kind,entity?.type,!!(entity?.kind==='celestialGroup'&&densityOf(entity))]);
            if(signature===mounted)return;
            mounted=signature;
            sectionEvents.abort();sectionEvents=new AbortController();
            for(const child of children)child.dispose?.();children=[];asset=null;body.replaceChildren();
            localSelection.setIds(entity||part?[id]:[]);
            if(!exists)return;
            if(entity){
                const content=section('object','Object and position',true);children.push(createEntityProperties(content,session,id));
                if(entity.kind==='celestialGroup'||densityOf(entity))mount(createGalaxyEditor(localSession,documents,{embedded:true}),section('density','Density field',true),{ownerId:id});
                mount(createObjectPresentationEditor(documents,localSession,{embedded:true}),section('appearance','Appearance overrides'));
                sharedLinks(section('shared','Shared styles and materials'));
            }else if(part){
                mount(createGalaxyEditor(localSession,documents,{embedded:true}),section('density','Shape and density',true),{ownerId:part.owner.id});
                sharedLinks(section('shared','Shared styles and materials'));
            }else if(kind==='style'||kind==='material'){
                asset=mount(createAtlasOptionsEditor(kind,documents,session,theme,actions,{embedded:true,onTargetChange:next=>choose(next)}),section(kind,kind==='style'?'Atlas style':'Density material',true),{target,variant});
            }
        }
        select.addEventListener('change',()=>choose(select.value),{signal:events.signal});
        follow.addEventListener('change',()=>choose(follow.checked?selectedTarget():target,follow.checked),{signal:events.signal});
        pin.addEventListener('click',()=>choose(following?target:selectedTarget(),!following),{signal:events.signal});
        const unselect=session.selection.subscribe(()=>{if(following)choose(selectedTarget(),true);});
        const unstore=session.store.subscribe(render),unlist=documents.subscribe(render);
        render();
        return {
            save:()=>({target,followSelection:following,variant,sections:{...open}}),
            resize:(width,height)=>{for(const child of children)child.resize?.(width,height);},
            visibility:shown=>{for(const child of children)child.visibility?.(shown);},
            dispose(){events.abort();sectionEvents.abort();unselect();unstore();unlist();dropdown.dispose();for(const child of children)child.dispose?.();}
        };
    }
};}
