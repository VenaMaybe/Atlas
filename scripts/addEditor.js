// @ts-check
import {galaxyAddKinds,galaxyPartDragType} from './galaxyAuthoring.js';
import {parseGalaxyTarget} from './galaxyTargets.js';
import {createTileShelf,createTileOption} from '../libraries/ui/tilePalette.js';
import {objectPalettePreview,galaxyPaletteItems,galaxyPalettePreview} from './palettePreviews.js';
export const paletteDragType = 'application/x-starmap-object';
/** @type {{type: import('./projectData.js').PlacementType, label: string}[]} */
export const paletteItems = [
    { type: 'celestialGroup', label: 'Celestial group / system' },
    { type: 'galaxy', label: 'Galaxy' },
    { type: 'star', label: 'Star' },
    { type: 'planet', label: 'Planet / rogue planet' },
    { type: 'moon', label: 'Moon' },
    { type: 'brownDwarf', label: 'Brown dwarf' },
    { type: 'smallBody', label: 'Small body' },
    { type: 'label', label: 'Label' },
    { type: 'other', label: 'Other object' }
];

/** The palette chooses a shared tool; it never owns scene objects.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition}
 */
export function createAddEditor(session) {
    return { label: 'Add', icon: '+', symbol: 'add',
        create(host) {
            host.classList.add('add-editor');
            host.dataset.editorUi = '';
            const events = new AbortController();
            const shelf = createTileShelf('Objects to add', 'add-shelf');
            const hint = document.createElement('p');
            hint.className = 'add-hint'; hint.setAttribute('role', 'status');
            const instructions = document.createElement('p');
            instructions.className = 'add-instructions';
            instructions.textContent = 'Drag an item onto a map, or choose one and hold right mouse to place. For density shapes, drag right/left to resize. Scroll for height; Shift gives fine control. Release to place; Escape cancels.';
            host.append(shelf, hint, instructions);
            const operationRow=document.createElement('label');operationRow.className='add-operation-target';
            const galaxyOwner=document.createElement('select');galaxyOwner.setAttribute('aria-label','Operation target');operationRow.append('Operation target ',galaxyOwner);
            const galaxyHint=document.createElement('p');galaxyHint.className='add-instructions';host.append(operationRow,galaxyHint);
            const currentParent=()=>{const id=session.context.focusGroupId;return id&&session.store.getEntity(id)?.kind==='celestialGroup'?id:'';};
            const buttons=galaxyAddKinds.filter(kind=>kind!=='group').map(kind=>{const label=galaxyPaletteItems[kind]?.label??kind,b=createTileOption({label,preview:galaxyPalettePreview(kind),title:`Choose ${label}; hold right mouse to place, drag to resize, scroll for height. Shift gives fine control.`,className:'galaxy-add-object'});b.dataset.galaxyAdd=kind;
                b.addEventListener('click',()=>{try{session.toolState.set('interact');session.commands.cancelPendingPlacement();session.galaxyAuthoring.choosePlacement(kind,currentParent(),galaxyOwner.value||null);hint.textContent=`${kind} ready: hold right mouse; drag right/left to resize, scroll for height.`;}catch(error){hint.textContent=String(error);}},{signal:events.signal});
                b.addEventListener('dragstart',event=>{if(!event.dataTransfer){event.preventDefault();return;}event.dataTransfer.setData(galaxyPartDragType,JSON.stringify({kind,owner:currentParent(),target:galaxyOwner.value||null}));event.dataTransfer.effectAllowed='copy';},{signal:events.signal});return b;});
            let lastSelection='';
            function renderGalaxy(){const selected=session.selection.getIds()[0]??'',p=session.store.getSnapshot(),targets=[...p.celestialGroups,...p.celestialObjects.filter(o=>o.density&&o.densityTarget===undefined)];let id=galaxyOwner.value;
                if(selected!==lastSelection){lastSelection=selected;id=targets.some(e=>e.id===selected)?selected:parseGalaxyTarget(selected)?.galaxyId??currentParent();}
                galaxyOwner.replaceChildren(new Option('Whole scene',''));for(const g of targets)galaxyOwner.add(new Option(g.name,g.id));galaxyOwner.value=targets.some(g=>g.id===id)?id:'';
                const parent=currentParent();galaxyHint.textContent=parent?'Placing inside '+session.store.getEntity(parent)?.name+'.':'Placing at scene root.';operationRow.hidden=!['void','add','carve','noise','warp','mask','brush'].includes(session.galaxyAuthoring.pending()?.kind??'');
                for(const b of buttons){b.disabled=false;b.setAttribute('aria-pressed',String(session.galaxyAuthoring.pending()?.kind===b.dataset.galaxyAdd));}}
            galaxyOwner.addEventListener('change',()=>{const pending=session.galaxyAuthoring.pending();if(pending)session.galaxyAuthoring.choosePlacement(pending.kind,currentParent(),galaxyOwner.value||null);},{signal:events.signal});
            const unGalaxy=[session.store.subscribe(renderGalaxy),session.selection.subscribe(renderGalaxy),session.galaxyAuthoring.subscribe(()=>{renderGalaxy();render();}),session.context.subscribe(renderGalaxy)];renderGalaxy();
            function render() {
                const chosen = session.toolState.get() !== 'interact' || session.commands.getPendingPlacementId() || session.galaxyAuthoring.pending() ? null : session.commands.getPlacementType();
                for (const button of shelf.querySelectorAll('button')) {
                    if(!button.dataset.placementType)continue;
                    button.setAttribute('aria-pressed', String(button.dataset.placementType === chosen));
                }
                const item = paletteItems.find(item => item.type === chosen);
                const pending=session.galaxyAuthoring.pending();hint.textContent=pending?`${galaxyPaletteItems[pending.kind]?.label??pending.kind} ready to place`:item?`${item.label} ready to place${item.type==='galaxy'?' - Press F after placing to frame it':''}`:'Choose an object to place';
            }
            /** @param {import('./projectData.js').PlacementType} type */
            function choose(type) {
                try {
                    session.commands.requireIdle();
                    session.commands.cancelPendingPlacement();
                    session.commands.setPlacementType(type);
                    return true;
                } catch (error) {
                    hint.textContent = error instanceof Error ? error.message : String(error);
                    return false;
                }
            }
            for (const item of paletteItems) {
                const button = createTileOption({label:item.label,preview:objectPalettePreview(item.type),className:'add-object',title:`Choose ${item.label} for right-click placement, or drag onto a map`});
                button.dataset.placementType = item.type;
                shelf.append(button);
                button.addEventListener('click', () => choose(item.type), { signal: events.signal });
                button.addEventListener('dragstart', event => {
                    if (!event.dataTransfer || !choose(item.type)) { event.preventDefault(); return; }
                    event.dataTransfer.setData(paletteDragType, item.type);
                    event.dataTransfer.effectAllowed = 'copy';
                }, { signal: events.signal });
            }
            shelf.append(...buttons);
            const unsubscribe = session.commands.subscribePlacement(render);
            const unsubscribeTool = session.toolState.subscribe(render);
            render();
            return { dispose() { events.abort(); unsubscribe(); unsubscribeTool();for(const u of unGalaxy)u(); } };
        }
    };
}
