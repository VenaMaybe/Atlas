// @ts-check
import { prepareCatalogImport } from "./catalogImport.js";
import { getElement, getInput, getButton } from "../scripts/uiElements.js";

/** The optional catalog workflow: choose a file, review a preview, then import it.
 * @param {object} options
 * @param {import('../scripts/worldStore.js').WorldStore} options.store
 * @param {import('../scripts/editorCommands.js').EditorCommands} options.commands
 * @param {import('../scripts/editorUI.js').PanelActions} options.actions
 */
export function createCatalogControls({ store, commands, actions }) {
    const events = new AbortController();
    const file = getInput("catalog-file");
    const name = getInput("catalog-name");
    const release = getInput("catalog-release");
    const grouped = getInput("catalog-systems");
    const commit = getButton("commit-catalog");
    const previewText = getElement("import-preview");
    /** @type {ReturnType<typeof prepareCatalogImport> | null} */
    let preview = null;
    let previewRequest = 0;

    function invalidatePreview() {
        preview = null;
        previewRequest++;
        commit.disabled = true;
        previewText.textContent = "";
    }

    async function readPreview() {
        invalidatePreview();
        const request = previewRequest;
        const chosen = file.files?.[0];
        if (!chosen) {
            actions.report("Choose a CSV file first.");
            return;
        }

        try {
            commands.requireIdle();
            const catalog = { name: name.value, release: release.value };
            const text = await chosen.text();
            if (request !== previewRequest) return;

            preview = prepareCatalogImport(text, store.getSnapshot(), catalog);
            const unit = preview.project.spaces.find(space => space.id === "galaxy")?.unit;
            const importedIds = new Set(preview.ids);
            const samples = preview.project.celestialGroups.filter(system => importedIds.has(system.id)).slice(0, 3);
            const sampleText = samples.map(system => {
                const { x, y, z } = system.position;
                return `${system.name}: (${x}, ${y}, ${z}) ${unit}`;
            }).join("; ");

            previewText.textContent = `Systems to add: ${preview.count}. Input frame: ${preview.frame}. ` +
                `Reference epoch: ${preview.epoch ?? "unknown"}. Example positions: ${sampleText}`;
            commit.disabled = !grouped.checked;
            actions.report("Preview ready. Check the positions and system grouping before importing.");
        } catch (error) {
            actions.reportError(error);
        }
    }

    function importPreview() {
        if (!preview || !grouped.checked) return;
        if (actions.hasDrafts()) throw new Error("Apply your form edits before importing.");
        const count = preview.count;
        commands.importCatalog(preview);
        invalidatePreview();
        actions.report(`Imported ${count} systems. Select a footprint to start worldbuilding.`);
    }

    for (const input of [file, name, release]) {
        input.addEventListener("input", invalidatePreview, { signal: events.signal });
    }
    grouped.addEventListener("change", () => {
        commit.disabled = !preview || !grouped.checked;
    }, { signal: events.signal });
    getButton("preview-catalog").addEventListener("click", readPreview, { signal: events.signal });
    commit.addEventListener("click", () => actions.run(importPreview), { signal: events.signal });

    const unsubscribe = store.subscribe(invalidatePreview);
    return {
        dispose() {
            invalidatePreview();
            events.abort();
            unsubscribe();
        }
    };
}
