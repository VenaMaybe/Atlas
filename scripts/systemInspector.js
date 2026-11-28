// @ts-check
import { getElement, getInput, getTextarea } from "./uiElements.js";

/** Edit one selected system. Selection and unrelated world edits must not erase a draft.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 */
export function createSystemInspector({ store, selection, commands, actions }) {
    const events = new AbortController();
    const form = getElement("system-form");
    const summary = getElement("selection-summary");
    const name = getInput("system-name");
    const notes = getTextarea("system-notes");
    const x = getInput("system-x");
    const y = getInput("system-y");
    const z = getInput("system-z");
    /** @type {import('./worldStore.js').StarSystem | null} */
    let inspected = null;
    let draft = false;

    function render() {
        const ids = selection.getIds();
        const record = ids.length === 1 ? store.getSystem(ids[0]) : null;
        summary.textContent = record ? "Edit the selected system, then apply your changes." :
            ids.length ? `${ids.length} systems selected.` : "Select a footprint to name and describe a system.";
        form.hidden = !record;

        // Preserve partially typed notes when another system or project metadata changes.
        if (JSON.stringify(record) === JSON.stringify(inspected)) return;
        inspected = record;
        draft = false;
        if (!record) return;

        name.value = record.name;
        notes.value = record.notes;
        x.value = String(record.position.x);
        y.value = String(record.position.y);
        z.value = String(record.position.z);

        const space = store.getSpace(record.spaceId);
        getElement("system-space").textContent = `Coordinate space: ${space?.name}. Distance unit: ${space?.unit}.`;
        getElement("system-id").textContent = `System ID: ${record.id}`;
        const catalog = store.getSnapshot().sources.find(source => source.id === record.source?.catalogId);
        getElement("source-info").textContent = record.source ?
            JSON.stringify({ catalog, ...record.source }, null, 2) : "Manually created; no catalog measurements.";
    }

    form.addEventListener("input", () => { draft = true; }, { signal: events.signal });
    form.addEventListener("submit", event => {
        event.preventDefault();
        actions.run(() => {
            if (!inspected) return;
            const coordinates = [x, y, z].map(field => Number(field.value));
            if ([x, y, z].some(field => !field.value.trim()) || coordinates.some(value => !Number.isFinite(value))) {
                throw new Error("All coordinates must be finite numbers.");
            }
            commands.editSystem(inspected.id, {
                name: name.value,
                notes: notes.value,
                position: { x: coordinates[0], y: coordinates[1], z: coordinates[2] }
            });
            draft = false;
            actions.report("System updated.");
        });
    }, { signal: events.signal });

    const unsubscribeStore = store.subscribe(render);
    const unsubscribeSelection = selection.subscribe(render);
    render();

    return {
        hasDraft: () => draft,
        dispose() {
            events.abort();
            unsubscribeStore();
            unsubscribeSelection();
        }
    };
}
