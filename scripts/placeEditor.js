// @ts-check
import { getUnplacedItems } from './unplacedItems.js';
export const existingEntityDragType = 'application/x-starmap-unplaced';

/** Place existing YAML records using shared commands and history.
 * @param {ReturnType<import('./mapScene.js').createMapScene>} session
 * @returns {import('../libraries/blender-workspace/workspace.js').EditorDefinition} */
export function createPlaceEditor(session) {
    return { label: 'Place', icon: '', symbol: 'move_to_inbox',
        create(host) {
            host.classList.add('add-editor', 'place-editor'); host.dataset.editorUi = '';
            const events = new AbortController();
            const shelf = document.createElement('div'); shelf.className = 'add-shelf place-shelf'; shelf.setAttribute('aria-label', 'Unplaced YAML items');
            const empty = document.createElement('p'); empty.className = 'place-empty';
            const hint = document.createElement('p'); hint.className = 'add-hint'; hint.setAttribute('role', 'status');
            const instructions = document.createElement('p'); instructions.className = 'add-instructions';
            instructions.textContent = 'Choose an item to enter and frame its parent, then hold right mouse in a map, scroll for depth, and release to place. Drag a tile onto a map to place without reframing. Place parents before their children. Escape cancels.';
            const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'place-cancel'; cancel.textContent = 'Cancel placement';
            cancel.addEventListener('click', session.commands.cancelPendingPlacement, { signal: events.signal });
            host.append(shelf, empty, hint, cancel, instructions);
            function renderSelection() {
                const id = session.commands.getPendingPlacementId(), entity = id ? session.store.getEntity(id) : null;
                for (const button of shelf.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.placeId === id));
                hint.textContent = entity ? `${entity.name} ready to place` : 'Choose an unplaced item'; cancel.hidden = !entity;
            }
            /** @param {string} id @param {boolean} frameParent */
            function choose(id, frameParent) {
                try { session.commands.beginPlacement(id, { frameParent }); return true; }
                catch (error) { hint.textContent = error instanceof Error ? error.message : String(error); return false; }
            }
            function renderItems() {
                const items = getUnplacedItems(session.store.getSnapshot()); shelf.replaceChildren();
                empty.hidden = items.length > 0;
                empty.textContent = session.store.getEntities().length ? 'All items are placed.' : 'Write or open a Locations outline in YAML to begin.';
                for (const { entity, parent, path, blocked, blocker } of items) {
                    const type = entity.kind === 'celestialGroup' ? entity.type === 'galaxy' ? 'galaxy' : 'celestialGroup' : entity.type;
                    const button = document.createElement('button'); button.type = 'button'; button.className = 'add-object place-object';
                    button.dataset.placeId = entity.id; button.disabled = blocked; button.draggable = !blocked;
                    button.title = blocked ? `Place ${(blocker ?? parent)?.name} first.` : `Place ${entity.name}${path ? ` in ${path}` : ' in the scene'}`;
                    const preview = document.createElement('span'); preview.className = `add-object-preview add-${type}-preview`; preview.setAttribute('aria-hidden', 'true');
                    if (type === 'label') preview.textContent = 'Aa'; if (type === 'other') preview.textContent = '?';
                    const name = document.createElement('span'); name.textContent = entity.name;
                    const location = document.createElement('span'); location.className = 'place-parent'; location.textContent = blocked ? `Place ${(blocker ?? parent)?.name} first` : path || 'Scene';
                    button.append(preview, name, location); shelf.append(button);
                    // Listeners belong to each tile and are released when the tile is removed.
                    button.addEventListener('click', () => choose(entity.id, true));
                    button.addEventListener('dragstart', event => {
                        if (!event.dataTransfer || !choose(entity.id, false)) { event.preventDefault(); return; }
                        event.dataTransfer.setData(existingEntityDragType, entity.id); event.dataTransfer.effectAllowed = 'move';
                    });
                    button.addEventListener('dragend', () => {
                        if (session.commands.getPendingPlacementId() === entity.id) session.commands.cancelPendingPlacement();
                    });
                }
                renderSelection();
            }
            const unsubscribers = [session.store.subscribe(renderItems), session.commands.subscribePlacement(renderSelection)]; renderItems();
            return { dispose() { events.abort(); for (const unsubscribe of unsubscribers) unsubscribe(); } };
        }
    };
}
