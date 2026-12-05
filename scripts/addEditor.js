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
            instructions.textContent = 'Drag an item onto a map, or choose an item and hold the right mouse button in a map. Scroll to adjust depth, then release to place. Escape cancels the placement.';
            host.append(shelf, hint, instructions);
            const galaxyShelf=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Galaxy children';galaxyShelf.append(legend);
            const galaxyOwner=document.createElement('select');galaxyOwner.setAttribute('aria-label','Owning Galaxy');galaxyShelf.append(galaxyOwner);
            const galaxyHint=document.createElement('p');galaxyHint.textContent='Choose an owner, then a shape or operation for right-click placement. Drag onto a map to place directly. The selected field group/component supplies the local scope.';galaxyShelf.append(galaxyHint);host.append(galaxyShelf);
            const galaxyTiles=createTileShelf('Galaxy shapes and operations','galaxy-add-shelf');galaxyShelf.append(galaxyTiles);
            const buttons=galaxyAddKinds.map(kind=>{const label=galaxyPaletteItems[kind]?.label??kind,b=createTileOption({label,preview:galaxyPalettePreview(kind),title:`Choose ${label} for right-click placement, or drag onto a map`,className:'galaxy-add-object'});b.dataset.galaxyAdd=kind;galaxyTiles.append(b);
                const chosenOwner=()=>{const id=session.selection.getIds()[0],part=parseGalaxyTarget(id??'');return part?.galaxyId===galaxyOwner.value?id:galaxyOwner.value;};
                b.addEventListener('click',()=>{try{session.toolState.set('interact');session.commands.cancelPendingPlacement();session.galaxyAuthoring.choosePlacement(kind,chosenOwner());hint.textContent=`${kind} ready to place in selected Galaxy`;}catch(error){hint.textContent=String(error);}},{signal:events.signal});
                b.addEventListener('dragstart',event=>{if(!event.dataTransfer||!galaxyOwner.value){event.preventDefault();return;}event.dataTransfer.setData(galaxyPartDragType,JSON.stringify({kind,owner:chosenOwner()}));event.dataTransfer.effectAllowed='copy';},{signal:events.signal});return b;});
            function renderGalaxy(){const selected=session.selection.getIds()[0],id=parseGalaxyTarget(selected??'')?.galaxyId??selected,previous=galaxyOwner.value,groups=session.store.getSnapshot().celestialGroups.filter(g=>g.galaxy);galaxyOwner.replaceChildren(new Option('Choose owning Galaxy',''));for(const g of groups)galaxyOwner.add(new Option(g.name,g.id));galaxyOwner.value=groups.some(g=>g.id===id)?id:groups.some(g=>g.id===previous)?previous:groups[0]?.id??'';for(const b of buttons){b.disabled=!galaxyOwner.value;b.setAttribute('aria-pressed',String(session.galaxyAuthoring.pending()?.kind===b.dataset.galaxyAdd));}}
            galaxyOwner.addEventListener('change',()=>session.galaxyAuthoring.cancelPlacement(),{signal:events.signal});
            const unGalaxy=[session.store.subscribe(renderGalaxy),session.selection.subscribe(renderGalaxy),session.galaxyAuthoring.subscribe(renderGalaxy)];renderGalaxy();
            function render() {
                const chosen = session.toolState.get() !== 'interact' || session.commands.getPendingPlacementId() ? null : session.commands.getPlacementType();
                for (const button of shelf.querySelectorAll('button')) {
                    button.setAttribute('aria-pressed', String(button.dataset.placementType === chosen));
                }
                const item = paletteItems.find(item => item.type === chosen);
                hint.textContent = item ? `${item.label} ready to place${item.type === 'galaxy' ? ' · Press F after placing to frame it' : ''}` : 'Choose an object to place';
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
            const unsubscribe = session.commands.subscribePlacement(render);
            const unsubscribeTool = session.toolState.subscribe(render);
            render();
            return { dispose() { events.abort(); unsubscribe(); unsubscribeTool();for(const u of unGalaxy)u(); } };
        }
    };
}
