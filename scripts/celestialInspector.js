// @ts-check
import { getElement, getInput, getTextarea } from "./uiElements.js";
import { GROUP_TYPES, OBJECT_TYPES } from "./projectData.js";
import { placementBehavior, isSpatialEntity } from "./entityPlacement.js";
import { getDescendantIds } from "./celestialScene.js";

/** Inspect one body or celestialGroup. Fields map directly to the saved record.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 */
export function createCelestialInspector({ store, selection, commands, actions }) {
    const events = new AbortController();
    const form = /** @type {HTMLFormElement} */ (getElement("entity-form"));
    const summary = getElement("selection-summary");
    const name = getInput("entity-name");
    const notes = getTextarea("entity-notes");
    const x = getInput("entity-x"), y = getInput("entity-y"), z = getInput("entity-z");
    const type = /** @type {HTMLSelectElement} */ (getElement("entity-type"));
    const parent = /** @type {HTMLSelectElement} */ (getElement("entity-parent"));
    const displayMode = /** @type {HTMLSelectElement} */ (getElement("entity-display-mode"));
    const primaryList = getElement("entity-primaries");
    /** @type {Map<keyof import('./projectData.js').PhysicalProperties, HTMLInputElement>} */
    const physicalInputs = new Map([
        ["massKg", getInput("entity-mass")], ["luminosityW", getInput("entity-luminosity")],
        ["temperatureK", getInput("entity-temperature")], ["radiusKm", getInput("entity-radius")], ["ageYears", getInput("entity-age")]
    ]);
    /** @type {import('./projectData.js').CelestialEntity | null} */
    let inspected = null;
    let draft = false;
    let applying = false;
    let editSession = 0;

    function render() {
        const ids = selection.getIds();
        const record = ids.length === 1 ? store.getEntity(ids[0]) : null;
        summary.textContent = record ? `Selected ${record.kind}: ${record.name}` :
            ids.length ? `${ids.length} celestial entities selected.` : "Select a footprint or a scene-list entry.";
        form.hidden = !record;
        // Applying an input must not rebuild its checkbox/select or move the typing caret.
        if (applying && record?.id === inspected?.id) { inspected = record; return; }
        if (JSON.stringify(record) === JSON.stringify(inspected) && draft) return;
        inspected = record;
        draft = false;
        if (!record) return;

        name.value = record.name; notes.value = record.notes;
        x.value = String(record.position.x); y.value = String(record.position.y); z.value = String(record.position.z);
        const behavior = placementBehavior(record);
        for (const input of [x, y, z]) input.readOnly = behavior !== "manual";
        const types = record.kind === "celestialGroup" ? GROUP_TYPES : OBJECT_TYPES;
        type.replaceChildren(...types.map(value => new Option(value, value, false, value === record.type)));
        const project = store.getSnapshot();
        const descendants = getDescendantIds(project, record.id);
        parent.replaceChildren(new Option("None — root scene", ""), ...store.getEntities()
            .filter(group => group.id !== record.id && !descendants.has(group.id))
            .map(group => new Option(group.name, group.id)));
        parent.value = record.parentGroupId ?? "";
        const space = store.getSpace(record.spaceId);
        getElement("entity-space").textContent = behavior === "origin" ? "Main: automatically at the parent?s local origin (0, 0, 0)." :
            behavior === "attached" ? "Attached information: inherits its parent?s location and has no separate star-map marker." : `Position in ${space?.name}; unit: ${space?.unit}. Changing membership does not change position.`;
        getElement("entity-id").textContent = `ID: ${record.id}`;
        getElement("group-fields").hidden = record.kind !== "celestialGroup";
        getElement("body-fields").hidden = record.kind !== "celestialObject";

        if (record.kind === "celestialGroup") {
            displayMode.value = record.displayMode;
            const bodies = project.celestialObjects.filter(body => descendants.has(body.id) && isSpatialEntity(body));
            primaryList.replaceChildren();
            for (const body of bodies) {
                const label = document.createElement("label");
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox"; checkbox.value = body.id; checkbox.checked = record.primaryObjectIds.includes(body.id);
                label.append(checkbox, ` ${body.name} (${body.type})`);
                primaryList.append(label);
            }
            if (!bodies.length) primaryList.textContent = "No body records yet. This celestialGroup uses its own marker.";
        } else {
            for (const [key, input] of physicalInputs) input.value = record.properties[key] === null ? "" : String(record.properties[key]);
        }
        const catalog = project.sources.find(source => source.id === record.source?.catalogId);
        getElement("source-info").textContent = record.source ? JSON.stringify({ catalog, ...record.source }, null, 2) : "No catalog measurements.";
    }

    /** @param {boolean} silent Keep incomplete input quiet until the field is committed. */
    function apply(silent) {
        draft = true;
        try {
            if (!inspected) return;
            if (!form.checkValidity()) throw new Error("Complete the field with a valid value.");
            if ([x, y, z].some(input => !input.value.trim() || !Number.isFinite(Number(input.value)))) throw new Error("Coordinates must be finite.");
            /** @type {import('./worldStore.js').EntityChanges} */
            const changes = { name: name.value, notes: notes.value, type: type.value, parentGroupId: parent.value || null,
                position: { x: Number(x.value), y: Number(y.value), z: Number(z.value) } };
            if (inspected.kind === "celestialGroup") {
                changes.displayMode = /** @type {import('./projectData.js').GroupDisplay} */ (displayMode.value);
                changes.primaryObjectIds = [...primaryList.querySelectorAll("input")].filter(input => input.checked).map(input => input.value);
            } else {
                changes.properties = { ...inspected.properties };
                for (const [key, input] of physicalInputs) changes.properties[key] = input.value.trim() ? Number(input.value) : null;
            }
            applying = true;
            commands.editEntity(inspected.id, changes, `inspector:${inspected.id}:${editSession}`);
            draft = false;
            actions.report("");
        } catch (error) {
            if (!silent) actions.reportError(error);
        } finally { applying = false; }
    }

    // Text and number changes are applied live. One focus session forms one undo step.
    form.addEventListener("focusin", () => { editSession++; }, { signal: events.signal });
    form.addEventListener("input", () => apply(true), { signal: events.signal });
    form.addEventListener("change", () => apply(false), { signal: events.signal });
    form.addEventListener("submit", event => {
        event.preventDefault();
        apply(false);
    }, { signal: events.signal });
    const unsubscribeStore = store.subscribe(render);
    const unsubscribeSelection = selection.subscribe(render);
    render();
    return { hasDraft: () => draft, dispose() { events.abort(); unsubscribeStore(); unsubscribeSelection(); } };
}
