// @ts-check
import { createCelestialInspector } from "./celestialInspector.js";
import { createSceneControls } from "./sceneControls.js";
import { createYAMLSceneController } from "./yamlSceneController.js";
import { createProjectControls } from "./projectControls.js";
// CSV import is parked until its HTML controls are enabled again.
// import { createCatalogControls } from "../test csv data in/catalogControls.js";
import { createEditorShortcuts } from "./editorShortcuts.js";
import { getElement, getButton } from "./uiElements.js";

/** Shared panel feedback; panels own their own forms and listeners.
 * @typedef {object} PanelActions
 * @property {(message: string) => void} report
 * @property {(error: unknown) => void} reportError
 * @property {(action: () => void) => void} run
 * @property {() => boolean} hasDrafts
 */

/** Assemble the plain UI. Editing behavior belongs to editorCommands.js.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./history.js').History} options.history
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {import('./renderSettings.js').RenderSettings} options.renderSettings
 */
export function createEditorUI({ store, selection, history, commands, context, renderSettings }) {
    const events = new AbortController();
    const status = getElement("editor-status");
    const undo = getButton("undo");
    const redo = getButton("redo");
    const remove = getButton("delete-selection");

    /** @type {PanelActions} */
    const actions = {
        report(message) { status.textContent = message; },
        reportError(error) {
            status.textContent = error instanceof Error ? error.message : String(error);
        },
        run(action) {
            try {
                action();
            } catch (error) {
                actions.reportError(error);
            }
        },
        hasDrafts() { return inspector.hasDraft() || project.hasDraft() || yamlEditor.hasDraft(); }
    };

    const inspector = createCelestialInspector({ store, selection, commands, actions });
    const sceneControls = createSceneControls({ store, selection, context, commands, renderSettings, actions });
    const yamlEditor = createYAMLSceneController({ store, history, selection, commands, actions });
    const project = createProjectControls({ store, commands, actions });
    // const catalog = createCatalogControls({ store, commands, actions });
    const shortcuts = createEditorShortcuts({ commands, actions, save: project.save });

    function renderToolbar() {
        const state = history.getState();
        undo.disabled = !state.undo;
        redo.disabled = !state.redo;
        undo.textContent = state.undo ? `Undo ${state.undo}` : "Undo";
        redo.textContent = state.redo ? `Redo ${state.redo}` : "Redo";
        remove.disabled = selection.getIds().length === 0;
    }

    undo.addEventListener("click", () => actions.run(commands.undo), { signal: events.signal });
    redo.addEventListener("click", () => actions.run(commands.redo), { signal: events.signal });
    remove.addEventListener("click", () => actions.run(commands.deleteSelected), { signal: events.signal });
    const unsubscribeHistory = history.subscribe(renderToolbar);
    const unsubscribeSelection = selection.subscribe(renderToolbar);
    renderToolbar();

    return {
        dispose() {
            events.abort();
            shortcuts.dispose();
            inspector.dispose();
            sceneControls.dispose();
            yamlEditor.dispose();
            project.dispose();
            // catalog.dispose();
            unsubscribeHistory();
            unsubscribeSelection();
        }
    };
}
