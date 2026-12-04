// @ts-check
import { createYAMLEditor } from './yamlEditor.js';
import { getElement } from './uiElements.js';

/** Connect the existing editor and file tools to the shared scene document.
 * @param {Document | HTMLElement} root
 * @param {import('./yamlDocument.js').YAMLDocument} documentModel
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./editorUI.js').PanelActions} actions
 * @param {() => void} [fullscreen]
 * @param {() => void} [openPlace]
 * @param {import('./yamlEditor.js').YAMLEditorPresentation} [presentation]
 */
export function createYAMLDocumentView(root, documentModel, selection, actions, fullscreen, openPlace, presentation = {}) {
    const events = new AbortController();
    const element = (/** @type {string} */ id) => getElement(id, root);
    const status = element('yaml-scene-status');
    const matchPanel = element('yaml-match');
    const editor = createYAMLEditor({
        ...presentation,
        onChange: delta => documentModel.change(delta, editor.getText()),
        onBlur: () => { if (documentModel.hasDraft()) documentModel.flush(); },
        undo: () => actions.run(documentModel.undo), redo: () => actions.run(documentModel.redo),
        format: () => actions.run(documentModel.format), fullscreen
    }, root);
    /** @type {import('./sceneOutline.js').OutlineMatchError | null} */
    let displayedMatch = null;
    function render() {
        const state = documentModel.getState();
        editor.setText(state.text); status.replaceChildren();
        if (openPlace && state.status === 'Scene is up to date.' && state.unplacedCount > 0) {
            const link = document.createElement('button'); link.type = 'button'; link.className = 'yaml-unplaced-link';
            link.textContent = 'There are unplaced items.'; link.addEventListener('click', openPlace); status.append(link);
        } else status.textContent = state.status;
        if (state.match === displayedMatch) return;
        displayedMatch = state.match;
        matchPanel.replaceChildren(); matchPanel.hidden = !state.match;
        if (!state.match) return;
        const error = state.match;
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
            if (choice.value) documentModel.resolveMatch(error.path, choice.value === '__new__' ? null : choice.value);
        }, { signal: events.signal });
        matchPanel.append(prompt, choice, confirm);
    }
    element('yaml-export-scene').addEventListener('click', () => actions.run(() => {
        const text = documentModel.exportYAML();
        if (text === null) return;
        const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }));
        const link = document.createElement('a');
        link.href = url; link.download = 'worldbuilding-with-placement.yaml'; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }), { signal: events.signal });
    element('yaml-copy-scene').addEventListener('click', async () => {
        try {
            const text = documentModel.exportYAML();
            if (text === null) return;
            if (navigator.clipboard) await navigator.clipboard.writeText(text);
            else {
                const temporary = document.createElement('textarea');
                temporary.value = text; document.body.append(temporary);
                try {
                    temporary.select();
                    if (!document.execCommand('copy')) throw new Error('Could not copy YAML to the clipboard.');
                } finally { temporary.remove(); }
            }
            status.textContent = 'YAML with placement data copied.';
        } catch (error) { actions.reportError(error); }
    }, { signal: events.signal });
    const unsubscribe = documentModel.subscribe(render);
    render();
    return { resize: editor.resize, dispose() { events.abort(); unsubscribe(); editor.dispose(); } };
}
