// @ts-check
/** Shared editing actions for tools, buttons and keyboard shortcuts.
 * Each world edit is one history transaction. This module has no DOM or mesh code.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./history.js').History} options.history
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {ReturnType<import('./mapNavigation.js').createMapNavigation>} options.navigation
 * @param {() => void} options.cancelTools
 * @param {() => boolean} options.isBusy
 */
export function createEditorCommands({ store, selection, history, context, navigation, cancelTools, isBusy }) {
    function requireIdle() {
        if (isBusy()) throw new Error("Finish or cancel the current drag first.");
    }

    /** Called by placement confirmation while that tool still owns the pointer.
     * @param {import('./worldStore.js').Position} position
     */
    function placeSystem(position) {
        history.execute("place system", () => {
            const system = store.addSystem("Unnamed system", position, context.spaceId);
            selection.setIds([system.id]);
        });
    }

    /** @param {string} id @param {{name: string, notes: string, position: import('./worldStore.js').Position}} changes */
    function editSystem(id, changes) {
        requireIdle();
        history.execute("edit system", () => { store.updateSystem(id, changes); });
    }

    /** @param {{title: string, description: string}} details */
    function editProject(details) {
        requireIdle();
        history.execute("edit project details", () => store.updateProjectDetails(details));
    }

    function deleteSelected() {
        requireIdle();
        const ids = selection.getIds();
        if (!ids.length) return 0;
        history.execute("delete systems", () => {
            for (const id of ids) store.removeSystem(id);
            selection.clear();
        });
        cancelTools();
        return ids.length;
    }

    /** @param {ReturnType<import('./catalogImport.js').prepareCatalogImport>} preview */
    function importCatalog(preview) {
        requireIdle();
        history.execute("import catalog", () => {
            store.restoreSnapshot(preview.project);
            selection.setIds(preview.ids);
        });
    }

    /** Opening is a new editing session, not an undoable world edit.
     * @param {import('./projectData.js').Project} project
     */
    function openProject(project) {
        requireIdle();
        cancelTools();
        store.replaceProject(project);
        navigation.home();
        history.clear();
    }

    function undo() {
        requireIdle();
        if (!history.getState().undo) return;
        cancelTools();
        history.undo();
    }

    function redo() {
        requireIdle();
        if (!history.getState().redo) return;
        cancelTools();
        history.redo();
    }

    /** @param {string} id */
    function focusSystem(id) {
        requireIdle();
        const system = store.getSystem(id);
        if (!system || system.spaceId !== context.spaceId) throw new Error("System is not in the active space.");
        navigation.focusAt(system.position);
    }

    function home() {
        requireIdle();
        navigation.home();
    }

    function resetCameras() {
        requireIdle();
        navigation.reset();
    }

    return {
        placeSystem, editSystem, editProject, deleteSelected, importCatalog, openProject,
        undo, redo, focusSystem, home, resetCameras, requireIdle
    };
}
/** @typedef {ReturnType<typeof createEditorCommands>} EditorCommands */
