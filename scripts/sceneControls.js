// @ts-check
import { getElement, getButton } from "./uiElements.js";

/** Plain hierarchy and view controls. Selecting/focusing never filters the celestial scene.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./renderSettings.js').RenderSettings} options.renderSettings
 * @param {import('./editorUI.js').PanelActions} options.actions
 */
export function createSceneControls({ store, selection, context, commands, renderSettings, actions }) {
    const events = new AbortController();
    const list = /** @type {HTMLSelectElement} */ (getElement("scene-entities"));
    const placement = /** @type {HTMLSelectElement} */ (getElement("placement-type"));
    const groupMode = /** @type {HTMLSelectElement} */ (getElement("group-mode"));
    const compression = /** @type {HTMLInputElement} */ (getElement("size-compression"));

    function render() {
        const entities = store.getEntities();
        const selected = new Set(selection.getIds());
        /** @type {HTMLOptionElement[]} */
        const options = [];
        /** @param {string | null} parentId @param {number} depth */
        function addChildren(parentId, depth) {
            for (const entity of entities.filter(entity => entity.parentGroupId === parentId)) {
                options.push(new Option(`${"— ".repeat(depth)}${entity.name} [${entity.kind === "celestialGroup" ? "celestialGroup: " : ""}${entity.type}]`, entity.id, false, selected.has(entity.id)));
                if (entity.kind === "celestialGroup") addChildren(entity.id, depth + 1);
            }
        }
        addChildren(null, 0);
        list.replaceChildren(...options);
        const groupsSelected = selection.getIds().length > 0 && selection.getIds().every(id => store.getEntity(id)?.kind === "celestialGroup");
        getButton("group-selected").disabled = selected.size === 0;
        getButton("ungroup-selected").disabled = !groupsSelected;
        getButton("enter-group").disabled = !groupsSelected || selected.size !== 1;
        getButton("leave-group").disabled = context.focusGroupId === null;
        const focus = context.focusGroupId ? store.getEntity(context.focusGroupId)?.name : "Root scene";
        getElement("editing-focus").textContent = `Editing focus: ${focus}. Editing units: ${context.unit}. Ruler units adapt to each view's zoom. All celestial entities remain in the scene.`;
    }

    list.addEventListener("change", () => { selection.setIds([...list.selectedOptions].map(option => option.value)); }, { signal: events.signal });
    placement.addEventListener("change", () => commands.setPlacementType(/** @type {'celestialGroup' | import('./projectData.js').ObjectType} */ (placement.value)), { signal: events.signal });
    getButton("group-selected").addEventListener("click", () => actions.run(commands.groupSelected), { signal: events.signal });
    getButton("ungroup-selected").addEventListener("click", () => actions.run(commands.ungroupSelected), { signal: events.signal });
    getButton("enter-group").addEventListener("click", () => actions.run(() => {
        const [id] = selection.getIds();
        if (id) commands.enterCelestialGroup(id);
    }), { signal: events.signal });
    getButton("leave-group").addEventListener("click", () => actions.run(commands.leaveCelestialGroup), { signal: events.signal });
    groupMode.addEventListener("change", () => renderSettings.update({ groupMode: /** @type {'expanded' | 'primary'} */ (groupMode.value) }), { signal: events.signal });
    compression.addEventListener("input", () => renderSettings.update({ compression: Number(compression.value) }), { signal: events.signal });

    const unsubscribeStore = store.subscribe(render);
    const unsubscribeSelection = selection.subscribe(render);
    const unsubscribeContext = context.subscribe(render);
    render();
    return { dispose() { events.abort(); unsubscribeStore(); unsubscribeSelection(); unsubscribeContext(); } };
}
