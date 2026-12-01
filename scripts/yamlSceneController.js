// @ts-check
import { createYAMLDocument } from './yamlDocument.js';
import { createYAMLDocumentView } from './yamlDocumentView.js';
import { placementBehavior } from './entityPlacement.js';
import { isEntityPlaced } from './celestialScene.js';
import { getElement, getButton } from './uiElements.js';

/** Connect the document, shared transactions, and the existing placement tool.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./history.js').History} options.history
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 */
export function createYAMLSceneController({ store, history, selection, commands, actions }) {
    const events = new AbortController();
    const list = getElement('unplaced-list');
    const documentModel = createYAMLDocument({ store, history, selection, commands });
    const view = createYAMLDocumentView(document, documentModel, selection, actions);
    function render() {
        const project = store.getSnapshot();
        const entities = store.getEntities();
        const pendingId = commands.getPendingPlacementId();
        const pending = pendingId ? store.getEntity(pendingId) : null;
        getElement('placement-pending').textContent = pending ? `Placing ${pending.name}. Hold right click in a view, scroll for height, and release. Escape cancels.` : '';
        getButton('cancel-pending').hidden = !pending;
        const move = getButton('move-selected');
        const selected = selection.getIds().length === 1 ? store.getEntity(selection.getIds()[0]) : null;
        move.disabled = !selected || placementBehavior(selected) !== 'manual';
        list.replaceChildren();
        let count = 0;
        /** @param {string | null} parent @param {number} depth */
        function addChildren(parent, depth) {
            for (const entity of entities.filter(entity => entity.parentGroupId === parent)) {
                if (placementBehavior(entity) === 'manual' && !isEntityPlaced(project, entity.id)) {
                    count++;
                    const row = document.createElement('div');
                    row.style.paddingLeft = `${depth * 16}px`;
                    const choose = document.createElement('button');
                    choose.type = 'button'; choose.textContent = entity.name;
                    choose.addEventListener('click', () => selection.setIds([entity.id]), { signal: events.signal });
                    const place = document.createElement('button');
                    place.type = 'button'; place.textContent = 'Place';
                    place.disabled = !!entity.parentGroupId && !isEntityPlaced(project, entity.parentGroupId);
                    place.title = place.disabled ? 'Place its parent first.' : 'Place using the right-click tool.';
                    place.addEventListener('click', () => actions.run(() => commands.beginPlacement(entity.id)), { signal: events.signal });
                    row.append(choose, ' ', place, place.disabled ? ' — place parent first' : '');
                    list.append(row);
                }
                addChildren(entity.id, depth + 1);
            }
        }
        addChildren(null, 0);
        if (!count) list.textContent = entities.length ? 'All objects are placed.' : 'Write or open a Locations outline in YAML to begin.';
    }
    getButton('cancel-pending').addEventListener('click', commands.cancelPendingPlacement, { signal: events.signal });
    getButton('move-selected').addEventListener('click', () => actions.run(() => {
        const [id] = selection.getIds();
        if (id) commands.beginPlacement(id);
    }), { signal: events.signal });
    window.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !(event.target instanceof Element && event.target.closest('input,textarea,[contenteditable]'))) commands.cancelPendingPlacement();
    }, { signal: events.signal });
    const unsubscribeStore = store.subscribe(render);
    const unsubscribeSelection = selection.subscribe(render);
    const unsubscribePlacement = commands.subscribePlacement(render);
    render();
    return { hasDraft: documentModel.hasDraft, flush: documentModel.flush, dispose() {
        events.abort(); unsubscribeStore(); unsubscribeSelection(); unsubscribePlacement();
        view.dispose(); documentModel.dispose();
    } };
}
