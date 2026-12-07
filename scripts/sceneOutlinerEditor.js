// @ts-check
import {galaxyChildren} from './galaxyTargets.js';

/** A small shared-selection hierarchy; records remain owned by the scene/recipes.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createSceneOutlinerEditor(session){return {
    label:'Scene Outliner',icon:'',symbol:'account_tree',
    create(host){
        host.classList.add('scene-outliner');host.dataset.editorUi='';
        const tree=document.createElement('div');tree.className='scene-outliner-tree';
        tree.setAttribute('role','tree');tree.setAttribute('aria-label','Scene hierarchy');
        const empty=document.createElement('p');empty.textContent='Add objects to see the scene hierarchy.';
        host.append(tree,empty);
        /** @type {Map<string,HTMLButtonElement>} */const rows=new Map();
        let structure='';
        const events=new AbortController();
        tree.addEventListener('click',event=>{
            const row=event.target instanceof Element?event.target.closest('[data-scene-target]'):null;
            if(row instanceof HTMLButtonElement&&row.dataset.sceneTarget)session.selection.setIds([row.dataset.sceneTarget]);
        },{signal:events.signal});
        tree.addEventListener('keydown',event=>{
            if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
            const buttons=[...rows.values()],index=buttons.indexOf(/** @type {HTMLButtonElement} */(document.activeElement));
            const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,index+(event.key==='ArrowDown'?1:-1)));
            if(buttons[next]){event.preventDefault();buttons[next].focus();session.selection.setIds([buttons[next].dataset.sceneTarget??'']);}
        },{signal:events.signal});
        function selection(){
            const ids=new Set(session.selection.getIds());
            const first=ids.values().next().value;
            const focus=first&&rows.has(first)?first:rows.keys().next().value;
            for(const [id,row]of rows){row.setAttribute('aria-selected',String(ids.has(id)));row.tabIndex=id===focus?0:-1;}
        }
        function render(){
            const project=session.store.getSnapshot();
            const nodes=[...project.celestialGroups,...project.celestialObjects].map(entity=>({id:entity.id,name:entity.name,parentId:entity.parentGroupId}));
            for(const group of project.celestialGroups)nodes.push(...galaxyChildren(project,group.id));
            const next=JSON.stringify(nodes);
            if(next!==structure){
                structure=next;
                const focused=document.activeElement instanceof HTMLElement&&tree.contains(document.activeElement)?document.activeElement.dataset.sceneTarget:null;
                rows.clear();tree.replaceChildren();
                const ids=new Set(nodes.map(node=>node.id));
                /** @type {Map<string|null,typeof nodes>} */const children=new Map();
                for(const node of nodes){const parent=node.parentId&&ids.has(node.parentId)?node.parentId:null;const list=children.get(parent)??[];list.push(node);children.set(parent,list);}
                const visited=new Set();
                /** @param {string|null} parent @param {number} depth */
                function walk(parent,depth){for(const node of children.get(parent)??[]){
                    if(visited.has(node.id))continue;visited.add(node.id);
                    const row=document.createElement('button');row.type='button';row.textContent=node.name;
                    row.dataset.sceneTarget=node.id;row.setAttribute('role','treeitem');row.setAttribute('aria-level',String(depth));
                    row.style.paddingLeft=(8+(depth-1)*14)+'px';tree.append(row);rows.set(node.id,row);walk(node.id,depth+1);
                }}
                walk(null,1);empty.hidden=rows.size>0;
                if(focused)rows.get(focused)?.focus();
            }
            selection();
        }
        const unstore=session.store.subscribe(render),unselect=session.selection.subscribe(selection);render();
        return {dispose(){events.abort();unstore();unselect();}};
    }
};}
