// @ts-check
import { formatSceneYAML } from "./yamlFormat.js";
import { createYAMLEditor } from "./yamlEditor.js";
import { projectFromOutline, synchronizeOutline, exportSceneYAML, createOutlineTracker, OutlineMatchError } from "./sceneOutline.js";
import { placementBehavior } from "./entityPlacement.js";
import { isEntityPlaced } from "./celestialScene.js";
import { getElement, getButton } from "./uiElements.js";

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
    const status = getElement('yaml-scene-status');
    const list = getElement('unplaced-list');
    let timer = 0;
    let dirty = false;
    let applying = false;
    let editBatch = 0;
    let lastEdit = 0;
    let tracker = createOutlineTracker('', []);
    /** @type {Map<string, string | null>} */
    const matchChoices = new Map();
    const matchPanel = getElement('yaml-match');
    const editor = createYAMLEditor({
        onChange(delta) {
            tracker.change(delta, editor.getText());
            matchChoices.clear(); matchPanel.hidden = true;
            dirty = true;
            if (Date.now() - lastEdit > 1500) editBatch++;
            lastEdit = Date.now();
            status.textContent = 'Editing…';
            clearTimeout(timer);
            timer = window.setTimeout(applyDraft, 350);
        },
        onBlur() { if (dirty) applyDraft(); },
        undo() {
            if (dirty && !applyDraft()) { restoreText(); return; }
            actions.run(commands.undo);
        },
        redo() { if (!dirty || applyDraft()) actions.run(commands.redo); },
        format() {
            actions.run(() => {
                if (dirty && !applyDraft()) return;
                commands.requireIdle();
                history.execute('format scene YAML', () => {
                    const snapshot = store.getSnapshot();
                    snapshot.sceneYAML = formatSceneYAML(snapshot.sceneYAML ?? '');
                    store.restoreSnapshot(snapshot);
                });
            });
        }
    });

    function restoreText() {
        clearTimeout(timer); dirty = false;
        const snapshot = store.getSnapshot();
        editor.setText(snapshot.sceneYAML ?? '');
        tracker = createOutlineTracker(snapshot.sceneYAML ?? '', snapshot.sceneBindings ?? []);
        matchChoices.clear(); matchPanel.hidden = true;
        status.textContent = 'Scene is up to date.';
    }
    function applyDraft() {
        clearTimeout(timer);
        if (!dirty) return true;
        try {
            commands.requireIdle();
            const next = projectFromOutline(editor.getText(), store.getSnapshot(), tracker.hints(), matchChoices);
            applying = true;
            history.execute('edit scene YAML', () => {
                store.restoreSnapshot(next);
                selection.setIds(selection.getIds().filter(id => store.getEntity(id)));
            }, `yaml:${editBatch}`);
            commands.cancelPendingPlacement();
            restoreText();
            return true;
        } catch (error) {
            if (error instanceof OutlineMatchError) showMatch(error);
            status.textContent = `Scene paused — ${error instanceof Error ? error.message : String(error)} The last valid scene is still shown.`;
            return false;
        } finally { applying = false; }
    }

    // Run before history takes its "after" snapshot, so map and YAML undo together.
    const unsubscribeCommit = history.beforeCommit(() => {
        if (applying) return;
        if (dirty) throw new Error('Finish or undo the incomplete YAML before editing the map.');
        const snapshot = store.getSnapshot();
        store.restoreSnapshot(synchronizeOutline(snapshot));
    });
    const unsubscribeHistory = history.subscribe(() => {
        // Opening an older JSON project also needs a readable outline.
        const snapshot = store.getSnapshot();
        if (snapshot.sceneBindings === undefined) store.restoreSnapshot(synchronizeOutline(snapshot));
        restoreText(); render();
    });

    /** @param {OutlineMatchError} error */
    function showMatch(error) {
        matchPanel.replaceChildren(); matchPanel.hidden = false;
        const prompt = document.createElement('p'); prompt.textContent = error.message;
        const choice = document.createElement('select');
        choice.setAttribute('aria-label', 'Match outline entry to existing object');
        choice.add(new Option('Choose an existing object, or create a new one', ''));
        choice.add(new Option('New object (unplaced)', '__new__'));
        for (const candidate of error.candidates) choice.add(new Option(`${candidate.name} (${candidate.id.slice(0,8)})`, candidate.id));
        choice.addEventListener('change', () => {
            if (choice.value && choice.value !== '__new__') selection.setIds([choice.value]);
        }, { signal: events.signal });
        const confirm = document.createElement('button'); confirm.type = 'button'; confirm.textContent = 'Use this match';
        confirm.addEventListener('click', () => {
            if (!choice.value) return;
            matchChoices.set(error.path, choice.value === '__new__' ? null : choice.value);
            matchPanel.hidden = true; applyDraft();
        }, { signal: events.signal });
        matchPanel.append(prompt, choice, confirm);
    }
    getButton('yaml-export-scene').addEventListener('click', () => actions.run(() => {
        if (dirty && !applyDraft()) return;
        const text = exportSceneYAML(store.getSnapshot());
        const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }));
        const link = document.createElement('a');
        link.href = url; link.download = 'worldbuilding-with-placement.yaml'; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }), { signal: events.signal });

    getButton('yaml-copy-scene').addEventListener('click', async () => {
        try {
            if (dirty && !applyDraft()) return;
            const text = exportSceneYAML(store.getSnapshot());
            if (navigator.clipboard) await navigator.clipboard.writeText(text);
            else {
                const temporary = document.createElement('textarea');
                temporary.value = text;
                document.body.append(temporary);
                try {
                    temporary.select();
                    if (!document.execCommand('copy')) throw new Error('Could not copy YAML to the clipboard.');
                } finally { temporary.remove(); }
            }
            status.textContent = 'YAML with placement data copied.';
        } catch (error) { actions.reportError(error); }
    }, { signal: events.signal });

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
    store.restoreSnapshot(synchronizeOutline(store.getSnapshot()));
    restoreText(); render();

    return { hasDraft: () => dirty, flush: applyDraft, dispose() {
        clearTimeout(timer); events.abort(); unsubscribeCommit(); unsubscribeHistory();
        unsubscribeStore(); unsubscribeSelection(); unsubscribePlacement(); editor.dispose();
    } };
}
