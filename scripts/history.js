// @ts-check
import {packHistory} from './historyWire.js';
/** Snapshot transactions keep IDs and provenance intact; bounded for this local prototype.
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./selectionState.js').SelectionState} selection
 */
export function createHistory(store, selection) {
    /** @typedef {import('./historyWire.js').HistoryEntry} Entry */
    /** @type {Entry[]} */
    const past = [];
    /** @type {Entry[]} */
    const future = [];
    /** Domain describes the command, while guards also inspect the actual before/after snapshots. */
    let domain='scene';
    /** @type {Set<() => void>} */
    const listeners = new Set();

    /** @type {Set<() => void>} */
    const commitHooks = new Set();
    /** @type {Set<()=>void>} */const actionHooks=new Set();
    /** @param {()=>void} hook */function beforeAction(hook){actionHooks.add(hook);return ()=>{actionHooks.delete(hook);};}
    function checkAction(){for(const hook of actionHooks)hook();}
    /** Keep derived document data inside the same undo transaction. @param {() => void} hook */
    function beforeCommit(hook) { commitHooks.add(hook); return () => { commitHooks.delete(hook); }; }
    function notify() {
        for (const listener of listeners) listener();
    }
    /** @param {string} label @param {() => void} edit @param {string} [mergeKey] @param {string} [editDomain] */
    function execute(label, edit, mergeKey, editDomain='scene') {
        domain=editDomain;
        checkAction();
        const before = store.getSnapshot();
        const beforeIds = selection.getIds();
        try {
            edit();
            for (const hook of commitHooks) hook();
        } catch (error) {
            store.restoreSnapshot(before);
            selection.setIds(beforeIds);
            throw error;
        }
        const after = store.getSnapshot();
        if (JSON.stringify(before) === JSON.stringify(after)) return;
        const previous = past.at(-1);
        if (mergeKey && previous?.mergeKey === mergeKey && future.length === 0 &&
            JSON.stringify(previous.after) === JSON.stringify(before)) {
            previous.after = after;
            previous.afterIds = selection.getIds();
        } else past.push({ label, before, after, beforeIds, afterIds: selection.getIds(), mergeKey });
        if (past.length > 50) past.shift();
        future.length = 0;
        notify();
    }
    function undo() {
        domain='undo';
        checkAction();
        const entry = past.at(-1);
        if (!entry) return;
        store.restoreSnapshot(entry.before);
        selection.setIds(entry.beforeIds);
        past.pop();
        future.push(entry);
        notify();
    }
    function redo() {
        domain='redo';
        checkAction();
        const entry = future.at(-1);
        if (!entry) return;
        store.restoreSnapshot(entry.after);
        selection.setIds(entry.afterIds);
        future.pop();
        past.push(entry);
        notify();
    }
    function clear() {
        domain='clear';
        checkAction();
        past.length = 0;
        future.length = 0;
        notify();
    }
    /** @param {() => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }
    return { execute, undo, redo, clear, subscribe, beforeCommit,beforeAction,getDomain:()=>domain,
        exportState:()=>packHistory(past,future),
        /** @param {{past:Entry[],future:Entry[]}} state */restoreState(state){past.splice(0,past.length,...state.past);future.splice(0,future.length,...state.future);notify();},
        /** Prospective snapshot for guards during undo/redo, copied so guards cannot mutate history. */
        getReplaySnapshot(){const next=domain==='undo'?past.at(-1)?.before:domain==='redo'?future.at(-1)?.after:null;return next?structuredClone(next):null;},
        getState: () => ({ undo: past.at(-1)?.label ?? null, redo: future.at(-1)?.label ?? null }) };
}
/** @typedef {ReturnType<typeof createHistory>} History */
