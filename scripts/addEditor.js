// @ts-check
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
            const shelf = document.createElement('div');
            shelf.className = 'add-shelf';
            shelf.setAttribute('aria-label', 'Objects to add');
            const hint = document.createElement('p');
            hint.className = 'add-hint'; hint.setAttribute('role', 'status');
            const instructions = document.createElement('p');
            instructions.className = 'add-instructions';
            instructions.textContent = 'Drag an item onto a map, or choose an item and hold the right mouse button in a map. Scroll to adjust depth, then release to place. Escape cancels the placement.';
            host.append(shelf, hint, instructions);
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
                const button = document.createElement('button');
                button.type = 'button'; button.className = 'add-object'; button.draggable = true;
                button.dataset.placementType = item.type;
                button.title = `Choose ${item.label} for right-click placement, or drag onto a map`;
                const preview = document.createElement('span');
                preview.className = `add-object-preview add-${item.type}-preview`;
                preview.setAttribute('aria-hidden', 'true');
                if (item.type === 'label') preview.textContent = 'Aa';
                if (item.type === 'other') preview.textContent = '?';
                const label = document.createElement('span'); label.textContent = item.label;
                button.append(preview, label); shelf.append(button);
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
            return { dispose() { events.abort(); unsubscribe(); unsubscribeTool(); } };
        }
    };
}
