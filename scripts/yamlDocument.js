// @ts-check
import { formatSceneYAML } from './yamlFormat.js';
import { getUnplacedItems } from './unplacedItems.js';
import { projectFromOutline, synchronizeOutline, exportSceneYAML, createOutlineTracker, OutlineMatchError } from './sceneOutline.js';

/** One shared YAML document, independent of how many editor windows are open.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./history.js').History} options.history
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 */
export function createYAMLDocument({ store, history, selection, commands }) {
    let text = '';
    let status = 'Scene is up to date.';
    let timer = 0;
    let dirty = false;
    let applying = false;
    let receivingShared = false;
    let editBatch = 0;
    let lastEdit = 0;
    let tracker = createOutlineTracker('', []);
    /** @type {OutlineMatchError | null} */
    let match = null;
    /** @type {Map<string, string | null>} */
    const matchChoices = new Map();
    /** @type {Set<() => void>} */
    const listeners = new Set();
    function notify() { for (const listener of listeners) listener(); }
    let committedScene='';
    function restoreText() {
        clearTimeout(timer); dirty = false;
        const snapshot = store.getSnapshot();
        committedScene=JSON.stringify({...snapshot,atlas:null});
        text = snapshot.sceneYAML ?? '';
        tracker = createOutlineTracker(text, snapshot.sceneBindings ?? []);
        matchChoices.clear(); match = null;
        status = 'Scene is up to date.';
        notify();
    }
    function applyDraft() {
        clearTimeout(timer);
        if (!dirty) return true;
        try {
            commands.requireIdle();
            const next = projectFromOutline(text, store.getSnapshot(), tracker.hints(), matchChoices);
            applying = true;
            history.execute('edit scene YAML', () => {
                store.restoreSnapshot(next);
                selection.setIds(selection.getIds().filter(id => store.getEntity(id)));
            }, `yaml:${editBatch}`);
            commands.cancelPendingPlacement();
            restoreText();
            return true;
        } catch (error) {
            if (error instanceof OutlineMatchError) match = error;
            status = `Scene paused — ${error instanceof Error ? error.message : String(error)} The last valid scene is still shown.`;
            notify();
            return false;
        } finally { applying = false; }
    }
    /** @param {import('ace-builds').Ace.Delta} delta @param {string} nextText */
    function change(delta, nextText) {
        tracker.change(delta, nextText); text = nextText;
        matchChoices.clear(); match = null; dirty = true;
        if (Date.now() - lastEdit > 1500) editBatch++;
        lastEdit = Date.now(); status = 'Editing…';
        clearTimeout(timer); timer = window.setTimeout(applyDraft, 350);
        notify();
    }
    // Run before history takes its "after" snapshot, so map and YAML undo together.
    const unsubscribeCommit = history.beforeCommit(() => {
        if (applying) return;
        if (dirty) {
            if(history.getDomain()==='atlas'&&JSON.stringify({...store.getSnapshot(),atlas:null})===committedScene)return;
            throw new Error('Finish or undo the incomplete YAML before editing the map.');
        }
        store.restoreSnapshot(synchronizeOutline(store.getSnapshot()));
    });
    const unsubscribeHistory = history.subscribe(() => {
        if(receivingShared)return;
        // Opening an older JSON project also needs a readable outline.
        const snapshot = store.getSnapshot();
        if(dirty&&JSON.stringify({...snapshot,atlas:null})===committedScene)return;
        if (snapshot.sceneBindings === undefined) store.restoreSnapshot(synchronizeOutline(snapshot));
        restoreText();
    });
    store.restoreSnapshot(synchronizeOutline(store.getSnapshot()));
    restoreText();
    /** Restore text once, so remote drafts do not briefly replace it with the committed outline.
     * @param {{text:string,status:string,dirty:boolean,hints:[number,string][],choices:[string,string|null][]}} draft */
    function restoreDraft(draft) {
        committedScene=JSON.stringify({...store.getSnapshot(),atlas:null});
        clearTimeout(timer);text=draft.text;status=draft.status;dirty=draft.dirty;match=null;
        matchChoices.clear();for(const [key,id] of draft.choices)matchChoices.set(key,id);
        tracker.restore(text,draft.hints);
        if(dirty){try{projectFromOutline(text,store.getSnapshot(),tracker.hints(),matchChoices);}catch(error){if(error instanceof OutlineMatchError)match=error;}}
        notify();
    }
    return {
        getState: () => ({ text, status, dirty, match, unplacedCount: getUnplacedItems(store.getSnapshot()).length }),
        exportDraft:()=>({text,status,dirty,hints:[...tracker.hints()],choices:[...matchChoices]}),
        restoreDraft,
        /** @param {()=>void} restore @param {Parameters<typeof restoreDraft>[0]} draft */
        restoreSharedState(restore,draft){receivingShared=true;try{restore();restoreDraft(draft);}finally{receivingShared=false;}},
        change, flush: applyDraft, hasDraft: () => dirty,
        undo() {
            if (dirty && !applyDraft()) { restoreText(); return; }
            commands.undo();
        },
        redo() { if (!dirty || applyDraft()) commands.redo(); },
        format() {
            if (dirty && !applyDraft()) return;
            commands.requireIdle();
            history.execute('format scene YAML', () => {
                const snapshot = store.getSnapshot();
                snapshot.sceneYAML = formatSceneYAML(snapshot.sceneYAML ?? '');
                store.restoreSnapshot(snapshot);
            });
        },
        exportYAML() { return applyDraft() ? exportSceneYAML(store.getSnapshot()) : null; },
        /** @param {string} path @param {string | null} id */
        resolveMatch(path, id) { matchChoices.set(path, id); match = null; applyDraft(); },
        /** @param {() => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        dispose() { clearTimeout(timer); unsubscribeCommit(); unsubscribeHistory(); listeners.clear(); }
    };
}
/** @typedef {ReturnType<typeof createYAMLDocument>} YAMLDocument */
