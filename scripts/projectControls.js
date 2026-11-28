// @ts-check
import { emptyProject, parseProject, serializeProject, GALACTIC_SPACE_ID } from "./projectData.js";
import { getElement, getInput, getTextarea, getButton } from "./uiElements.js";

/** Project files, metadata and saved-state tracking. World edits are delegated to commands.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./editorCommands.js').EditorCommands} options.commands
 * @param {import('./editorUI.js').PanelActions} options.actions
 */
export function createProjectControls({ store, commands, actions }) {
    const events = new AbortController();
    const title = getInput("project-title");
    const description = getTextarea("project-description");
    const form = getElement("project-form");
    const picker = getInput("open-project");
    let savedSnapshot = JSON.stringify(store.getSnapshot());
    let displayedDetails = "";
    let draft = false;
    let openRequest = 0;

    function hasUnsavedChanges() {
        return savedSnapshot !== JSON.stringify(store.getSnapshot());
    }

    function render() {
        const project = store.getSnapshot();
        const details = JSON.stringify(project.project);
        if (details !== displayedDetails) {
            title.value = project.project.title;
            description.value = project.project.description;
            displayedDetails = details;
            draft = false;
        }
        const space = store.getSpace(GALACTIC_SPACE_ID);
        if (space) {
            getElement("coordinate-unit").textContent = space.unit;
            getElement("coordinate-origin").textContent = space.origin;
            getElement("coordinate-frame").textContent = space.frame === "custom" ? "Custom / fictional" : "Sun-centered Galactic";
            getElement("coordinate-axes").textContent = space.axes;
            getElement("coordinate-epoch").textContent = space.epoch === null ? "Unknown / not assigned" : `${space.epoch} (Julian year)`;
        }
        getElement("save-state").textContent = hasUnsavedChanges() ? "Unsaved changes" : "No unsaved changes";
    }

    /** A project file starts a fresh editing session; an import adds to the current world.
     * @param {import('./projectData.js').Project} project
     */
    function open(project) {
        const needsConfirmation = hasUnsavedChanges() || actions.hasDrafts();
        if (needsConfirmation && !window.confirm("Replace the current project? Unsaved changes will be lost.")) return false;
        commands.openProject(project);
        displayedDetails = "";
        savedSnapshot = JSON.stringify(store.getSnapshot());
        render();
        return true;
    }

    function save() {
        commands.requireIdle();
        if (actions.hasDrafts()) throw new Error("Apply your form edits before saving.");

        const project = store.getSnapshot();
        const blob = new Blob([serializeProject(project)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = (project.project.title.replace(/[^a-z0-9_-]+/gi, "-") || "starmap") + ".json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        savedSnapshot = JSON.stringify(project);
        render();
        actions.report("Project JSON downloaded. Open that file to continue in a later session.");
    }

    getButton("save-project").addEventListener("click", () => actions.run(save), { signal: events.signal });
    getButton("new-project").addEventListener("click", () => actions.run(() => {
        if (open(emptyProject())) actions.report("New empty project.");
    }), { signal: events.signal });

    picker.addEventListener("change", async () => {
        const file = picker.files?.[0];
        if (!file) return;
        const request = ++openRequest;
        try {
            const project = parseProject(await file.text());
            if (request !== openRequest) return;
            if (open(project)) actions.report(`Opened ${file.name}.`);
        } catch (error) {
            actions.reportError(error);
        } finally {
            if (request === openRequest) picker.value = "";
        }
    }, { signal: events.signal });

    form.addEventListener("input", () => { draft = true; }, { signal: events.signal });
    form.addEventListener("submit", event => {
        event.preventDefault();
        actions.run(() => {
            commands.editProject({ title: title.value, description: description.value });
            draft = false;
            actions.report("Project details updated.");
        });
    }, { signal: events.signal });

    window.addEventListener("beforeunload", event => {
        if (hasUnsavedChanges() || actions.hasDrafts()) {
            event.preventDefault();
            event.returnValue = true;
        }
    }, { signal: events.signal });

    const unsubscribe = store.subscribe(render);
    render();
    return {
        save,
        hasDraft: () => draft,
        dispose() {
            openRequest++;
            events.abort();
            unsubscribe();
        }
    };
}
